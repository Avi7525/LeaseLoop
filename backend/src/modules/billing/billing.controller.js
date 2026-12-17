import crypto from 'node:crypto';
import prisma from '../../config/database.js';
import { ApiError, success } from '../../utils/api.js';

import {
    money,
    getBillingPeriod,
    calculateProratedRent,
    calculateDueDate,
    calculateOutstanding,
    isLateFeeApplicable
} from './billing.utils.js';

const leaseScope = req => ({
    tenant: {
        organizationId: req.organizationId,
        ...(req.user.role === 'TENANT'
            ? { userId: req.user.id }
            : {})
    },
    unit: {
        building: {
            property: {
                organizationId: req.organizationId,
                ...(req.user.role === 'MANAGER'
                    ? { managerId: req.user.id }
                    : {})
            }
        }
    }
});

const transaction = fn => prisma.$transaction(fn, {
    isolationLevel: 'Serializable'
});

const invoiceDetails = invoice => ({
    ...invoice,
    outstandingBalance: calculateOutstanding(
        invoice.totalAmount,
        invoice.amountPaid
    ).toFixed(2)
});

const currentPeriod = () =>
    new Date().toISOString().slice(0, 7);

async function generateForLease(tx, lease, period) {
    if (period > currentPeriod()) {
        throw new ApiError(400, 'Future billing period is not allowed');
    }

    const existing = await tx.invoice.findUnique({
        where: {
            leaseId_billingPeriod: {
                leaseId: lease.id,
                billingPeriod: period
            }
        }
    });

    if (existing) {
        throw new ApiError(409, 'Invoice already exists');
    }

    const calculation = calculateProratedRent({
        monthlyRent: lease.monthlyRent,
        leaseStart: lease.startDate,
        leaseEnd: lease.endDate,
        period
    });

    if (calculation.occupiedDays === 0) {
        throw new ApiError(400, 'Lease has no billable days');
    }

    const amount = calculation.amount.toFixed(2);

    const description = calculation.prorated
        ? `Prorated rent: ${calculation.occupiedDays}/${calculation.totalDays} days`
        : `Monthly rent: ${period}`;

    return tx.invoice.create({
        data: {
            leaseId: lease.id,
            invoiceNumber: `INV-${crypto.randomUUID()}`,
            billingPeriod: period,
            subtotal: amount,
            lateFee: 0,
            totalAmount: amount,
            amountPaid: 0,
            dueDate: calculateDueDate(
                period,
                lease.rentDueDay,
                lease.startDate
            ),
            status: 'PENDING',
            items: {
                create: {
                    description,
                    quantity: 1,
                    unitPrice: amount,
                    amount
                }
            }
        },
        include: {
            items: true
        }
    });
}

export const generateInvoice = async (req, res) => {
    const invoice = await transaction(async tx => {
        const lease = await tx.lease.findFirst({
            where: {
                id: req.body.leaseId,
                ...leaseScope(req),
                status: {
                    in: ['ACTIVE', 'EXPIRING']
                }
            }
        });

        if (!lease) {
            throw new ApiError(404, 'Active lease not found');
        }

        return generateForLease(
            tx,
            lease,
            req.body.billingPeriod
        );
    });

    return success(
        res,
        invoiceDetails(invoice),
        'Rent invoice generated',
        201
    );
};

export const generateMonthlyInvoices = async (req, res) => {
    const period = req.body.billingPeriod;

    if (period > currentPeriod()) {
        throw new ApiError(400, 'Future billing period is not allowed');
    }

    const { start, end } = getBillingPeriod(period);

    const leases = await prisma.lease.findMany({
        where: {
            ...leaseScope(req),
            status: {
                in: ['ACTIVE', 'EXPIRING']
            },
            startDate: { lt: end },
            endDate: { gt: start }
        }
    });

    const results = {
        billingPeriod: period,
        eligibleLeases: leases.length,
        generated: 0,
        skipped: 0,
        failed: 0,
        invoices: [],
        errors: []
    };

    for (const candidate of leases) {
        try {
            const invoice = await transaction(async tx => {
                const lease = await tx.lease.findFirst({
                    where: {
                        id: candidate.id,
                        ...leaseScope(req),
                        status: {
                            in: ['ACTIVE', 'EXPIRING']
                        }
                    }
                });

                if (!lease) {
                    throw new ApiError(409, 'Lease no longer eligible');
                }

                return generateForLease(tx, lease, period);
            });

            results.generated++;
            results.invoices.push(invoiceDetails(invoice));

        } catch (error) {
            if (
                error.code === 'P2002' ||
                error.message === 'Invoice already exists' ||
                error.message === 'Lease has no billable days'
            ) {
                results.skipped++;
            } else {
                results.failed++;
                results.errors.push({
                    leaseId: candidate.id,
                    message: error.status
                        ? error.message
                        : 'Invoice generation failed'
                });
            }
        }
    }

    return success(res, results, 'Monthly billing run completed');
};

