import {
    ApiError
} from '../../utils/api.js';

import {
    buildPortfolioAnalytics
} from '../analytics/occupancy.service.js';

import {
    buildOwnerDistribution
} from '../distributions/distribution.service.js';

export async function buildOwnerDashboard(
    tx,
    organizationId,
    userId,
    period
) {
    const owner = await tx.owner.findFirst({
        where: {
            organizationId,
            userId
        },

        select: {
            id: true,
            name: true,
            email: true,
            phone: true
        }
    });

    if (!owner) {
        throw new ApiError(
            404,
            'Owner profile not found'
        );
    }

    const propertyScope = {
        organizationId,
        ownerId: owner.id,
        isActive: true
    };

    const analytics = await buildPortfolioAnalytics(
        tx,
        propertyScope
    );

    const propertyCount = await tx.property.count({
        where: {
            organizationId,
            ownerId: owner.id
        }
    });

    const financials = propertyCount > 0
        ? await buildOwnerDistribution(
            tx,
            organizationId,
            owner.id,
            period
        )
        : {
            ownerId: owner.id,
            period,
            propertyCount: 0,
            accountingBasis: 'CASH',
            grossIncome: '0.00',
            totalExpenses: '0.00',
            managementFee: '0.00',
            netIncome: '0.00',
            netAmount: '0.00',
            deficit: '0.00',
            properties: []
        };

    const distribution = await tx.distribution.findUnique({
        where: {
            ownerId_period: {
                ownerId: owner.id,
                period
            }
        }
    });

    const recentDistributions =
        await tx.distribution.findMany({
            where: {
                ownerId: owner.id,
                owner: {
                    organizationId
                }
            },

            orderBy: {
                period: 'desc'
            },

            take: 6
        });

    const recentReports =
        await tx.financialReport.findMany({
            where: {
                ownerId: owner.id,

                property: {
                    organizationId,
                    ownerId: owner.id
                }
            },

            orderBy: [
                { period: 'desc' },
                { generatedAt: 'desc' }
            ],

            take: 6,

            select: {
                id: true,
                period: true,
                totalIncome: true,
                totalExpenses: true,
                netIncome: true,
                occupancyRate: true,
                generatedAt: true,

                property: {
                    select: {
                        id: true,
                        name: true
                    }
                }
            }
        });

    return {
        owner,
        period,

        generatedAt: new Date().toISOString(),

        portfolio: analytics.summary,

        properties: analytics.properties,

        financials,

        distribution,

        recentDistributions,

        recentReports: recentReports.map(report => ({
            ...report,

            downloadPath:
                `/api/financial-reports/${report.id}/pdf`
        })),

        metadata: {
            occupancyMeasurement: 'CURRENT_SNAPSHOT',
            accountingBasis: 'CASH',
            financialsIncludeInactiveProperties: true,
            payoutMethod: 'MANUAL',
            currency:
                financials.currency ??
                'USD'
        }
    };
}
