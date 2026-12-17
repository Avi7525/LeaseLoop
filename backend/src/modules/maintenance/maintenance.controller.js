import crypto from 'node:crypto';

import prisma from '../../config/database.js';

import {
    ApiError,
    success
} from '../../utils/api.js';

import {
    classifyPriority
} from './maintenance.utils.js';

export function ticketScope(req) {
    return {
        tenant: {
            organizationId: req.organizationId,

            ...(req.user.role === 'TENANT'
                ? { userId: req.user.id }
                : {})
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
        },

        ...(req.user.role === 'CONTRACTOR'
            ? {
                contractor: {
                    organizationId: req.organizationId,
                    userId: req.user.id
                }
            }
            : {})
    };
}

const ticketInclude = {
    tenant: {
        select: {
            id: true,
            firstName: true,
            lastName: true
        }
    },

    unit: {
        include: {
            building: {
                include: {
                    property: {
                        select: {
                            id: true,
                            name: true,
                            address: true,
                            city: true
                        }
                    }
                }
            }
        }
    },

    contractor: {
        select: {
            id: true,
            name: true,
            specialty: true
        }
    }
};

export async function createTicket(req, res) {
    const ticket = await prisma.$transaction(
        async tx => {

            const tenant = await tx.tenant.findFirst({
                where: {
                    userId: req.user.id,
                    organizationId: req.organizationId
                }
            });

            if (!tenant) {
                throw new ApiError(
                    404,
                    'Tenant profile not found'
                );
            }

            const now = new Date();

            const lease = await tx.lease.findFirst({
                where: {
                    tenantId: tenant.id,
                    unitId: req.body.unitId,

                    status: {
                        in: ['ACTIVE', 'EXPIRING']
                    },

                    startDate: { lte: now },
                    endDate: { gt: now },

                    unit: {
                        building: {
                            property: {
                                organizationId:
                                    req.organizationId,
                                isActive: true
                            }
                        }
                    }
                }
            });

            if (!lease) {
                throw new ApiError(
                    403,
                    'No active lease for this unit'
                );
            }

            const priority = classifyPriority(req.body);

            const created = await tx.maintenanceTicket.create({
                data: {
                    ticketNumber:
                        `MNT-${crypto.randomUUID()}`,

                    tenantId: tenant.id,
                    unitId: req.body.unitId,

                    title: req.body.title,
                    description: req.body.description,
                    category: req.body.category,

                    priority,
                    status: 'OPEN',

                    updates: {
                        create: {
                            authorId: req.user.id,
                            message: 'Maintenance request submitted',
                            status: 'OPEN'
                        }
                    }
                },

                include: ticketInclude
            });

            await tx.auditLog.create({
                data: {
                    organizationId: req.organizationId,
                    userId: req.user.id,

                    action: 'MAINTENANCE_TICKET_CREATED',
                    entity: 'MaintenanceTicket',
                    entityId: created.id,

                    metadata: {
                        priority,
                        category: created.category
                    }
                }
            });

            return created;
        },
        {
            isolationLevel: 'Serializable'
        }
    );

    return success(
        res,
        ticket,
        'Maintenance ticket created',
        201
    );
}

export async function listTickets(req, res) {
    const where = ticketScope(req);

    const statuses = [
        'OPEN',
        'ASSIGNED',
        'IN_PROGRESS',
        'ON_HOLD',
        'RESOLVED',
        'CLOSED',
        'CANCELLED'
    ];

    const priorities = [
        'LOW',
        'MEDIUM',
        'HIGH',
        'EMERGENCY'
    ];

    if (req.query.status !== undefined) {
        if (!statuses.includes(req.query.status)) {
            throw new ApiError(400, 'Invalid status');
        }

        where.status = req.query.status;
    }

    if (req.query.priority !== undefined) {
        if (!priorities.includes(req.query.priority)) {
            throw new ApiError(400, 'Invalid priority');
        }

        where.priority = req.query.priority;
    }

    const page = Math.max(
        1,
        Number.parseInt(req.query.page, 10) || 1
    );

    const limit = Math.min(
        100,
        Math.max(
            1,
            Number.parseInt(req.query.limit, 10) || 20
        )
    );

    if (page > 10000) {
        throw new ApiError(400, 'Page limit exceeded');
    }

    const [tickets, total] = await Promise.all([
        prisma.maintenanceTicket.findMany({
            where,
            include: ticketInclude,

            orderBy: [
                { priority: 'desc' },
                { createdAt: 'desc' }
            ],

            skip: (page - 1) * limit,
            take: limit
        }),

        prisma.maintenanceTicket.count({ where })
    ]);

    return success(res, {
        tickets,
        pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit)
        }
    });
}

export async function getTicket(req, res) {
    const ticket = await prisma.maintenanceTicket.findFirst({
        where: {
            id: req.params.id,
            ...ticketScope(req)
        },

        include: {
            ...ticketInclude,

            updates: {
                orderBy: {
                    createdAt: 'asc'
                }
            }
        }
    });

    if (!ticket) {
        throw new ApiError(
            404,
            'Maintenance ticket not found'
        );
    }

    return success(res, ticket);
}
