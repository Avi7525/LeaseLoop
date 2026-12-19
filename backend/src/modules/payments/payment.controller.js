import Decimal from 'decimal.js';
import prisma from '../../config/database.js';
import { getStripe } from '../../config/stripe.js';
import { ApiError, success } from '../../utils/api.js';
import {
    toCents,
    outstandingBalance
} from './payment.utils.js';

function invoiceScope(req) {
    return {
        lease: {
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
        }
    };
}

export async function createCheckout(req, res) {
    const stripe = getStripe();
    const { invoiceId, amount } = req.body;

    const payment = await prisma.$transaction(async (tx) => {
        const invoice = await tx.invoice.findFirst({
            where: {
                id: invoiceId,
                ...invoiceScope(req)
            }
        });

        if (!invoice) {
            throw new ApiError(404, 'Invoice not found');
        }

        if (!['PENDING', 'PARTIALLY_PAID', 'OVERDUE']
            .includes(invoice.status)) {
            throw new ApiError(409, 'Invoice is not payable');
        }

        const balance = outstandingBalance(
            invoice.totalAmount,
            invoice.amountPaid
        );

        const paymentAmount = new Decimal(amount ?? balance);

        if (paymentAmount.gt(balance)) {
            throw new ApiError(400, 'Amount exceeds outstanding balance');
        }

        if (
            paymentAmount.lt(0.50) ||
            paymentAmount.gt(999999.99) ||
            paymentAmount.decimalPlaces() > 2
        ) {
            throw new ApiError(400, 'Invalid payment amount');
        }

        const existing = await tx.payment.findFirst({
            where: {
                invoiceId,
                status: 'PENDING'
            }
        });

        if (existing) {
            if (!new Decimal(existing.amount).eq(paymentAmount)) {
                throw new ApiError(409, 'Another payment is pending');
            }

            return existing;
        }

        return tx.payment.create({
            data: {
                invoiceId,
                amount: paymentAmount.toFixed(2),
                currency: 'USD',
                method: 'STRIPE',
                status: 'PENDING'
            }
        });
    }, {
        isolationLevel: 'Serializable'
    });

    const clientUrl =
        process.env.CLIENT_URL || 'http://localhost:5174';

    let session;

    if (payment.stripeSessionId) {
        session = await stripe.checkout.sessions.retrieve(
            payment.stripeSessionId
        );
    } else {
        session = await stripe.checkout.sessions.create({
            mode: 'payment',
            allowed_payment_method_types: ['card'],

            line_items: [{
                price_data: {
                    currency: 'usd',
                    product_data: {
                        name: 'LeaseLoop Rent Payment'
                    },
                    unit_amount: toCents(payment.amount)
                },
                quantity: 1
            }],

            client_reference_id: payment.id,

            metadata: {
                application: 'leaseloop',
                environment: process.env.STRIPE_PAYMENT_ENVIRONMENT || 'development',
                paymentId: payment.id,
                invoiceId: payment.invoiceId,
                organizationId: req.organizationId
            },

            success_url:
                `${clientUrl}/tenant/payments?result=success&session_id={CHECKOUT_SESSION_ID}`,

            cancel_url:
                `${clientUrl}/tenant/payments?result=cancelled`

        }, {
            idempotencyKey: `leaseloop-checkout-v2-${payment.id}`
        });

        await prisma.payment.update({
            where: { id: payment.id },
            data: { stripeSessionId: session.id }
        });
    }

    if (session.status !== 'open' || !session.url) {
        throw new ApiError(
            409,
            'Checkout is closed or awaiting reconciliation'
        );
    }

    return success(res, {
        paymentId: payment.id,
        sessionId: session.id,
        checkoutUrl: session.url,
        amount: payment.amount,
        currency: payment.currency
    }, 'Checkout session created', 201);
}

export async function listPayments(req, res) {
    const payments = await prisma.payment.findMany({
        where: {
            invoice: invoiceScope(req)
        },
        include: {
            invoice: {
                select: {
                    invoiceNumber: true,
                    billingPeriod: true,
                    totalAmount: true,
                    amountPaid: true,
                    status: true
                }
            }
        },
        orderBy: {
            createdAt: 'desc'
        },
        take: 100
    });

    return success(res, payments, 'Payments retrieved');
}

export async function getPayment(req, res) {
    const payment = await prisma.payment.findFirst({
        where: {
            id: req.params.id,
            invoice: invoiceScope(req)
        },
        include: {
            invoice: true
        }
    });

    if (!payment) {
        throw new ApiError(404, 'Payment not found');
    }

    return success(res, payment, 'Payment retrieved');
}
