import { describe, it, expect } from 'vitest';

import {
    money,
    getBillingPeriod,
    calculateProratedRent,
    calculateDueDate,
    calculateOutstanding,
    isLateFeeApplicable
} from '../../src/modules/billing/billing.utils.js';

describe('LeaseLoop billing engine', () => {

    it('calculates full monthly rent', () => {
        const result = calculateProratedRent({
            monthlyRent: 1550,
            leaseStart: '2026-12-01',
            leaseEnd: '2027-12-01',
            period: '2026-12'
        });

        expect(result.amount.toFixed(2)).toBe('1550.00');
        expect(result.occupiedDays).toBe(31);
    });

    it('calculates partial monthly rent', () => {
        const result = calculateProratedRent({
            monthlyRent: 1550,
            leaseStart: '2026-12-17',
            leaseEnd: '2027-12-17',
            period: '2026-12'
        });

        expect(result.amount.toFixed(2)).toBe('750.00');
        expect(result.occupiedDays).toBe(15);
    });

    it('handles leap year February', () => {
        expect(
            getBillingPeriod('2028-02').days
        ).toBe(29);
    });

    it('handles normal February', () => {
        expect(
            getBillingPeriod('2027-02').days
        ).toBe(28);
    });

    it('handles 30 day months', () => {
        expect(
            getBillingPeriod('2027-04').days
        ).toBe(30);
    });

    it('rejects invalid billing periods', () => {
        expect(
            () => getBillingPeriod('2026-13')
        ).toThrow();
    });

    it('returns zero outside lease period', () => {
        const result = calculateProratedRent({
            monthlyRent: 1550,
            leaseStart: '2027-01-01',
            leaseEnd: '2027-12-01',
            period: '2026-12'
        });

        expect(result.amount.toFixed(2)).toBe('0.00');
    });

    it('calculates partial final month', () => {
        const result = calculateProratedRent({
            monthlyRent: 1550,
            leaseStart: '2026-01-01',
            leaseEnd: '2026-12-11',
            period: '2026-12'
        });

        expect(result.amount.toFixed(2)).toBe('500.00');
    });

    it('rounds currency correctly', () => {
        expect(money('10.125').toFixed(2)).toBe('10.13');
    });

    it('calculates outstanding balance', () => {
        expect(
            calculateOutstanding(1550, 500).toFixed(2)
        ).toBe('1050.00');
    });

    it('prevents negative outstanding balance', () => {
        expect(
            calculateOutstanding(100, 150).toFixed(2)
        ).toBe('0.00');
    });

    it('calculates normal rent due date', () => {
        expect(
            calculateDueDate('2026-12', 1).toISOString()
        ).toBe('2026-12-01T00:00:00.000Z');
    });

    it('adjusts due date for mid-month move-in', () => {
        expect(
            calculateDueDate(
                '2026-12',
                1,
                '2026-12-17'
            ).toISOString()
        ).toBe('2026-12-17T00:00:00.000Z');
    });

    it('clamps due date to month length', () => {
        expect(
            calculateDueDate('2027-02', 31).toISOString()
        ).toBe('2027-02-28T00:00:00.000Z');
    });

    it('does not apply fee during grace period', () => {
        expect(isLateFeeApplicable({
            dueDate: '2026-12-01',
            gracePeriodDays: 5,
            totalAmount: 1550,
            amountPaid: 0,
            now: new Date('2026-12-05')
        })).toBe(false);
    });

    it('applies fee after grace period', () => {
        expect(isLateFeeApplicable({
            dueDate: '2026-12-01',
            gracePeriodDays: 5,
            totalAmount: 1550,
            amountPaid: 0,
            now: new Date('2026-12-07')
        })).toBe(true);
    });

    it('does not apply fee to paid invoices', () => {
        expect(isLateFeeApplicable({
            dueDate: '2026-12-01',
            gracePeriodDays: 5,
            totalAmount: 1550,
            amountPaid: 1550,
            now: new Date('2026-12-10')
        })).toBe(false);
    });
});
