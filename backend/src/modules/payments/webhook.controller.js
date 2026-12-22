import Decimal from 'decimal.js';
import prisma from '../../config/database.js';
import { getStripe } from '../../config/stripe.js';
import { toCents } from './payment.utils.js';
import { isLateFeeApplicable } from '../billing/billing.utils.js';

async function processSession(session, eventType) {
    const metadata = session.metadata || {}; const environment = process.env.STRIPE_PAYMENT_ENVIRONMENT || "development"; if ((metadata.application && metadata.application !== "leaseloop") || (metadata.environment && metadata.environment !== environment)) { console.log("[Stripe] Ignoring unrelated checkout:", session.id); return; } const paymentId = metadata.paymentId;

    if (!paymentId) {
        return;
    }

    await prisma.$transaction(async (tx) => {
        const payment = await tx.payment.findUnique({
            where: { id: paymentId },
            include: {
                invoice: {
                    include: {
                        lease: {
                            include: { tenant: true }
                        }
                    }
                }
            }
        });

        if (!payment) {
            throw new Error('Payment record missing');
        }

        if (
            session.livemode !== false ||
            session.mode !== 'payment' ||
            session.client_reference_id !== payment.id ||
            session.metadata.invoiceId !== payment.invoiceId ||
            session.metadata.organizationId !==
                payment.invoice.lease.tenant.organizationId ||
            session.currency !== payment.currency.toLowerCase() ||
            session.amount_total !== toCents(payment.amount) ||
            (
                payment.stripeSessionId &&
                payment.stripeSessionId !== session.id
            )
        ) {
            throw new Error('Stripe payment details mismatch');
        }

        if (payment.status === 'SUCCEEDED') {
            return;
        }

        if (
            eventType === 'checkout.session.expired' ||
            eventType === 'checkout.session.async_payment_failed'
        ) {
            await tx.payment.updateMany({
                where: {
                    id: payment.id,
                    status: 'PENDING'
                },
                data: {
                    status: 'FAILED',
                    stripeSessionId: session.id
                }
            });

            return;
        }

        if (session.payment_status !== 'paid') {
            return;
        }

        if (payment.status !== 'PENDING') {
            throw new Error('Payment requires reconciliation');
        }

        const invoice = payment.invoice;

        if (!['PENDING', 'PARTIALLY_PAID', 'OVERDUE']
            .includes(invoice.status)) {
            throw new Error('Invoice requires reconciliation');
        }

        const newPaid = new Decimal(invoice.amountPaid)
            .plus(payment.amount);

        if (newPaid.gt(invoice.totalAmount)) {
            throw new Error('Overpayment requires reconciliation');
        }

        const overdue = isLateFeeApplicable({
            dueDate: invoice.dueDate,
            gracePeriodDays: invoice.lease.gracePeriodDays,
            totalAmount: invoice.totalAmount,
            amountPaid: newPaid
        });

        const invoiceStatus = newPaid.gte(invoice.totalAmount)
            ? 'PAID'
            : overdue
                ? 'OVERDUE'
                : 'PARTIALLY_PAID';

        const updated = await tx.payment.updateMany({
            where: {
                id: payment.id,
                status: 'PENDING'
            },
            data: {
                status: 'SUCCEEDED',
                stripeSessionId: session.id,
                stripePaymentIntentId:
                    typeof session.payment_intent === 'string'
                        ? session.payment_intent
                        : session.payment_intent?.id,
                paidAt: new Date()
            }
        });

        if (updated.count !== 1) {
            throw new Error('Concurrent payment update');
        }

        await tx.invoice.update({
            where: { id: invoice.id },
            data: {
                amountPaid: newPaid.toFixed(2),
                status: invoiceStatus
            }
        });

        await tx.auditLog.create({
            data: {
                organizationId:
                    invoice.lease.tenant.organizationId,
                action: 'PAYMENT_SUCCEEDED',
                entity: 'Payment',
                entityId: payment.id,
                metadata: {
                    invoiceId: invoice.id,
                    amount: payment.amount.toString(),
                    stripeSessionId: session.id
                }
            }
        });
    }, {
        isolationLevel: 'Serializable'
    });
}

export async function stripeWebhook(req, res) {
    const signature = req.headers['stripe-signature'];
    const secret = process.env.STRIPE_WEBHOOK_SECRET;

    if (!secret || !signature) {
        return res.status(400).json({
            received: false,
            message: 'Missing webhook configuration or signature'
        });
    }

    let event;

    try {
        event = getStripe().webhooks.constructEvent(
            req.body,
            signature,
            secret
        );
    } catch {
        return res.status(400).json({
            received: false,
            message: 'Invalid webhook signature'
        });
    }

    if (event.livemode !== false) {
        return res.status(400).json({
            received: false,
            message: 'Live events are not supported'
        });
    }

    try {
        const supportedEvents = [
            'checkout.session.completed',
            'checkout.session.expired',
            'checkout.session.async_payment_succeeded',
            'checkout.session.async_payment_failed'
        ];

        if (supportedEvents.includes(event.type)) {
            await processSession(
                event.data.object,
                event.type
            );
        }

        return res.status(200).json({
            received: true
        });
    } catch (error) {
        console.error(
            '[Stripe] Webhook processing failed:',
            event.id,
            (typeof error.code === 'string' && /^(P[0-9]{4}|E[A-Z0-9_]{2,24})$/.test(error.code) ? error.code : 'OPERATION_FAILED')
        );

        return res.status(500).json({
            received: false,
            message: 'Webhook processing failed'
        });
    }
}
