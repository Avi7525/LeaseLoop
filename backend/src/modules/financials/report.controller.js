
import prisma from '../../config/database.js';

import {
    ApiError,
    success
} from '../../utils/api.js';

import {
    financialPropertyScope
} from './expense.controller.js';

import {
    buildPropertyReport
} from './report.service.js';

import {
    getPeriodRange
} from './financial.utils.js';

const reportInclude = {
    property: {
        select: {
            id: true,
            name: true,
            city: true
        }
    },
    owner: {
        select: {
            id: true,
            name: true
        }
    }
};

export async function generateReport(req, res) {
    const { propertyId, period } = req.body;

    const report = await prisma.$transaction(
        async tx => {
            const property = await tx.property.findFirst({
                where: {
                    id: propertyId,
                    ...financialPropertyScope(req)
                },
                include: {
                    organization: {
                        select: {
                            currency: true
                        }
                    }
                }
            });

            if (!property) {
                throw new ApiError(404, 'Property not found');
            }

            const distribution =
                await tx.distribution.findUnique({
                    where: {
                        ownerId_period: {
                            ownerId: property.ownerId,
                            period
                        }
                    }
                });

            if (distribution?.status === 'PAID') {
                throw new ApiError(
                    409,
                    'Paid distribution period is locked'
                );
            }

            const data = await buildPropertyReport(
                tx,
                property,
                period
            );

            const values = {
                ownerId: property.ownerId,
                totalIncome: data.grossIncome,
                totalExpenses: data.totalExpenses,
                netIncome: data.netIncome,
                occupancyRate: data.occupancy.occupancyRate,
                reportData: data,
                generatedAt: new Date()
            };

            const saved = await tx.financialReport.upsert({
                where: {
                    propertyId_period: {
                        propertyId,
                        period
                    }
                },
                create: {
                    propertyId,
                    period,
                    ...values
                },
                update: values,
                include: reportInclude
            });

            await tx.auditLog.create({
                data: {
                    organizationId: req.organizationId,
                    userId: req.user.id,
                    action: 'FINANCIAL_REPORT_GENERATED',
                    entity: 'FinancialReport',
                    entityId: saved.id,
                    metadata: {
                        propertyId,
                        period,
                        grossIncome: data.grossIncome,
                        netIncome: data.netIncome
                    }
                }
            });

            return saved;
        },
        {
            isolationLevel: 'Serializable'
        }
    );

    return success(
        res,
        report,
        'Financial report generated'
    );
}

function reportScope(req) {
    return {
        property: financialPropertyScope(req),

        ...(req.user.role === 'OWNER'
            ? {
                owner: {
                    userId: req.user.id,
                    organizationId: req.organizationId
                }
            }
            : {})
    };
}

export async function listReports(req, res) {
    const { propertyId, period } = req.query;

    const where = reportScope(req);

    if (propertyId) {
        if (typeof propertyId !== 'string') {
            throw new ApiError(400, 'Invalid property ID');
        }

        where.propertyId = propertyId;
    }

    if (period) {
        try {
            getPeriodRange(period);
        } catch {
            throw new ApiError(
                400,
                'Invalid reporting period'
            );
        }

        where.period = period;
    }

    const page = Math.min(
        10000,
        Math.max(1, parseInt(req.query.page, 10) || 1)
    );

    const limit = Math.min(
        100,
        Math.max(1, parseInt(req.query.limit, 10) || 20)
    );

    const [reports, total] = await prisma.$transaction([
        prisma.financialReport.findMany({
            where,
            include: reportInclude,
            orderBy: [
                { period: 'desc' },
                { generatedAt: 'desc' }
            ],
            skip: (page - 1) * limit,
            take: limit
        }),

        prisma.financialReport.count({
            where
        })
    ], {
        isolationLevel: 'RepeatableRead'
    });

    return success(res, {
        reports,
        pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit)
        }
    });
}

export async function getReport(req, res) {
    const report = await prisma.financialReport.findFirst({
        where: {
            id: req.params.id,
            ...reportScope(req)
        },
        include: reportInclude
    });

    if (!report) {
        throw new ApiError(
            404,
            'Financial report not found'
        );
    }

    return success(res, report);
}
