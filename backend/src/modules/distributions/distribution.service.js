import {
    ApiError
} from '../../utils/api.js';

import {
    buildPropertyReport
} from '../financials/report.service.js';

import {
    calculateOwnerDistribution
} from './distribution.utils.js';

import {
    getCurrentPeriod
} from '../financials/financial.utils.js';

export async function buildOwnerDistribution(
    tx,
    organizationId,
    ownerId,
    period
) {
    const owner = await tx.owner.findFirst({
        where: {
            id: ownerId,
            organizationId
        }
    });

    if (!owner) {
        throw new ApiError(
            404,
            'Owner not found'
        );
    }

    const properties = await tx.property.findMany({
        where: {
            organizationId,
            ownerId
        },

        include: {
            organization: {
                select: {
                    currency: true
                }
            }
        },

        orderBy: {
            name: 'asc'
        }
    });

    if (properties.length === 0) {
        throw new ApiError(
            409,
            'Owner has no properties'
        );
    }

    const reports = [];

    for (const property of properties) {
        const report = await buildPropertyReport(
            tx,
            property,
            period
        );

        reports.push(report);
    }

    const summary = calculateOwnerDistribution(
        reports
    );

    return {
        ownerId: owner.id,
        ownerName: owner.name,
        organizationId,
        period,

        currency:
            properties[0].organization?.currency ?? 'USD',

        accountingBasis: 'CASH',

        provisional:
            period >= getCurrentPeriod(),

        ...summary,

        properties: reports.map(report => ({
            propertyId: report.propertyId,
            propertyName: report.propertyName,
            grossIncome: report.grossIncome,
            totalExpenses: report.totalExpenses,
            managementFee: report.managementFee,
            netIncome: report.netIncome
        })),

        calculatedAt: new Date().toISOString()
    };
}
