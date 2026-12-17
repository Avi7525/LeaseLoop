import prisma from '../../config/database.js';
import { ApiError, success } from '../../utils/api.js';

const staffScope = (req) => ({
    unit: {
        building: {
            property: {
                organizationId: req.organizationId,
                ...(req.user.role === 'MANAGER'
                    ? { managerId: req.user.id }
                    : {})
            }
        }
    },
    tenant: {
        organizationId: req.organizationId
    }
});

const tenantProfile = async (req) => {
    const tenant = await prisma.tenant.findFirst({
        where: {
            userId: req.user.id,
            organizationId: req.organizationId
        }
    });

    if (!tenant) {
        throw new ApiError(404, 'Tenant profile not found');
    }

    return tenant;
};

export const availableUnits = async (req, res) => {
    const units = await prisma.unit.findMany({
        where: {
            status: 'AVAILABLE',
            building: {
                property: {
                    organizationId: req.organizationId,
                    isActive: true
                }
            }
        },
        include: {
            building: {
                include: {
                    property: {
                        select: {
                            id: true,
                            name: true,
                            city: true,
                            state: true,
                            address: true
                        }
                    }
                }
            }
        },
        take: 100,
        orderBy: { unitNumber: 'asc' }
    });

    return success(res, units);
};

export const createApplication = async (req, res) => {
    const tenant = await tenantProfile(req);

    const application = await prisma.$transaction(async tx => {
        const unit = await tx.unit.findFirst({
            where: {
                id: req.body.unitId,
                status: 'AVAILABLE',
                building: {
                    property: {
                        organizationId: req.organizationId,
                        isActive: true
                    }
                }
            }
        });

        if (!unit) {
            throw new ApiError(404, 'Available unit not found');
        }

        const existing = await tx.rentalApplication.findFirst({
            where: {
                tenantId: tenant.id,
                unitId: unit.id,
                status: {
                    in: ['PENDING', 'UNDER_REVIEW', 'APPROVED']
                }
            }
        });

        if (existing) {
            throw new ApiError(409, 'Application already exists');
        }

        return tx.rentalApplication.create({
            data: {
                ...req.body,
                tenantId: tenant.id,
                status: 'PENDING'
            }
        });
    }, {
        isolationLevel: 'Serializable'
    });

    return success(res, application, 'Application submitted', 201);
};

export const listApplications = async (req, res) => {
    let where;

    if (req.user.role === 'TENANT') {
        const tenant = await tenantProfile(req);
        where = { tenantId: tenant.id };
    } else {
        where = staffScope(req);
    }

    const applications = await prisma.rentalApplication.findMany({
        where,
        include: {
            tenant: true,
            unit: {
                include: {
                    building: {
                        include: {
                            property: {
                                select: {
                                    id: true,
                                    name: true
                                }
                            }
                        }
                    }
                }
            },
            creditCheck: true,
            lease: true
        },
        orderBy: { createdAt: 'desc' },
        take: 100
    });

    return success(res, applications);
};

export const giveCreditConsent = async (req, res) => {
    const tenant = await tenantProfile(req);

    const application = await prisma.rentalApplication.findFirst({
        where: {
            id: req.params.id,
            tenantId: tenant.id,
            status: {
                in: ['PENDING', 'UNDER_REVIEW']
            }
        }
    });

    if (!application) {
        throw new ApiError(404, 'Eligible application not found');
    }

    const creditCheck = await prisma.creditCheck.upsert({
        where: {
            applicationId: application.id
        },
        update: {
            consentGiven: true
        },
        create: {
            applicationId: application.id,
            provider: 'DEMO',
            consentGiven: true,
            result: 'PENDING'
        }
    });

    return success(res, creditCheck, 'Credit check consent recorded');
};

export const recordCreditResult = async (req, res) => {
    const application = await prisma.rentalApplication.findFirst({
        where: {
            id: req.params.id,
            ...staffScope(req),
            status: {
                in: ['PENDING', 'UNDER_REVIEW']
            }
        },
        include: { creditCheck: true }
    });

    if (!application) {
        throw new ApiError(404, 'Application not found');
    }

    if (!application.creditCheck?.consentGiven) {
        throw new ApiError(400, 'Tenant consent is required');
    }

    const result = await prisma.creditCheck.update({
        where: {
            applicationId: application.id
        },
        data: {
            creditScore: req.body.creditScore,
            result: 'COMPLETED',
            notes: req.body.notes,
            checkedAt: new Date()
        }
    });

    return success(res, result, 'Demo credit result recorded');
};

export const reviewApplication = async (req, res) => {
    const application = await prisma.rentalApplication.findFirst({
        where: {
            id: req.params.id,
            ...staffScope(req)
        },
        include: {
            creditCheck: true,
            unit: true
        }
    });

    if (!application) {
        throw new ApiError(404, 'Application not found');
    }

    const allowedTransitions = {
        PENDING: ['UNDER_REVIEW', 'REJECTED'],
        UNDER_REVIEW: ['APPROVED', 'REJECTED']
    };

    if (!allowedTransitions[application.status]?.includes(req.body.status)) {
        throw new ApiError(409, 'Invalid application status transition');
    }

    if (req.body.status === 'APPROVED') {
        if (!application.creditCheck?.consentGiven ||
            application.creditCheck.result !== 'COMPLETED') {
            throw new ApiError(400, 'Credit check must be completed');
        }

        if (application.unit.status !== 'AVAILABLE') {
            throw new ApiError(409, 'Unit is no longer available');
        }
    }

    const updated = await prisma.rentalApplication.updateMany({
        where: {
            id: application.id,
            status: application.status,
            ...staffScope(req)
        },
        data: {
            status: req.body.status,
            notes: req.body.notes,
            reviewedAt: new Date()
        }
    });

    if (updated.count !== 1) {
        throw new ApiError(409, 'Application changed during review');
    }

    return success(res, {
        id: application.id,
        status: req.body.status
    }, 'Application reviewed');
};
