import crypto from 'node:crypto';
import prisma from '../config/database.js';

import {
    money,
    getBillingPeriod,
    calculateProratedRent,
    calculateDueDate,
    isLateFeeApplicable
} from '../modules/billing/billing.utils.js';

export async function runBillingJob(now = new Date()) {
    const period = now.toISOString().slice(0, 7);
    const { start, end } = getBillingPeriod(period);

    const results = {
        billingPeriod: period,
        generated: 0,
        skipped: 0,
        lateFeesApplied: 0,
        failed: 0
    };

    const leases = await prisma.lease.findMany({
        where: {
            status: {
                in: ['ACTIVE', 'EXPIRING']
            },
            startDate: { lt: end },
            endDate: { gt: start },
            tenant: {
                organization: {
                    isActive: true
                }
            }
        },
        select: { id: true }
    });

    for (const candidate of leases) {
        try {
            const created = await prisma.$transaction(async tx => {
                const lease = await tx.lease.findFirst({
                    where: {
                        id: candidate.id,
                        status: {
                            in: ['ACTIVE', 'EXPIRING']
                        },
                        tenant: {
                            organization: {
                                isActive: true
                            }
                        }
                    }
                });

                if (!lease) return false;

                const existing = await tx.invoice.findUnique({
                    where: {
                        leaseId_billingPeriod: {
                            leaseId: lease.id,
                            billingPeriod: period
                        }
                    }
                });

                if (existing) return false;

                const calculation = calculateProratedRent({
                    monthlyRent: lease.monthlyRent,
                    leaseStart: lease.startDate,
                    leaseEnd: lease.endDate,
                    period
                });

                if (calculation.occupiedDays === 0) {
                    return false;
                }

                const amount = calculation.amount.toFixed(2);

                await tx.invoice.create({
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
                                description: calculation.prorated
                                    ? `Prorated rent: ${calculation.occupiedDays}/${calculation.totalDays} days`
                                    : `Monthly rent: ${period}`,
                                quantity: 1,
                                unitPrice: amount,
                                amount
                            }
                        }
                    }
                });

                return true;
            }, {
                isolationLevel: 'Serializable'
            });

            if (created) results.generated++;
            else results.skipped++;

        } catch (error) {
            if (error.code === 'P2002') {
                results.skipped++;
            } else {
                results.failed++;
                console.error(
                    'Billing generation failed:',
                    candidate.id,
                    (typeof error.code === 'string' && /^(P[0-9]{4}|E[A-Z0-9_]{2,24})$/.test(error.code) ? error.code : 'OPERATION_FAILED')
                );
            }
        }
    }

    const invoices = await prisma.invoice.findMany({
        where: {
            status: {
                in: [
                    'PENDING',
                    'PARTIALLY_PAID',
                    'OVERDUE'
                ]
            },
            lease: {
                tenant: {
                    organization: {
                        isActive: true
                    }
                }
            }
        },
        select: { id: true }
    });

    for (const candidate of invoices) {
        try {
            const applied = await prisma.$transaction(async tx => {
                const invoice = await tx.invoice.findFirst({
                    where: {
                        id: candidate.id,
                        status: {
                            in: [
                                'PENDING',
                                'PARTIALLY_PAID',
                                'OVERDUE'
                            ]
                        },
                        lease: {
                            tenant: {
                                organization: {
                                    isActive: true
                                }
                            }
                        }
                    },
                    include: { lease: true }
                });

                if (!invoice) return false;

                const eligible = isLateFeeApplicable({
                    dueDate: invoice.dueDate,
                    gracePeriodDays: invoice.lease.gracePeriodDays,
                    totalAmount: invoice.totalAmount,
                    amountPaid: invoice.amountPaid,
                    now
                });

                if (!eligible) return false;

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
                    }

                    return false;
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

                return true;
            }, {
                isolationLevel: 'Serializable'
            });

            if (applied) results.lateFeesApplied++;

        } catch (error) {
            results.failed++;
            console.error(
                'Late fee processing failed:',
                candidate.id,
                (typeof error.code === 'string' && /^(P[0-9]{4}|E[A-Z0-9_]{2,24})$/.test(error.code) ? error.code : 'OPERATION_FAILED')
            );
        }
    }

    return results;
}
