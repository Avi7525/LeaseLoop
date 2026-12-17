import crypto from 'node:crypto';
import prisma from '../../config/database.js';
import { ApiError, success } from '../../utils/api.js';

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

const participantScope = req => ({
    ...staffScope(req),
    ...(req.user.role === 'TENANT' ? {
        tenant: {
            organizationId: req.organizationId,
            userId: req.user.id
        }
    } : {})
});

const transaction = fn => prisma.$transaction(fn, {
    isolationLevel: 'Serializable'
});

export const createRenewal = async (req, res) => {
    const renewal = await transaction(async tx => {
        const lease = await tx.lease.findFirst({
            where: {
                id: req.params.id,
                ...staffScope(req),
                status: { in: ['ACTIVE', 'EXPIRING'] }
            }
        });

        if (!lease) {
            throw new ApiError(404, 'Active lease not found');
        }

        const start = new Date(req.body.newStartDate);
        const end = new Date(req.body.newEndDate);

        if (start.getTime() !== lease.endDate.getTime()) {
            throw new ApiError(
                400,
                'Renewal must begin at the current lease end date'
            );
        }

        const existing = await tx.leaseRenewal.findFirst({
            where: {
                leaseId: lease.id,
                status: { in: ['PENDING', 'ACCEPTED'] }
            }
        });

        if (existing) {
            throw new ApiError(409, 'Renewal already exists');
        }

        return tx.leaseRenewal.create({
            data: {
                leaseId: lease.id,
                newStartDate: start,
                newEndDate: end,
                newRent: req.body.newRent,
                status: 'PENDING'
            }
        });
    });

    return success(res, renewal, 'Renewal proposed', 201);
};

export const listRenewals = async (req, res) => {
    const renewals = await prisma.leaseRenewal.findMany({
        where: {
            leaseId: req.params.id,
            lease: participantScope(req)
        },
        orderBy: { createdAt: 'desc' }
    });

    return success(res, renewals);
};

export const decideRenewal = async (req, res) => {
    const result = await transaction(async tx => {
        const renewal = await tx.leaseRenewal.findFirst({
            where: {
                id: req.params.renewalId,
                leaseId: req.params.id,
                status: 'PENDING',
                lease: {
                    ...participantScope(req),
                    status: { in: ['ACTIVE', 'EXPIRING'] }
                }
            },
            include: { lease: true }
        });

        if (!renewal) {
            throw new ApiError(404, 'Pending renewal not found');
        }

        if (req.body.decision === 'REJECTED') {
            return tx.leaseRenewal.update({
                where: { id: renewal.id },
                data: { status: 'REJECTED' }
            });
        }

        const overlapping = await tx.lease.findFirst({
            where: {
                unitId: renewal.lease.unitId,
                id: { not: renewal.leaseId },
                status: {
                    in: [
                        'DRAFT',
                        'PENDING_SIGNATURE',
                        'ACTIVE',
                        'EXPIRING'
                    ]
                },
                startDate: { lt: renewal.newEndDate },
                endDate: { gt: renewal.newStartDate }
            }
        });

        if (overlapping) {
            throw new ApiError(409, 'Renewal dates overlap another lease');
        }

        const newLease = await tx.lease.create({
            data: {
                unitId: renewal.lease.unitId,
                tenantId: renewal.lease.tenantId,
                leaseNumber: `LEASE-${crypto.randomUUID()}`,
                startDate: renewal.newStartDate,
                endDate: renewal.newEndDate,
                monthlyRent: renewal.newRent,
                securityDeposit: renewal.lease.securityDeposit,
                rentDueDay: renewal.lease.rentDueDay,
                gracePeriodDays: renewal.lease.gracePeriodDays,
                lateFeeAmount: renewal.lease.lateFeeAmount,
                terms: renewal.lease.terms,
                status: 'PENDING_SIGNATURE'
            }
        });

        const updated = await tx.leaseRenewal.update({
            where: { id: renewal.id },
            data: { status: 'ACCEPTED' }
        });

        await tx.auditLog.create({
            data: {
                organizationId: req.organizationId,
                userId: req.user.id,
                action: 'RENEWAL_ACCEPTED',
                entity: 'LeaseRenewal',
                entityId: renewal.id,
                metadata: {
                    previousLeaseId: renewal.leaseId,
                    newLeaseId: newLease.id
                }
            }
        });

        return {
            ...updated,
            newLease
        };
    });

    return success(res, result, 'Renewal decision recorded');
};

export const scheduleInspection = async (req, res) => {
    const inspection = await transaction(async tx => {
        const lease = await tx.lease.findFirst({
            where: {
                id: req.params.id,
                ...staffScope(req),
                status: { in: ['ACTIVE', 'EXPIRING'] }
            }
        });

        if (!lease) {
            throw new ApiError(404, 'Active lease not found');
        }

        const existing = await tx.inspection.findFirst({
            where: {
                leaseId: lease.id,
                type: 'MOVE_OUT'
            }
        });

        if (existing) {
            throw new ApiError(409, 'Move-out inspection already exists');
        }

        return tx.inspection.create({
            data: {
                leaseId: lease.id,
                type: 'MOVE_OUT',
                scheduledAt: new Date(req.body.scheduledAt),
                inspector: req.body.inspector,
                notes: req.body.notes
            }
        });
    });

    return success(res, inspection, 'Inspection scheduled', 201);
};

