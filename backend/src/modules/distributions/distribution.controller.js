import prisma from '../../config/database.js';

import {
    ApiError,
    success
} from '../../utils/api.js';

import {
    buildOwnerDistribution
} from './distribution.service.js';

import {
    distributionStatuses
} from './distribution.validation.js';

import {
    getPeriodRange
} from '../financials/financial.utils.js';

const distributionInclude = {
    owner: {
        select: {
            id: true,
            name: true,
            email: true
        }
    }
};

export function distributionScope(req) {
    return {
        owner: {
            organizationId: req.organizationId,

            ...(req.user.role === 'OWNER'
                ? { userId: req.user.id }
                : {})
        }
    };
}

export async function generateDistribution(req, res) {
    const { ownerId, period } = req.body;

    const result = await prisma.$transaction(
        async tx => {
            const owner = await tx.owner.findFirst({
                where: {
                    id: ownerId,
                    organizationId: req.organizationId
                }
            });

            if (!owner) {
                throw new ApiError(404, 'Owner not found');
            }

            const existing = await tx.distribution.findUnique({
                where: {
                    ownerId_period: {
                        ownerId,
                        period
                    }
                }
            });

            if (existing && existing.status !== 'PENDING') {
                throw new ApiError(
                    409,
                    'Approved or paid distributions cannot be regenerated'
                );
            }

            const calculation = await buildOwnerDistribution(
                tx,
                req.organizationId,
                ownerId,
                period
            );

            const values = {
                grossIncome: calculation.grossIncome,
                totalExpenses: calculation.totalExpenses,
                managementFee: calculation.managementFee,
                netAmount: calculation.netAmount
            };

            const distribution = await tx.distribution.upsert({
                where: {
                    ownerId_period: {
                        ownerId,
                        period
                    }
                },

                create: {
                    ownerId,
                    period,
                    ...values,
                    status: 'PENDING'
                },

                update: values,

                include: distributionInclude
            });

            await tx.auditLog.create({
                data: {
                    organizationId: req.organizationId,
                    userId: req.user.id,
                    action: 'DISTRIBUTION_GENERATED',
                    entity: 'Distribution',
                    entityId: distribution.id,

                    metadata: {
                        ownerId,
                        period,
                        propertyCount: calculation.propertyCount,
                        grossIncome: calculation.grossIncome,
                        totalExpenses: calculation.totalExpenses,
                        managementFee: calculation.managementFee,
                        netAmount: calculation.netAmount,
                        deficit: calculation.deficit,
                        provisional: calculation.provisional,
                        properties: calculation.properties
                    }
                }
            });

            return {
                distribution,
                calculation
            };
        },

        {
            isolationLevel: 'Serializable'
        }
    );

    return success(
        res,
        result,
        'Owner distribution generated'
    );
}

export async function listDistributions(req, res) {
    const {
        ownerId,
        period,
        status
    } = req.query;

    const where = distributionScope(req);

    if (ownerId) {
        if (typeof ownerId !== 'string') {
            throw new ApiError(400, 'Invalid owner ID');
        }

        where.ownerId = ownerId;
    }

    if (period) {
        try {
            getPeriodRange(period);
        } catch {
            throw new ApiError(400, 'Invalid period');
        }

        where.period = period;
    }

    if (status) {
        if (!distributionStatuses.includes(status)) {
            throw new ApiError(
                400,
                'Invalid distribution status'
            );
        }

        where.status = status;
    }

    const page = Math.min(
        10000,
        Math.max(1, parseInt(req.query.page, 10) || 1)
    );

    const limit = Math.min(
        100,
        Math.max(1, parseInt(req.query.limit, 10) || 20)
    );

    const [distributions, total, totals] =
        await prisma.$transaction([
            prisma.distribution.findMany({
                where,
                include: distributionInclude,

                orderBy: [
                    { period: 'desc' },
                    { createdAt: 'desc' }
                ],

                skip: (page - 1) * limit,
                take: limit
            }),

            prisma.distribution.count({
                where
            }),

            prisma.distribution.groupBy({
                by: ['status'],
                where,

                _sum: {
                    netAmount: true
                },

                _count: {
                    _all: true
                }
            })
        ], {
            isolationLevel: 'RepeatableRead'
        });

    const summary = {
        PENDING: {
            count: 0,
            amount: '0.00'
        },

        APPROVED: {
            count: 0,
            amount: '0.00'
        },

        PAID: {
            count: 0,
            amount: '0.00'
        }
    };

    for (const item of totals) {
        if (Object.hasOwn(summary, item.status)) {
            summary[item.status] = {
                count: item._count._all,

                amount:
                    item._sum.netAmount?.toFixed(2)
                    ?? '0.00'
            };
        }
    }

    return success(res, {
        distributions,
        summary,

        pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit)
        }
    });
}

export async function getDistribution(req, res) {
    const distribution =
        await prisma.distribution.findFirst({
            where: {
                id: req.params.id,
                ...distributionScope(req)
            },

            include: distributionInclude
        });

    if (!distribution) {
        throw new ApiError(
            404,
            'Distribution not found'
        );
    }

    return success(res, distribution);
}
