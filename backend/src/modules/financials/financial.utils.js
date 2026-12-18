import Decimal from 'decimal.js';

export function money(value = 0) {
    return new Decimal(String(value))
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function getPeriodRange(period) {
    if (
        typeof period !== 'string' ||
        !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(period)
    ) {
        throw new Error('Invalid period. Expected YYYY-MM');
    }

    const [year, month] = period.split('-').map(Number);

    return {
        period,
        start: new Date(Date.UTC(year, month - 1, 1)),
        end: new Date(Date.UTC(year, month, 1))
    };
}

export function getCurrentPeriod(date = new Date()) {
    return date.toISOString().slice(0, 7);
}

export function calculateManagementFee(
    grossIncome,
    feePercentage
) {
    const income = money(grossIncome);
    const rate = new Decimal(String(feePercentage));

    if (!income.isFinite() || income.isNegative()) {
        throw new Error('Invalid gross income');
    }

    if (
        !rate.isFinite() ||
        rate.lt(0) ||
        rate.gt(100)
    ) {
        throw new Error('Invalid management fee percentage');
    }

    return money(income.mul(rate).div(100));
}

export function calculateFinancialSummary({
    grossIncome = 0,
    totalExpenses = 0,
    managementFeePercentage = 10
} = {}) {
    const income = money(grossIncome);
    const expenses = money(totalExpenses);

    if (
        !income.isFinite() ||
        !expenses.isFinite() ||
        income.isNegative() ||
        expenses.isNegative()
    ) {
        throw new Error('Invalid financial amounts');
    }

    const managementFee = calculateManagementFee(
        income,
        managementFeePercentage
    );

    const operatingIncome = money(
        income.minus(expenses)
    );

    const netIncome = money(
        operatingIncome.minus(managementFee)
    );

    const distributableAmount = Decimal.max(
        netIncome,
        0
    );

    const deficit = Decimal.max(
        netIncome.negated(),
        0
    );

    return {
        grossIncome: income.toFixed(2),
        totalExpenses: expenses.toFixed(2),
        managementFeePercentage:
            new Decimal(String(managementFeePercentage))
                .toFixed(2),
        managementFee: managementFee.toFixed(2),
        operatingIncome: operatingIncome.toFixed(2),
        netIncome: netIncome.toFixed(2),
        distributableAmount: distributableAmount.toFixed(2),
        deficit: deficit.toFixed(2)
    };
}

export function calculateOccupancyRate(
    occupiedUnits,
    totalUnits
) {
    if (
        !Number.isInteger(occupiedUnits) ||
        !Number.isInteger(totalUnits) ||
        occupiedUnits < 0 ||
        totalUnits < 0 ||
        occupiedUnits > totalUnits
    ) {
        throw new Error('Invalid occupancy values');
    }

    if (totalUnits === 0) {
        return '0.00';
    }

    return new Decimal(occupiedUnits)
        .div(totalUnits)
        .mul(100)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
        .toFixed(2);
}

export function sumAmounts(amounts = []) {
    return money(
        amounts.reduce(
            (total, amount) =>
                total.plus(new Decimal(String(amount))),
            new Decimal(0)
        )
    );
}