export const listInspections = async (req, res) => {
    const inspections = await prisma.inspection.findMany({
        where: {
            leaseId: req.params.id,
            lease: participantScope(req)
        },
        orderBy: { scheduledAt: 'desc' }
    });

    return success(res, inspections);
};

export const completeInspection = async (req, res) => {
    const result = await transaction(async tx => {
        const inspection = await tx.inspection.findFirst({
            where: {
                id: req.params.inspectionId,
                leaseId: req.params.id,
                type: 'MOVE_OUT',
                completedAt: null,
                lease: {
                    ...staffScope(req),
                    status: { in: ['ACTIVE', 'EXPIRING'] }
                }
            },
            include: { lease: true }
        });

        if (!inspection) {
            throw new ApiError(404, 'Pending inspection not found');
        }

        if (inspection.scheduledAt > new Date()) {
            throw new ApiError(409, 'Inspection is not due yet');
        }

        if (
            req.body.deductions >
            Number(inspection.lease.securityDeposit)
        ) {
            throw new ApiError(400, 'Deductions exceed deposit amount');
        }

        return tx.inspection.update({
            where: { id: inspection.id },
            data: {
                ...req.body,
                completedAt: new Date()
            }
        });
    });

    return success(res, result, 'Inspection completed');
};

export const recordDepositReceipt = async (req, res) => {
    const deposit = await transaction(async tx => {
        const lease = await tx.lease.findFirst({
            where: {
                id: req.params.id,
                ...staffScope(req),
                status: { in: ['ACTIVE', 'EXPIRING'] }
            }
        });

        if (!lease) {
            throw new ApiError(404, 'Active lease not found');
        }

        const deposit = await tx.securityDeposit.findFirst({
            where: {
                leaseId: lease.id,
                status: 'PENDING'
            }
        });

        if (!deposit) {
            throw new ApiError(409, 'Pending deposit not found');
        }

        return tx.securityDeposit.update({
            where: { id: deposit.id },
            data: {
                status: 'RECEIVED',
                receivedAt: new Date()
            }
        });
    });

    return success(res, deposit, 'Manual deposit receipt recorded');
};

export const listDeposits = async (req, res) => {
    const deposits = await prisma.securityDeposit.findMany({
        where: {
            leaseId: req.params.id,
            lease: participantScope(req)
        }
    });

    return success(res, deposits);
};

export const settleMoveOut = async (req, res) => {
    const result = await transaction(async tx => {
        const lease = await tx.lease.findFirst({
            where: {
                id: req.params.id,
                ...staffScope(req),
                status: { in: ['ACTIVE', 'EXPIRING'] }
            }
        });

        if (!lease) {
            throw new ApiError(404, 'Active lease not found');
        }

        const inspection = await tx.inspection.findFirst({
            where: {
                leaseId: lease.id,
                type: 'MOVE_OUT',
                completedAt: { not: null }
            }
        });

        if (!inspection) {
            throw new ApiError(400, 'Completed inspection required');
        }

        if (!inspection.checklist?.keysReturned) {
            throw new ApiError(400, 'Keys must be returned');
        }

        const renewal = await tx.leaseRenewal.findFirst({
            where: {
                leaseId: lease.id,
                status: 'ACCEPTED'
            }
        });

        if (renewal) {
            throw new ApiError(409, 'Accepted renewal must be resolved first');
        }

        const deposit = await tx.securityDeposit.findFirst({
            where: {
                leaseId: lease.id,
                status: 'RECEIVED'
            }
        });

        if (!deposit) {
            throw new ApiError(409, 'Received deposit record required');
        }

        const deductions = inspection.deductions;
        const refund = deposit.amount.minus(deductions);

        if (refund.isNegative()) {
            throw new ApiError(400, 'Invalid deposit deductions');
        }

        const otherActiveLease = await tx.lease.findFirst({
            where: {
                id: { not: lease.id },
                unitId: lease.unitId,
                status: { in: ['ACTIVE', 'EXPIRING'] }
            }
        });

        if (otherActiveLease) {
            throw new ApiError(409, 'Another active lease occupies this unit');
        }

        const settledDeposit = await tx.securityDeposit.update({
            where: { id: deposit.id },
            data: {
                deductions,
                refundedAmount: refund,
                status: 'SETTLED',
                refundedAt: new Date()
            }
        });

        const closedLease = await tx.lease.update({
            where: { id: lease.id },
            data: {
                status: lease.endDate <= new Date()
                    ? 'EXPIRED'
                    : 'TERMINATED',
                terminatedAt: new Date()
            }
        });

        await tx.unit.update({
            where: { id: lease.unitId },
            data: { status: 'AVAILABLE' }
        });

        await tx.auditLog.create({
            data: {
                organizationId: req.organizationId,
                userId: req.user.id,
                action: 'MOVE_OUT_SETTLED',
                entity: 'Lease',
                entityId: lease.id,
                metadata: {
                    depositId: deposit.id,
                    deductions: String(deductions),
                    refund: String(refund)
                }
            }
        });

        return {
            lease: closedLease,
            deposit: settledDeposit
        };
    });

    return success(res, result, 'Manual move-out settlement recorded');
};
