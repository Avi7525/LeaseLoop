import Decimal from 'decimal.js';

export const money = value =>
    new Decimal(value).toDecimalPlaces(
        2,
        Decimal.ROUND_HALF_UP
    );

export const getBillingPeriod = (period) => {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) {
        throw new Error('Invalid billing period');
    }

    const [year, month] = period.split('-').map(Number);

    const start = new Date(Date.UTC(year, month - 1, 1));
    const end = new Date(Date.UTC(year, month, 1));

    const days = Math.round(
        (end.getTime() - start.getTime()) / 86400000
    );

    return { start, end, days };
};

const calendarDay = value => {
    const date = new Date(value);

    return Date.UTC(
        date.getUTCFullYear(),
        date.getUTCMonth(),
        date.getUTCDate()
    );
};

export const calculateProratedRent = ({
    monthlyRent,
    leaseStart,
    leaseEnd,
    period
}) => {
    const { start, end, days } = getBillingPeriod(period);

    const effectiveStart = Math.max(
        calendarDay(leaseStart),
        start.getTime()
    );

    const effectiveEnd = Math.min(
        calendarDay(leaseEnd),
        end.getTime()
    );

    const occupiedDays = Math.max(
        0,
        Math.round(
            (effectiveEnd - effectiveStart) / 86400000
        )
    );

    const amount = money(
        new Decimal(monthlyRent)
            .mul(occupiedDays)
            .div(days)
    );

    return {
        monthlyRent: money(monthlyRent),
        occupiedDays,
        totalDays: days,
        prorated: occupiedDays < days,
        amount
    };
};

export const calculateDueDate = (
    period,
    rentDueDay = 1,
    leaseStart
) => {
    const { start, end, days } = getBillingPeriod(period);

    const day = Math.min(
        days,
        Math.max(1, rentDueDay)
    );

    const dueDate = new Date(Date.UTC(
        start.getUTCFullYear(),
        start.getUTCMonth(),
        day
    ));

    if (leaseStart) {
        const firstDay = calendarDay(leaseStart);

        if (
            firstDay > dueDate.getTime() &&
            firstDay < end.getTime()
        ) {
            return new Date(firstDay);
        }
    }

    return dueDate;
};

export const calculateOutstanding = (
    totalAmount,
    amountPaid
) => money(
    Decimal.max(
        0,
        new Decimal(totalAmount).minus(amountPaid)
    )
);

export const isLateFeeApplicable = ({
    dueDate,
    gracePeriodDays,
    totalAmount,
    amountPaid,
    now = new Date()
}) => {
    const deadline = calendarDay(dueDate) +
        (gracePeriodDays + 1) * 86400000;

    return calendarDay(now) >= deadline &&
        calculateOutstanding(
            totalAmount,
            amountPaid
        ).greaterThan(0);
};
