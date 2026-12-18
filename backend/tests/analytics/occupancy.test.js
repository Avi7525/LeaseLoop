import { describe, it, expect } from 'vitest';

import {
    summarizeUnits,
    buildPortfolioAnalytics
} from '../../src/modules/analytics/occupancy.service.js';

function unit(status, monthlyRent = 1000) {
    return { status, monthlyRent };
}

describe('Occupancy analytics', () => {

    it('handles empty portfolios', () => {
        const result = summarizeUnits([]);

        expect(result.totalUnits).toBe(0);
        expect(result.occupancyRate).toBe('0.00');
        expect(result.potentialMonthlyRent).toBe('0.00');
    });

    it('counts total units', () => {
        expect(summarizeUnits([
            unit('OCCUPIED'),
            unit('AVAILABLE')
        ]).totalUnits).toBe(2);
    });

    it('counts occupied units', () => {
        expect(summarizeUnits([
            unit('OCCUPIED'),
            unit('AVAILABLE')
        ]).occupiedUnits).toBe(1);
    });

    it('counts available units', () => {
        expect(summarizeUnits([
            unit('AVAILABLE'),
            unit('AVAILABLE')
        ]).availableUnits).toBe(2);
    });

    it('counts maintenance units', () => {
        expect(summarizeUnits([
            unit('MAINTENANCE')
        ]).maintenanceUnits).toBe(1);
    });

    it('counts inactive units', () => {
        expect(summarizeUnits([
            unit('INACTIVE')
        ]).inactiveUnits).toBe(1);
    });

    it('excludes inactive units from active totals', () => {
        expect(summarizeUnits([
            unit('OCCUPIED'),
            unit('INACTIVE')
        ]).activeUnits).toBe(1);
    });

    it('calculates full occupancy', () => {
        expect(summarizeUnits([
            unit('OCCUPIED'),
            unit('OCCUPIED')
        ]).occupancyRate).toBe('100.00');
    });

    it('calculates zero occupancy', () => {
        expect(summarizeUnits([
            unit('AVAILABLE')
        ]).occupancyRate).toBe('0.00');
    });

    it('calculates partial occupancy', () => {
        expect(summarizeUnits([
            unit('OCCUPIED'),
            unit('AVAILABLE'),
            unit('MAINTENANCE')
        ]).occupancyRate).toBe('33.33');
    });

    it('calculates available-unit vacancy rate', () => {
        expect(summarizeUnits([
            unit('AVAILABLE'),
            unit('OCCUPIED')
        ]).vacancyRate).toBe('50.00');
    });

    it('handles fully inactive portfolios', () => {
        const result = summarizeUnits([
            unit('INACTIVE'),
            unit('INACTIVE')
        ]);

        expect(result.activeUnits).toBe(0);
        expect(result.occupancyRate).toBe('0.00');
        expect(result.vacancyRate).toBe('0.00');
    });

    it('calculates potential monthly rent', () => {
        expect(summarizeUnits([
            unit('OCCUPIED', 1500),
            unit('AVAILABLE', 1200),
            unit('MAINTENANCE', 1000)
        ]).potentialMonthlyRent).toBe('3700.00');
    });

    it('excludes inactive rental amounts', () => {
        expect(summarizeUnits([
            unit('OCCUPIED', 1500),
            unit('INACTIVE', 900)
        ]).potentialMonthlyRent).toBe('1500.00');
    });

    it('calculates occupied monthly rent', () => {
        expect(summarizeUnits([
            unit('OCCUPIED', 1500),
            unit('AVAILABLE', 1200)
        ]).occupiedMonthlyRent).toBe('1500.00');
    });

    it('calculates available monthly rent', () => {
        expect(summarizeUnits([
            unit('AVAILABLE', 1200),
            unit('MAINTENANCE', 1000)
        ]).availableMonthlyRent).toBe('1200.00');
    });

    it('calculates unrealized monthly rent', () => {
        expect(summarizeUnits([
            unit('OCCUPIED', 1500),
            unit('AVAILABLE', 1200),
            unit('MAINTENANCE', 1000)
        ]).unrealizedMonthlyRent).toBe('2200.00');
    });

    it('maintains decimal precision', () => {
        expect(summarizeUnits([
            unit('AVAILABLE', '0.10'),
            unit('OCCUPIED', '0.20')
        ]).potentialMonthlyRent).toBe('0.30');
    });

    it('handles zero rental amounts', () => {
        expect(summarizeUnits([
            unit('AVAILABLE', 0)
        ]).potentialMonthlyRent).toBe('0.00');
    });

    it('handles missing rental amounts', () => {
        expect(summarizeUnits([
            { status: 'AVAILABLE' }
        ]).potentialMonthlyRent).toBe('0.00');
    });

    it('reconciles unit status totals', () => {
        const result = summarizeUnits([
            unit('OCCUPIED'),
            unit('AVAILABLE'),
            unit('MAINTENANCE'),
            unit('INACTIVE')
        ]);

        expect(
            result.occupiedUnits +
            result.availableUnits +
            result.maintenanceUnits +
            result.inactiveUnits
        ).toBe(result.totalUnits);
    });

    it('aggregates multiple properties correctly', async () => {
        const tx = {
            property: {
                findMany: async () => [
                    {
                        id: 'property-1',
                        name: 'Property One',
                        isActive: true,
                        buildings: [
                            {
                                units: [
                                    unit('OCCUPIED', 1500)
                                ]
                            }
                        ]
                    },
                    {
                        id: 'property-2',
                        name: 'Property Two',
                        isActive: true,
                        buildings: [
                            {
                                units: [
                                    unit('AVAILABLE', 1200),
                                    unit('MAINTENANCE', 1000)
                                ]
                            }
                        ]
                    }
                ]
            }
        };

        const result = await buildPortfolioAnalytics(
            tx,
            { organizationId: 'demo' }
        );

        expect(result.summary.totalProperties).toBe(2);
        expect(result.summary.totalBuildings).toBe(2);
        expect(result.summary.totalUnits).toBe(3);
        expect(result.summary.occupancyRate).toBe('33.33');
        expect(result.summary.potentialMonthlyRent).toBe('3700.00');
    });

    it('labels analytics as current snapshot', async () => {
        const tx = {
            property: {
                findMany: async () => []
            }
        };

        const result = await buildPortfolioAnalytics(tx, {});

        expect(result.measurement).toBe('CURRENT_SNAPSHOT');
        expect(result.summary.totalProperties).toBe(0);
    });

    it('passes property scope to database query', async () => {
        const scope = {
            organizationId: 'demo',
            managerId: 'manager-1',
            isActive: true
        };

        const tx = {
            property: {
                findMany: async query => {
                    expect(query.where).toEqual(scope);
                    return [];
                }
            }
        };

        await buildPortfolioAnalytics(tx, scope);
    });
});
