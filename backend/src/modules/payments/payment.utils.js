import Decimal from 'decimal.js';

export function toCents(amount) {
    const value = new Decimal(amount);

    if (
        !value.isFinite() ||
        value.lt(0.50) ||
        value.gt(999999.99) ||
        value.decimalPlaces() > 2
    ) {
        throw new Error('Invalid Stripe payment amount');
    }

    return value.times(100).toNumber();
}

export function outstandingBalance(total, paid) {
    return Decimal.max(
        new Decimal(total).minus(paid),
        0
    ).toDecimalPlaces(2);
}

export function calculateInvoiceStatus(total, paid, overdue = false) {
    const totalAmount = new Decimal(total);
    const paidAmount = new Decimal(paid);

    if (paidAmount.gte(totalAmount)) {
        return 'PAID';
    }

    if (overdue) {
        return 'OVERDUE';
    }

    if (paidAmount.gt(0)) {
        return 'PARTIALLY_PAID';
    }

    return 'PENDING';
}
