import { describe, it, expect } from 'vitest';

import {
    money,
    getPeriodRange,
    getCurrentPeriod,
    calculateManagementFee,
    calculateFinancialSummary,
    calculateOccupancyRate,
    sumAmounts
} from '../../src/modules/financials/financial.utils.js';

describe('Financial money calculations', () => {

    it('rounds money accurately', () => {
        expect(money('10.005').toFixed(2))
            .toBe('10.01');
    });

    it('handles decimal precision', () => {
        expect(sumAmounts(['0.10', '0.20']).toFixed(2))
            .toBe('0.30');
    });

    it('sums multiple payments', () => {
        expect(sumAmounts([100, 650, 250]).toFixed(2))
            .toBe('1000.00');
    });

    it('handles empty amounts', () => {
        expect(sumAmounts([]).toFixed(2))
            .toBe('0.00');
    });
});

describe('Monthly reporting periods', () => {

    it('returns correct monthly start', () => {
        expect(getPeriodRange('2026-12').start.toISOString())
            .toBe('2026-12-01T00:00:00.000Z');
    });

    it('handles year rollover', () => {
        expect(getPeriodRange('2026-12').end.toISOString())
            .toBe('2027-01-01T00:00:00.000Z');
    });

    it('handles leap year February', () => {
        const range = getPeriodRange('2028-02');

        expect(
            (range.end - range.start) / 86400000
        ).toBe(29);
    });

    it('rejects invalid month', () => {
        expect(() => getPeriodRange('2026-13'))
            .toThrow();
    });

    it('rejects invalid format', () => {
        expect(() => getPeriodRange('December'))
            .toThrow();
    });

    it('returns current UTC period', () => {
        expect(
            getCurrentPeriod(new Date('2026-12-17T12:00:00Z'))
        ).toBe('2026-12');
    });
});

describe('Management fee calculations', () => {

    it('calculates ten percent fee', () => {
        expect(
            calculateManagementFee(750, 10).toFixed(2)
        ).toBe('75.00');
    });

    it('supports decimal percentage', () => {
        expect(
            calculateManagementFee(1000, 7.5).toFixed(2)
        ).toBe('75.00');
    });

    it('supports zero fee', () => {
        expect(
            calculateManagementFee(750, 0).toFixed(2)
        ).toBe('0.00');
    });

    it('rounds fee to nearest cent', () => {
        expect(
            calculateManagementFee('99.99', 7.5).toFixed(2)
        ).toBe('7.50');
    });

    it('rejects negative fee', () => {
        expect(() => calculateManagementFee(750, -1))
            .toThrow();
    });

    it('rejects fee above one hundred percent', () => {
        expect(() => calculateManagementFee(750, 101))
            .toThrow();
    });

    it('rejects negative income', () => {
        expect(() => calculateManagementFee(-750, 10))
            .toThrow();
    });
});

describe('Owner financial statements', () => {

    it('calculates normal financial summary', () => {
        const result = calculateFinancialSummary({
            grossIncome: 750,
            totalExpenses: 150,
            managementFeePercentage: 10
        });

        expect(result.grossIncome).toBe('750.00');
        expect(result.totalExpenses).toBe('150.00');
        expect(result.managementFee).toBe('75.00');
        expect(result.operatingIncome).toBe('600.00');
        expect(result.netIncome).toBe('525.00');
        expect(result.distributableAmount).toBe('525.00');
        expect(result.deficit).toBe('0.00');
    });

    it('handles zero income and expenses', () => {
        const result = calculateFinancialSummary();

        expect(result.netIncome).toBe('0.00');
    });

    it('handles zero expenses', () => {
        const result = calculateFinancialSummary({
            grossIncome: 1000,
            totalExpenses: 0
        });

        expect(result.netIncome).toBe('900.00');
    });

    it('handles operating losses', () => {
        const result = calculateFinancialSummary({
            grossIncome: 100,
            totalExpenses: 200
        });

        expect(result.netIncome).toBe('-110.00');
        expect(result.distributableAmount).toBe('0.00');
        expect(result.deficit).toBe('110.00');
    });

    it('handles expenses without income', () => {
        const result = calculateFinancialSummary({
            grossIncome: 0,
            totalExpenses: 150
        });

        expect(result.deficit).toBe('150.00');
        expect(result.distributableAmount).toBe('0.00');
    });

    it('rejects negative expenses', () => {
        expect(() => calculateFinancialSummary({
            grossIncome: 750,
            totalExpenses: -150
        })).toThrow();
    });

    it('supports large financial values', () => {
        const result = calculateFinancialSummary({
            grossIncome: '10000000.00',
            totalExpenses: '2000000.00',
            managementFeePercentage: 10
        });

        expect(result.netIncome).toBe('7000000.00');
    });
});

describe('Property occupancy calculations', () => {

    it('calculates full occupancy', () => {
        expect(calculateOccupancyRate(20, 20))
            .toBe('100.00');
    });

    it('calculates partial occupancy', () => {
        expect(calculateOccupancyRate(15, 20))
            .toBe('75.00');
    });

    it('rounds occupancy accurately', () => {
        expect(calculateOccupancyRate(2, 3))
            .toBe('66.67');
    });

    it('handles vacant property', () => {
        expect(calculateOccupancyRate(0, 20))
            .toBe('0.00');
    });

    it('handles property without units', () => {
        expect(calculateOccupancyRate(0, 0))
            .toBe('0.00');
    });

    it('rejects impossible occupancy', () => {
        expect(() => calculateOccupancyRate(21, 20))
            .toThrow();
    });

    it('rejects negative occupancy', () => {
        expect(() => calculateOccupancyRate(-1, 20))
            .toThrow();
    });

    it('rejects fractional unit counts', () => {
        expect(() => calculateOccupancyRate(1.5, 20))
            .toThrow();
    });
});
