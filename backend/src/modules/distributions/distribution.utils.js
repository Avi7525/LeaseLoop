import Decimal from 'decimal.js';

import {
    money,
    sumAmounts
} from '../financials/financial.utils.js';

export function calculateOwnerDistribution(reports = []) {
    const grossIncome = sumAmounts(
        reports.map(report => report.grossIncome)
    );

    const totalExpenses = sumAmounts(
        reports.map(report => report.totalExpenses)
    );

    const managementFee = sumAmounts(
        reports.map(report => report.managementFee)
    );

    const netIncome = money(
        grossIncome
            .minus(totalExpenses)
            .minus(managementFee)
    );

    const netAmount = money(
        Decimal.max(netIncome, 0)
    );

    const deficit = money(
        Decimal.max(netIncome.negated(), 0)
    );

    return {
        propertyCount: reports.length,
        grossIncome: grossIncome.toFixed(2),
        totalExpenses: totalExpenses.toFixed(2),
        managementFee: managementFee.toFixed(2),
        netIncome: netIncome.toFixed(2),
        netAmount: netAmount.toFixed(2),
        deficit: deficit.toFixed(2)
    };
}

export function canTransitionDistribution(current, next) {
    const transitions = {
        PENDING: ['APPROVED'],
        APPROVED: ['PAID'],
        PAID: []
    };

    return transitions[current]?.includes(next) ?? false;
}