export const listInvoices = async (req, res) => {
    const where = {
        lease: leaseScope(req)
    };

    if (req.query.status) {
        const statuses = [
            'DRAFT',
            'PENDING',
            'PARTIALLY_PAID',
            'PAID',
            'OVERDUE',
            'CANCELLED'
        ];

        if (!statuses.includes(req.query.status)) {
            throw new ApiError(400, 'Invalid invoice status');
        }

        where.status = req.query.status;
    }

    if (req.query.billingPeriod) {
        where.billingPeriod = req.query.billingPeriod;
    }

    const invoices = await prisma.invoice.findMany({
        where,
        include: {
            items: true,
            lease: {
                include: {
                    tenant: true,
                    unit: true
                }
            }
        },
        orderBy: { createdAt: 'desc' },
        take: 100
    });

    return success(
        res,
        invoices.map(invoiceDetails)
    );
};

export const getInvoice = async (req, res) => {
    const invoice = await prisma.invoice.findFirst({
        where: {
            id: req.params.id,
            lease: leaseScope(req)
        },
        include: {
            items: true,
            payments: true,
            lease: {
                include: {
                    tenant: true,
                    unit: true
                }
            }
        }
    });

    if (!invoice) {
        throw new ApiError(404, 'Invoice not found');
    }

    return success(res, invoiceDetails(invoice));
};

export const applyLateFees = async (req, res) => {
    const invoices = await prisma.invoice.findMany({
        where: {
            lease: leaseScope(req),
            status: {
                in: [
                    'PENDING',
                    'PARTIALLY_PAID',
                    'OVERDUE'
                ]
            }
        },
        select: { id: true }
    });

    let feesApplied = 0;
    let overdueUpdated = 0;
    let skipped = 0;

    for (const candidate of invoices) {
        const result = await transaction(async tx => {
            const invoice = await tx.invoice.findFirst({
                where: {
                    id: candidate.id,
                    lease: leaseScope(req),
                    status: {
                        in: [
                            'PENDING',
                            'PARTIALLY_PAID',
                            'OVERDUE'
                        ]
                    }
                },
                include: { lease: true }
            });

            if (!invoice) return 'SKIPPED';

            const eligible = isLateFeeApplicable({
                dueDate: invoice.dueDate,
                gracePeriodDays: invoice.lease.gracePeriodDays,
                totalAmount: invoice.totalAmount,
                amountPaid: invoice.amountPaid
            });

            if (!eligible) return 'SKIPPED';

            const fee = money(invoice.lease.lateFeeAmount);

            if (
                money(invoice.lateFee).greaterThan(0) ||
                fee.isZero()
            ) {
                if (invoice.status !== 'OVERDUE') {
                    await tx.invoice.update({
                        where: { id: invoice.id },
                        data: { status: 'OVERDUE' }
                    });

                    return 'OVERDUE';
                }

                return 'SKIPPED';
            }

            await tx.invoice.update({
                where: { id: invoice.id },
                data: {
                    lateFee: fee.toFixed(2),
                    totalAmount: money(invoice.totalAmount)
                        .plus(fee).toFixed(2),
                    status: 'OVERDUE',
                    items: {
                        create: {
                            description: 'Late payment fee',
                            quantity: 1,
                            unitPrice: fee.toFixed(2),
                            amount: fee.toFixed(2)
                        }
                    }
                }
            });

            return 'APPLIED';
        });

        if (result === 'APPLIED') feesApplied++;
        else if (result === 'OVERDUE') overdueUpdated++;
        else skipped++;
    }

    return success(res, {
        checked: invoices.length,
        feesApplied,
        overdueUpdated,
        skipped
    }, 'Late fee processing completed');
};

export const billingSummary = async (req, res) => {
    const invoices = await prisma.invoice.findMany({
        where: {
            lease: leaseScope(req),
            status: {
                notIn: ['CANCELLED', 'DRAFT']
            }
        }
    });

    let totalBilled = money(0);
    let totalPaid = money(0);
    let outstanding = money(0);
    let overdue = money(0);

    for (const invoice of invoices) {
        totalBilled = totalBilled.plus(invoice.totalAmount);
        totalPaid = totalPaid.plus(invoice.amountPaid);

        const balance = calculateOutstanding(
            invoice.totalAmount,
            invoice.amountPaid
        );

        outstanding = outstanding.plus(balance);

        if (invoice.status === 'OVERDUE') {
            overdue = overdue.plus(balance);
        }
    }

    return success(res, {
        currency: 'USD',
        invoiceCount: invoices.length,
        totalBilled: totalBilled.toFixed(2),
        totalPaid: totalPaid.toFixed(2),
        outstanding: outstanding.toFixed(2),
        overdue: overdue.toFixed(2)
    });
};
