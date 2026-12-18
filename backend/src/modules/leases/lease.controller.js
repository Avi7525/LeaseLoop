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

const leaseScope = req => ({
    ...staffScope(req),
    ...(req.user.role === 'TENANT' ? {
        tenant: {
            organizationId: req.organizationId,
            userId: req.user.id
        }
    } : {})
});

export const documentHash = lease => {
    const document = JSON.stringify({
        leaseNumber: lease.leaseNumber,
        tenantId: lease.tenantId,
        unitId: lease.unitId,
        startDate: lease.startDate.toISOString(),
        endDate: lease.endDate.toISOString(),
        monthlyRent: String(lease.monthlyRent),
        securityDeposit: String(lease.securityDeposit),
        rentDueDay: lease.rentDueDay,
        gracePeriodDays: lease.gracePeriodDays,
        lateFeeAmount: String(lease.lateFeeAmount),
        terms: lease.terms
    });

    return crypto
        .createHash('sha256')
        .update(document)
        .digest('hex');
};

export const createLease = async (req, res) => {
    const lease = await prisma.$transaction(async tx => {
        const application = await tx.rentalApplication.findFirst({
            where: {
                id: req.body.applicationId,
                status: 'APPROVED',
                ...staffScope(req)
            },
            include: {
                unit: true,
                lease: true
            }
        });

        if (!application) {
            throw new ApiError(404, 'Approved application not found');
        }

        if (application.lease) {
            throw new ApiError(409, 'Lease already exists');
        }

        if (application.unit.status !== 'AVAILABLE') {
            throw new ApiError(409, 'Unit is not available');
        }

        const startDate = new Date(req.body.startDate);
        const endDate = new Date(req.body.endDate);

        const overlapping = await tx.lease.findFirst({
            where: {
                unitId: application.unitId,
                status: {
                    in: [
                        'DRAFT',
                        'PENDING_SIGNATURE',
                        'ACTIVE',
                        'EXPIRING'
                    ]
                },
                startDate: { lt: endDate },
                endDate: { gt: startDate }
            }
        });

        if (overlapping) {
            throw new ApiError(409, 'Overlapping lease exists');
        }

        const settings = await tx.organizationSetting.findUnique({
            where: {
                organizationId: req.organizationId
            }
        });

        return tx.lease.create({
            data: {
                applicationId: application.id,
                tenantId: application.tenantId,
                unitId: application.unitId,
                leaseNumber: `LEASE-${crypto.randomUUID()}`,
                startDate,
                endDate,
                monthlyRent: application.unit.monthlyRent,
                securityDeposit: application.unit.deposit,
                rentDueDay: settings?.rentDueDay ?? 1,
                gracePeriodDays: settings?.gracePeriod ?? 5,
                lateFeeAmount: settings?.lateFeeAmount ?? 50,
                terms: req.body.terms,
                status: 'PENDING_SIGNATURE'
            }
        });
    }, {
        isolationLevel: 'Serializable'
    });

    return success(res, {
        ...lease,
        documentHash: documentHash(lease)
    }, 'Lease agreement created', 201);
};

export const listLeases = async (req, res) => {
    const leases = await prisma.lease.findMany({
        where: leaseScope(req),
        include: {
            tenant: true,
            unit: true,
            signatures: true
        },
        orderBy: { createdAt: 'desc' },
        take: 100
    });

    return success(res, leases.map(lease => ({
        ...lease,
        documentHash: documentHash(lease)
    })));
};

export const getLease = async (req, res) => {
    const lease = await prisma.lease.findFirst({
        where: {
            id: req.params.id,
            ...leaseScope(req)
        },
        include: {
            tenant: true,
            unit: true,
            signatures: true
        }
    });

    if (!lease) {
        throw new ApiError(404, 'Lease not found');
    }

    return success(res, {
        ...lease,
        documentHash: documentHash(lease)
    });
};

export const signLease = async (req, res) => {
    const signature = await prisma.$transaction(async tx => {
        const lease = await tx.lease.findFirst({
            where: {
                id: req.params.id,
                ...leaseScope(req),
                status: 'PENDING_SIGNATURE'
            }
        });

        if (!lease) {
            throw new ApiError(404, 'Signable lease not found');
        }

        if (req.body.documentHash !== documentHash(lease)) {
            throw new ApiError(409, 'Lease document has changed');
        }

        const existing = await tx.leaseSignature.findFirst({
            where: {
                leaseId: lease.id,
                userId: req.user.id
            }
        });

        if (existing) {
            throw new ApiError(409, 'Lease already signed by user');
        }

        return tx.leaseSignature.create({
            data: {
                leaseId: lease.id,
                userId: req.user.id,
                signerName: req.body.signerName,
                signerRole: req.user.role,
                documentHash: documentHash(lease),
                consentGiven: true,
                ipAddress: req.ip
            }
        });
    }, {
        isolationLevel: 'Serializable'
    });

    return success(res, signature, 'Signature recorded', 201);
};

export const activateLease = async (req, res) => {
    const activated = await prisma.$transaction(async tx => {
        const lease = await tx.lease.findFirst({
            where: {
                id: req.params.id,
                ...staffScope(req),
                status: 'PENDING_SIGNATURE'
            },
            include: {
                signatures: true,
                unit: true,
                tenant: true
            }
        });

        if (!lease) {
            throw new ApiError(404, 'Pending lease not found');
        }

        const hash = documentHash(lease);

        const tenantSigned = lease.signatures.some(s =>
            s.signerRole === 'TENANT' &&
            s.userId === lease.tenant.userId &&
            s.consentGiven &&
            s.documentHash === hash
        );

        const staffSigned = lease.signatures.some(s =>
            ['ADMIN', 'MANAGER'].includes(s.signerRole) &&
            s.consentGiven &&
            s.documentHash === hash
        );

        if (!tenantSigned || !staffSigned) {
            throw new ApiError(400, 'Both signatures are required');
        }

        const now = new Date();

        if (lease.startDate > now || lease.endDate <= now) {
            throw new ApiError(409, 'Lease is outside its activation period');
        }

        const overlapping = await tx.lease.findFirst({
            where: {
                id: { not: lease.id },
                unitId: lease.unitId,
                status: { in: ['ACTIVE', 'EXPIRING'] },
                startDate: { lt: lease.endDate },
                endDate: { gt: lease.startDate }
            }
        });

        if (overlapping) {
            throw new ApiError(409, 'Unit has an overlapping active lease');
        }

        const claimed = await tx.unit.updateMany({
            where: {
                id: lease.unitId,
                status: 'AVAILABLE'
            },
            data: {
                status: 'OCCUPIED'
            }
        });

        if (claimed.count !== 1) {
            throw new ApiError(409, 'Unit is no longer available');
        }

        const updated = await tx.lease.update({
            where: { id: lease.id },
            data: { status: 'ACTIVE' }
        });

        await tx.securityDeposit.create({
            data: {
                leaseId: lease.id,
                amount: lease.securityDeposit,
                status: 'PENDING'
            }
        });

        await tx.auditLog.create({
            data: {
                organizationId: req.organizationId,
                userId: req.user.id,
                action: 'LEASE_ACTIVATED',
                entity: 'Lease',
                entityId: lease.id
            }
        });

        return updated;
    }, {
        isolationLevel: 'Serializable'
    });

    return success(res, activated, 'Lease activated');
};
