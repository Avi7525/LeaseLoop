import prisma from '../../config/database.js';
import { ApiError, success } from '../../utils/api.js';
import { documentHash } from './lease.controller.js';

const staffScope = req => ({
    tenant: {
        organizationId: req.organizationId
    },
    unit: {
        building: {
            property: {
                organizationId: req.organizationId,
                ...(req.user.role === 'MANAGER'
                    ? { managerId: req.user.id }
                    : {})
            }
        }
    }
});

export const activateRenewal = async (req, res) => {
    const result = await prisma.$transaction(async tx => {
        const renewal = await tx.leaseRenewal.findFirst({
            where: {
                id: req.params.renewalId,
                leaseId: req.params.id,
                lease: staffScope(req)
            },
            include: {
                lease: {
                    include: {
                        unit: true,
                        tenant: true
                    }
                }
            }
        });

        if (!renewal) {
            throw new ApiError(404, 'Renewal not found');
        }

        const previousLease = renewal.lease;

        if (renewal.status !== 'ACCEPTED') {
            throw new ApiError(
                409,
                'Only accepted renewals can be activated'
            );
        }

        if (!['ACTIVE', 'EXPIRING'].includes(
            previousLease.status
        )) {
            throw new ApiError(
                409,
                'Previous lease is not eligible for renewal'
            );
        }

        const acceptance = await tx.auditLog.findFirst({
            where: {
                organizationId: req.organizationId,
                action: 'RENEWAL_ACCEPTED',
                entity: 'LeaseRenewal',
                entityId: renewal.id
            },
            orderBy: {
                createdAt: 'desc'
            }
        });

        const successorId = acceptance?.metadata?.newLeaseId;

        if (
            typeof successorId !== 'string' ||
            acceptance?.metadata?.previousLeaseId !== previousLease.id
        ) {
            throw new ApiError(
                409,
                'Renewal successor relationship is missing'
            );
        }

        const successor = await tx.lease.findFirst({
            where: {
                id: successorId,
                ...staffScope(req),
                tenantId: previousLease.tenantId,
                unitId: previousLease.unitId,
                status: 'PENDING_SIGNATURE'
            },
            include: {
                signatures: true,
                tenant: true
            }
        });

        if (!successor) {
            throw new ApiError(
                409,
                'Pending successor lease not found'
            );
        }

        if (
            successor.startDate.getTime() !==
                previousLease.endDate.getTime() ||
            successor.startDate.getTime() !==
                renewal.newStartDate.getTime() ||
            successor.endDate.getTime() !==
                renewal.newEndDate.getTime() ||
            !successor.monthlyRent.equals(renewal.newRent)
        ) {
            throw new ApiError(
                409,
                'Successor lease does not match accepted renewal'
            );
        }

        const now = new Date();

        if (
            previousLease.endDate > now ||
            successor.startDate > now ||
            successor.endDate <= now
        ) {
            throw new ApiError(
                409,
                'Renewal is outside its activation period'
            );
        }

        const hash = documentHash(successor);

        const tenantSigned = successor.signatures.some(s =>
            s.signerRole === 'TENANT' &&
            s.userId === successor.tenant.userId &&
            s.consentGiven &&
            s.documentHash === hash
        );

        const staffSigned = successor.signatures.some(s =>
            ['ADMIN', 'MANAGER'].includes(s.signerRole) &&
            s.consentGiven &&
            s.documentHash === hash
        );

        if (!tenantSigned || !staffSigned) {
            throw new ApiError(
                400,
                'Both renewal signatures are required'
            );
        }

        if (previousLease.unit.status !== 'OCCUPIED') {
            throw new ApiError(
                409,
                'Renewal requires an occupied unit'
            );
        }

        const conflictingLease = await tx.lease.findFirst({
            where: {
                unitId: previousLease.unitId,
                id: {
                    notIn: [
                        previousLease.id,
                        successor.id
                    ]
                },
                status: {
                    in: ['ACTIVE', 'EXPIRING']
                }
            }
        });

        if (conflictingLease) {
            throw new ApiError(
                409,
                'Another active lease occupies this unit'
            );
        }

        const moveOut = await tx.inspection.findFirst({
            where: {
                leaseId: previousLease.id,
                type: 'MOVE_OUT'
            }
        });

        if (moveOut) {
            throw new ApiError(
                409,
                'Existing move-out inspection requires reconciliation'
            );
        }

        const deposits = await tx.securityDeposit.findMany({
            where: {
                leaseId: previousLease.id
            }
        });

        if (deposits.length !== 1) {
            throw new ApiError(
                409,
                'Previous lease must have exactly one deposit record'
            );
        }

        const deposit = deposits[0];

        if (
            deposit.status !== 'RECEIVED' ||
            !deposit.receivedAt ||
            !deposit.deductions.isZero() ||
            !deposit.refundedAmount.isZero() ||
            deposit.refundedAt ||
            !deposit.amount.equals(previousLease.securityDeposit) ||
            !deposit.amount.equals(successor.securityDeposit)
        ) {
            throw new ApiError(
                409,
                'Security deposit requires reconciliation'
            );
        }

        const existingDeposit = await tx.securityDeposit.count({
            where: {
                leaseId: successor.id
            }
        });

        if (existingDeposit !== 0) {
            throw new ApiError(
                409,
                'Successor lease already has a deposit record'
            );
        }

        const closedLease = await tx.lease.update({
            where: {
                id: previousLease.id
            },
            data: {
                status: 'RENEWED'
            }
        });

        const activeLease = await tx.lease.update({
            where: {
                id: successor.id
            },
            data: {
                status: 'ACTIVE'
            }
        });

        const previousDeposit = await tx.securityDeposit.update({
            where: {
                id: deposit.id
            },
            data: {
                status: 'TRANSFERRED'
            }
        });

        const transferredDeposit = await tx.securityDeposit.create({
            data: {
                leaseId: successor.id,
                amount: deposit.amount,
                status: 'RECEIVED',
                receivedAt: deposit.receivedAt
            }
        });

        const completedRenewal = await tx.leaseRenewal.update({
            where: {
                id: renewal.id
            },
            data: {
                status: 'COMPLETED'
            }
        });

        await tx.auditLog.create({
            data: {
                organizationId: req.organizationId,
                userId: req.user.id,
                action: 'RENEWAL_ACTIVATED',
                entity: 'LeaseRenewal',
                entityId: renewal.id,
                metadata: {
                    previousLeaseId: previousLease.id,
                    newLeaseId: successor.id,
                    previousDepositId: deposit.id,
                    newDepositId: transferredDeposit.id,
                    transferredAmount: String(deposit.amount),
                    transferMethod: 'CARRY_FORWARD',
                    unitStatus: 'OCCUPIED'
                }
            }
        });

        return {
            renewal: completedRenewal,
            previousLease: closedLease,
            activeLease,
            previousDeposit,
            transferredDeposit,
            unitStatus: 'OCCUPIED'
        };
    }, {
        isolationLevel: 'Serializable'
    });

    return success(
        res,
        result,
        'Renewal activated and security deposit carried forward'
    );
};
