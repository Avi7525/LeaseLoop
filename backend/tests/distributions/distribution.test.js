import { describe, it, expect } from 'vitest';

import {
    calculateOwnerDistribution,
    canTransitionDistribution
} from '../../src/modules/distributions/distribution.utils.js';

import {
    generateDistributionSchema,
    confirmPayoutSchema
} from '../../src/modules/distributions/distribution.validation.js';

const ownerId = '12345678-1234-4234-8234-123456789012';

function property(
    grossIncome,
    totalExpenses,
    managementFee
) {
    return {
        grossIncome,
        totalExpenses,
        managementFee
    };
}

describe('Owner distribution calculations', () => {

    it('calculates single property income', () => {
        const result = calculateOwnerDistribution([
            property('750', '280.75', '75')
        ]);

        expect(result.netAmount).toBe('394.25');
    });

    it('aggregates multiple properties', () => {
        const result = calculateOwnerDistribution([
            property('1000', '200', '100'),
            property('2000', '300', '200')
        ]);

        expect(result.grossIncome).toBe('3000.00');
        expect(result.totalExpenses).toBe('500.00');
        expect(result.managementFee).toBe('300.00');
        expect(result.netAmount).toBe('2200.00');
    });

    it('counts properties correctly', () => {
        const result = calculateOwnerDistribution([
            property('100', '10', '10'),
            property('200', '20', '20')
        ]);

        expect(result.propertyCount).toBe(2);
    });

    it('handles empty property lists', () => {
        const result = calculateOwnerDistribution([]);

        expect(result.propertyCount).toBe(0);
        expect(result.netAmount).toBe('0.00');
    });

    it('handles zero income', () => {
        const result = calculateOwnerDistribution([
            property('0', '0', '0')
        ]);

        expect(result.netAmount).toBe('0.00');
    });

    it('handles operating losses', () => {
        const result = calculateOwnerDistribution([
            property('100', '200', '10')
        ]);

        expect(result.netIncome).toBe('-110.00');
        expect(result.netAmount).toBe('0.00');
        expect(result.deficit).toBe('110.00');
    });

    it('offsets losses across owner properties', () => {
        const result = calculateOwnerDistribution([
            property('1000', '100', '100'),
            property('100', '400', '10')
        ]);

        expect(result.netAmount).toBe('490.00');
    });

    it('handles break-even income', () => {
        const result = calculateOwnerDistribution([
            property('100', '90', '10')
        ]);

        expect(result.netIncome).toBe('0.00');
        expect(result.netAmount).toBe('0.00');
        expect(result.deficit).toBe('0.00');
    });

    it('maintains decimal precision', () => {
        const result = calculateOwnerDistribution([
            property('0.10', '0', '0'),
            property('0.20', '0', '0')
        ]);

        expect(result.grossIncome).toBe('0.30');
    });

    it('handles zero management fees', () => {
        const result = calculateOwnerDistribution([
            property('500', '100', '0')
        ]);

        expect(result.netAmount).toBe('400.00');
    });

    it('handles large financial amounts', () => {
        const result = calculateOwnerDistribution([
            property('1000000', '200000', '100000')
        ]);

        expect(result.netAmount).toBe('700000.00');
    });

    it('returns zero deficit for profitable properties', () => {
        const result = calculateOwnerDistribution([
            property('500', '100', '50')
        ]);

        expect(result.deficit).toBe('0.00');
    });
});

describe('Distribution status transitions', () => {

    it.each([
        ['PENDING', 'APPROVED', true],
        ['APPROVED', 'PAID', true],
        ['PENDING', 'PAID', false],
        ['PENDING', 'PENDING', false],
        ['APPROVED', 'PENDING', false],
        ['APPROVED', 'APPROVED', false],
        ['PAID', 'PENDING', false],
        ['PAID', 'APPROVED', false],
        ['PAID', 'PAID', false],
        ['UNKNOWN', 'APPROVED', false]
    ])(
        '%s to %s returns %s',
        (current, next, allowed) => {
            expect(
                canTransitionDistribution(current, next)
            ).toBe(allowed);
        }
    );
});

describe('Distribution request validation', () => {

    it('accepts a valid owner and period', () => {
        const result = generateDistributionSchema.safeParse({
            ownerId,
            period: '2020-01'
        });

        expect(result.success).toBe(true);
    });

    it('rejects invalid owner IDs', () => {
        const result = generateDistributionSchema.safeParse({
            ownerId: 'invalid',
            period: '2020-01'
        });

        expect(result.success).toBe(false);
    });

    it('rejects invalid months', () => {
        const result = generateDistributionSchema.safeParse({
            ownerId,
            period: '2020-13'
        });

        expect(result.success).toBe(false);
    });

    it('rejects future periods', () => {
        const result = generateDistributionSchema.safeParse({
            ownerId,
            period: '2099-01'
        });

        expect(result.success).toBe(false);
    });

    it('rejects missing owner IDs', () => {
        const result = generateDistributionSchema.safeParse({
            period: '2020-01'
        });

        expect(result.success).toBe(false);
    });

    it('rejects unexpected request fields', () => {
        const result = generateDistributionSchema.safeParse({
            ownerId,
            period: '2020-01',
            netAmount: 99999
        });

        expect(result.success).toBe(false);
    });

    it('accepts explicit payout confirmation', () => {
        expect(
            confirmPayoutSchema.safeParse({
                confirmed: true
            }).success
        ).toBe(true);
    });

    it('rejects false payout confirmation', () => {
        expect(
            confirmPayoutSchema.safeParse({
                confirmed: false
            }).success
        ).toBe(false);
    });

    it('rejects missing payout confirmation', () => {
        expect(
            confirmPayoutSchema.safeParse({}).success
        ).toBe(false);
    });

    it('rejects client-supplied payout amounts', () => {
        expect(
            confirmPayoutSchema.safeParse({
                confirmed: true,
                amount: 99999
            }).success
        ).toBe(false);
    });
});
