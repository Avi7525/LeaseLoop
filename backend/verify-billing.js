import readline from 'node:readline/promises';

import {
    calculateProratedRent,
    isLateFeeApplicable
} from './src/modules/billing/billing.utils.js';

const BASE = 'http://127.0.0.1:5001/api';
const results = [];

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

const password = process.env.DEMO_PASSWORD ||
    await rl.question('Enter local demo password: ');

rl.close();

async function request(path, method = 'GET', body, token) {
    const response = await fetch(`${BASE}${path}`, {
        method,
        headers: {
            'Content-Type': 'application/json',
            ...(token ? {
                Authorization: `Bearer ${token}`
            } : {})
        },
        ...(body ? {
            body: JSON.stringify(body)
        } : {})
    });

    return {
        status: response.status,
        data: await response.json()
    };
}

async function login(role) {
    const r = await request('/auth/login', 'POST', {
        email: `${role}@leaseloop.example`,
        password
    });

    if (r.status !== 200) {
        throw new Error(`${role} login failed: ${r.status}`);
    }

    return r.data.data.accessToken;
}

async function test(name, fn) {
    try {
        results.push({
            test: name,
            result: await fn() ? 'PASS' : 'FAIL'
        });
    } catch (error) {
        results.push({
            test: name,
            result: 'FAIL',
            error: error.message
        });
    }
}

let admin;
let manager;
let tenant;
let owner;
let lease;
let invoiceId;
let expectedAmount;
let expectedLateFee;

const period = new Date().toISOString().slice(0, 7);

await test('Backend health', async () => {
    return (await request('/health')).status === 200;
});

await test('Admin authentication', async () => {
    admin = await login('admin');
    return !!admin;
});

await test('Manager authentication', async () => {
    manager = await login('manager');
    return !!manager;
});

await test('Tenant authentication', async () => {
    tenant = await login('tenant');
    return !!tenant;
});

await test('Owner authentication', async () => {
    owner = await login('owner');
    return !!owner;
});

await test('Find active lease', async () => {
    if (!tenant) return false;

    const r = await request('/leases', 'GET', null, tenant);

    if (r.status !== 200) return false;

    lease = r.data.data.find(l => l.status === 'ACTIVE');

    return !!lease;
});

await test('Calculate expected prorated rent', async () => {
    if (!lease) return false;

    expectedAmount = calculateProratedRent({
        monthlyRent: lease.monthlyRent,
        leaseStart: lease.startDate,
        leaseEnd: lease.endDate,
        period
    }).amount.toFixed(2);

    console.log('Expected invoice:', expectedAmount);

    return Number(expectedAmount) > 0;
});

const invoiceBody = () => ({
    leaseId: lease.id,
    billingPeriod: period
});

await test('Tenant cannot generate invoice', async () => {
    if (!lease || !tenant) return false;

    const r = await request(
        '/billing/generate',
        'POST',
        invoiceBody(),
        tenant
    );

    return r.status === 403;
});

await test('Invalid billing period rejected', async () => {
    if (!lease || !admin) return false;

    const r = await request(
        '/billing/generate',
        'POST',
        {
            ...invoiceBody(),
            billingPeriod: '2026-13'
        },
        admin
    );

    return r.status === 400;
});

await test('Generate monthly rent invoice', async () => {
    if (!lease || !admin) return false;

    const r = await request(
        '/billing/generate',
        'POST',
        invoiceBody(),
        admin
    );

    if (r.status !== 201) {
        throw new Error(JSON.stringify(r.data));
    }

    invoiceId = r.data.data.id;

    return !!invoiceId;
});

await test('Invoice proration is correct', async () => {
    if (!invoiceId) return false;

    const r = await request(
        `/billing/invoices/${invoiceId}`,
        'GET', null, admin
    );

    return r.status === 200 &&
        Number(r.data.data.subtotal) === Number(expectedAmount);
});

await test('Duplicate invoice rejected', async () => {
    if (!invoiceId) return false;

    const r = await request(
        '/billing/generate',
        'POST',
        invoiceBody(),
        admin
    );

    return r.status === 409;
});

