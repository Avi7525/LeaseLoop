import readline from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import Decimal from 'decimal.js';

const BASE = 'http://127.0.0.1:5001/api';

const rl = readline.createInterface({
    input: stdin,
    output: stdout
});

async function request(path, method = 'GET', token, body) {
    const response = await fetch(`${BASE}${path}`, {
        method,
        headers: {
            'Content-Type': 'application/json',
            ...(token
                ? { Authorization: `Bearer ${token}` }
                : {})
        },
        ...(body ? { body: JSON.stringify(body) } : {})
    });

    return {
        status: response.status,
        data: await response.json()
    };
}

try {
    const password = process.env.DEMO_PASSWORD ||
        await rl.question('Enter demo tenant password: ');

    const login = await request(
        '/auth/login',
        'POST',
        null,
        {
            email: 'tenant@leaseloop.example',
            password
        }
    );

    if (login.status !== 200) {
        throw new Error('Tenant login failed');
    }

    const token = login.data.data.accessToken;

    console.log('PASS: Tenant authentication');

    const response = await request(
        '/billing/invoices',
        'GET',
        token
    );

    if (response.status !== 200) {
        throw new Error('Unable to retrieve invoices');
    }

    const invoices = response.data.data;

    if (!Array.isArray(invoices)) {
        throw new Error('Unexpected invoice response format');
    }

    const invoice = invoices.find(item =>
        ['PENDING', 'PARTIALLY_PAID', 'OVERDUE']
            .includes(item.status) &&
        new Decimal(item.totalAmount)
            .minus(item.amountPaid)
            .gte(1)
    );

    if (!invoice) {
        throw new Error('No suitable payable invoice found');
    }

    const balance = new Decimal(invoice.totalAmount)
        .minus(invoice.amountPaid);

    const partialAmount = Decimal.min(
        balance.div(2).toDecimalPlaces(2),
        100
    ).toNumber();

    console.table({
        invoiceNumber: invoice.invoiceNumber,
        billingPeriod: invoice.billingPeriod,
        totalAmount: invoice.totalAmount,
        amountPaid: invoice.amountPaid,
        outstanding: balance.toFixed(2),
        testPayment: partialAmount,
        currency: 'USD'
    });

    const forbidden = await request(
        '/payments/checkout',
        'POST',
        null,
        {
            invoiceId: invoice.id,
            amount: partialAmount
        }
    );

    console.log(
        forbidden.status === 401 ? 'PASS' : 'FAIL',
        ': Unauthenticated checkout rejected'
    );

    const excessive = await request(
        '/payments/checkout',
        'POST',
        token,
        {
            invoiceId: invoice.id,
            amount: balance.plus(1).toNumber()
        }
    );

    console.log(
        excessive.status === 400 ? 'PASS' : 'FAIL',
        ': Overpayment rejected'
    );

    const checkout = await request(
        '/payments/checkout',
        'POST',
        token,
        {
            invoiceId: invoice.id,
            amount: partialAmount
        }
    );

    if (checkout.status !== 201) {
        console.log(checkout.data);
        throw new Error('Checkout creation failed');
    }

    const payment = checkout.data.data;

    console.log('PASS: Stripe Checkout created');

    console.log('\nPayment ID:', payment.paymentId);
    console.log('\nCheckout URL:');
    console.log(payment.checkoutUrl);

    const duplicate = await request(
        '/payments/checkout',
        'POST',
        token,
        {
            invoiceId: invoice.id,
            amount: partialAmount
        }
    );

    console.log(
        duplicate.status === 201 &&
        duplicate.data.data.sessionId === payment.sessionId
            ? 'PASS: Duplicate checkout reused'
            : 'FAIL: Duplicate checkout protection'
    );

    await rl.question(
        '\nComplete the Stripe test payment, then press Enter here...'
    );

    let verified = false;

    for (let attempt = 0; attempt < 15; attempt++) {
        const result = await request(
            `/payments/${payment.paymentId}`,
            'GET',
            token
        );

        if (
            result.status === 200 &&
            result.data.data.status === 'SUCCEEDED'
        ) {
            const record = result.data.data;

            console.log('\nPASS: Webhook payment reconciliation');

            console.table({
                paymentStatus: record.status,
                paymentAmount: record.amount,
                invoiceTotal: record.invoice.totalAmount,
                invoicePaid: record.invoice.amountPaid,
                invoiceStatus: record.invoice.status,
                outstanding: new Decimal(
                    record.invoice.totalAmount
                ).minus(
                    record.invoice.amountPaid
                ).toFixed(2)
            });

            const expectedPaid = new Decimal(invoice.amountPaid)
                .plus(partialAmount);

            const correctBalance = expectedPaid.eq(
                record.invoice.amountPaid
            );

            console.log(
                correctBalance
                    ? 'PASS: Invoice balance updated correctly'
                    : 'FAIL: Invoice balance mismatch'
            );

            verified = correctBalance;
            break;
        }

        await new Promise(resolve => setTimeout(resolve, 2000));
    }

    if (!verified) {
        throw new Error(
            'Payment reconciliation not verified. Check webhook listener.'
        );
    }

    console.log('\nSANDBOX PAYMENT RECONCILIATION VERIFIED');

} catch (error) {
    console.error('TEST FAILED:', error.message);
    process.exitCode = 1;
} finally {
    rl.close();
}
