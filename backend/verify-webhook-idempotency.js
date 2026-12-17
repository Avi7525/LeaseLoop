import 'dotenv/config';
import prisma from './src/config/database.js';
import { getStripe } from './src/config/stripe.js';

try {
    const payment = await prisma.payment.findFirst({
        where: {
            status: 'SUCCEEDED',
            amount: 650,
            invoice: {
                invoiceNumber: 'INV-83e7001f-1c6d-47f3-861b-ff4da1e66c8f'
            }
        },
        include: {
            invoice: true
        }
    });

    if (!payment || !payment.stripeSessionId) {
        throw new Error('Successful payment not found');
    }

    const stripe = getStripe();

    const events = await stripe.events.list({
        type: 'checkout.session.completed',
        limit: 100
    });

    const event = events.data.find(
        item => item.data.object.id === payment.stripeSessionId
    );

    if (!event) {
        throw new Error('Original Stripe event not found');
    }

    if (event.livemode !== false) {
        throw new Error('Only sandbox events are permitted');
    }

    const payload = JSON.stringify(event);

    const secret = process.env.STRIPE_WEBHOOK_SECRET;

    if (!secret) {
        throw new Error('Webhook secret not configured');
    }

    const before = await prisma.invoice.findUnique({
        where: { id: payment.invoiceId }
    });

    const auditBefore = await prisma.auditLog.count({
        where: {
            action: 'PAYMENT_SUCCEEDED',
            entityId: payment.id
        }
    });

    for (let attempt = 1; attempt <= 3; attempt++) {
        const signature = stripe.webhooks.generateTestHeaderString({
            payload,
            secret
        });

        const response = await fetch(
            'http://127.0.0.1:5001/api/payments/webhook',
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Stripe-Signature': signature
                },
                body: payload
            }
        );

        if (!response.ok) {
            throw new Error(
                `Replay ${attempt} failed: HTTP ${response.status}`
            );
        }

        console.log(`PASS: Duplicate webhook ${attempt} accepted`);
    }

    const after = await prisma.invoice.findUnique({
        where: { id: payment.invoiceId }
    });

    const auditAfter = await prisma.auditLog.count({
        where: {
            action: 'PAYMENT_SUCCEEDED',
            entityId: payment.id
        }
    });

    const unchanged = before.amountPaid.equals(after.amountPaid);
    const auditUnchanged = auditBefore === auditAfter;

    console.table({
        originalPaidAmount: before.amountPaid.toString(),
        finalPaidAmount: after.amountPaid.toString(),
        invoiceStatus: after.status,
        duplicateChargePrevented: unchanged,
        duplicateAuditPrevented: auditUnchanged,
        webhookReplays: 3
    });

    if (!unchanged || !auditUnchanged || after.status !== 'PAID') {
        throw new Error('Duplicate webhook protection failed');
    }

    console.log('PASS: Invoice amount unchanged');
    console.log('PASS: Duplicate audit records prevented');
    console.log('WEBHOOK IDEMPOTENCY VERIFIED');

} catch (error) {
    console.error('TEST FAILED:', error.message);
    process.exitCode = 1;
} finally {
    await prisma.$disconnect();
}