await test('Tenant views own invoice', async () => {
    if (!invoiceId) return false;

    const r = await request(
        `/billing/invoices/${invoiceId}`,
        'GET', null, tenant
    );

    return r.status === 200 &&
        r.data.data.id === invoiceId;
});

await test('Manager views assigned invoice', async () => {
    if (!invoiceId) return false;

    const r = await request(
        `/billing/invoices/${invoiceId}`,
        'GET', null, manager
    );

    return r.status === 200;
});

await test('Owner cannot access tenant billing API', async () => {
    if (!owner) return false;

    const r = await request(
        '/billing/invoices',
        'GET', null, owner
    );

    return r.status === 403;
});

await test('Filter invoices by billing period', async () => {
    if (!invoiceId) return false;

    const r = await request(
        `/billing/invoices?billingPeriod=${period}`,
        'GET', null, tenant
    );

    return r.status === 200 &&
        r.data.data.some(i => i.id === invoiceId) &&
        r.data.data.every(i => i.billingPeriod === period);
});

await test('Invoice outstanding balance correct', async () => {
    if (!invoiceId) return false;

    const r = await request(
        `/billing/invoices/${invoiceId}`,
        'GET', null, tenant
    );

    return r.status === 200 &&
        Number(r.data.data.outstandingBalance) ===
        Number(expectedAmount);
});

await test('Tenant cannot apply late fees', async () => {
    if (!tenant) return false;

    const r = await request(
        '/billing/apply-late-fees',
        'POST', {}, tenant
    );

    return r.status === 403;
});

await test('Determine late fee eligibility', async () => {
    if (!invoiceId) return false;

    const r = await request(
        `/billing/invoices/${invoiceId}`,
        'GET', null, admin
    );

    if (r.status !== 200) return false;

    const invoice = r.data.data;

    expectedLateFee = isLateFeeApplicable({
        dueDate: invoice.dueDate,
        gracePeriodDays: lease.gracePeriodDays,
        totalAmount: invoice.totalAmount,
        amountPaid: invoice.amountPaid
    }) ? Number(lease.lateFeeAmount) : 0;

    return true;
});

await test('Admin processes late fees', async () => {
    if (!admin) return false;

    const r = await request(
        '/billing/apply-late-fees',
        'POST', {}, admin
    );

    return r.status === 200;
});

await test('Late fee amount is correct', async () => {
    if (!invoiceId || expectedLateFee === undefined) {
        return false;
    }

    const r = await request(
        `/billing/invoices/${invoiceId}`,
        'GET', null, admin
    );

    return r.status === 200 &&
        Number(r.data.data.lateFee) === expectedLateFee;
});

await test('Repeated late fee processing is idempotent', async () => {
    if (!invoiceId) return false;

    const run = await request(
        '/billing/apply-late-fees',
        'POST', {}, admin
    );

    if (run.status !== 200) return false;

    const r = await request(
        `/billing/invoices/${invoiceId}`,
        'GET', null, admin
    );

    return r.status === 200 &&
        Number(r.data.data.lateFee) === expectedLateFee;
});

await test('Bulk billing skips existing invoice', async () => {
    if (!invoiceId) return false;

    const r = await request(
        '/billing/generate-monthly',
        'POST',
        { billingPeriod: period },
        admin
    );

    return r.status === 200 &&
        r.data.data.skipped >= 1 &&
        r.data.data.failed === 0;
});

await test('Tenant billing summary available', async () => {
    if (!tenant) return false;

    const r = await request(
        '/billing/summary',
        'GET', null, tenant
    );

    return r.status === 200 &&
        r.data.data.invoiceCount >= 1 &&
        Number(r.data.data.outstanding) >= Number(expectedAmount);
});

await test('Unauthenticated billing access blocked', async () => {
    const r = await request('/billing/invoices');
    return r.status === 401;
});

console.log('\nLEASELOOP BILLING INTEGRATION TEST RESULTS');
console.table(results);

const passed = results.filter(
    r => r.result === 'PASS'
).length;

console.log(`${passed}/${results.length} TESTS PASSED`);

if (passed !== results.length) {
    process.exitCode = 1;
}
