
import {
    money,
    getPeriodRange,
    calculateFinancialSummary,
    calculateOccupancyRate
} from './financial.utils.js';

export async function buildPropertyReport(tx, property, period) {
    const range = getPeriodRange(period);

    const [
        payments,
        expenses,
        settings,
        totalUnits,
        occupiedUnits
    ] = await Promise.all([
        tx.payment.aggregate({
            where: {
                status: 'SUCCEEDED',
                paidAt: {
                    gte: range.start,
                    lt: range.end
                },
                invoice: {
                    lease: {
                        unit: {
                            building: {
                                propertyId: property.id
                            }
                        }
                    }
                }
            },
            _sum: { amount: true },
            _count: { _all: true }
        }),

        tx.expense.groupBy({
            by: ['category'],
            where: {
                propertyId: property.id,
                category: {
                    not: 'MANAGEMENT_FEE'
                },
                expenseDate: {
                    gte: range.start,
                    lt: range.end
                }
            },
            _sum: { amount: true },
            _count: { _all: true }
        }),

        tx.organizationSetting.findUnique({
            where: {
                organizationId: property.organizationId
            }
        }),

        tx.unit.count({
            where: {
                building: {
                    propertyId: property.id
                },
                status: {
                    not: 'INACTIVE'
                }
            }
        }),

        tx.unit.count({
            where: {
                building: {
                    propertyId: property.id
                },
                status: 'OCCUPIED'
            }
        })
    ]);

    const grossIncome = money(
        payments._sum.amount ?? 0
    );

    const totalExpenses = expenses.reduce(
        (total, item) =>
            total.plus(item._sum.amount ?? 0),
        money(0)
    );

    const summary = calculateFinancialSummary({
        grossIncome,
        totalExpenses,
        managementFeePercentage:
            settings?.managementFee ?? 10
    });

    const occupancyRate = calculateOccupancyRate(
        occupiedUnits,
        totalUnits
    );

    return {
        propertyId: property.id,
        ownerId: property.ownerId,
        propertyName: property.name,
        period,
        accountingBasis: 'CASH',
        currency: property.organization?.currency ?? 'USD',

        ...summary,

        paymentCount: payments._count._all,

        expenseBreakdown: expenses.map(item => ({
            category: item.category,
            amount: money(
                item._sum.amount ?? 0
            ).toFixed(2),
            count: item._count._all
        })),

        occupancy: {
            totalUnits,
            occupiedUnits,
            occupancyRate,
            measurement: 'CURRENT_SNAPSHOT'
        },

        periodStart: range.start.toISOString(),
        periodEnd: range.end.toISOString(),
        generatedAt: new Date().toISOString()
    };
}
