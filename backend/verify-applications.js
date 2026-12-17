import readline from 'node:readline/promises';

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
        ...(body ? { body: JSON.stringify(body) } : {})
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

let tenant;
let admin;
let manager;
let unitId;
let applicationId;

await test('Tenant authentication', async () => {
    tenant = await login('tenant');
    return !!tenant;
});

await test('Admin authentication', async () => {
    admin = await login('admin');
    return !!admin;
});

await test('Manager authentication', async () => {
    manager = await login('manager');
    return !!manager;
});

await test('List available rental units', async () => {
    const r = await request(
        '/applications/available-units',
        'GET', null, tenant
    );

    if (r.status !== 200) return false;

    const existing = await request(
        '/applications', 'GET', null, tenant
    );

    if (existing.status !== 200) return false;

    const used = new Set(
        existing.data.data
            .filter(a => ['PENDING', 'UNDER_REVIEW', 'APPROVED'].includes(a.status))
            .map(a => a.unitId)
    );

    unitId = r.data.data.find(u => !used.has(u.id))?.id;

    return !!unitId;
});

await test('Submit rental application', async () => {
    if (!unitId || !tenant) return false;

    const r = await request('/applications', 'POST', {
        unitId,
        monthlyIncome: 6500,
        employment: 'Software Engineer',
        notes: 'Demo rental application'
    }, tenant);

    applicationId = r.data.data?.id;

    return r.status === 201 && !!applicationId;
});

await test('Duplicate application rejected', async () => {
    if (!applicationId) return false;

    const r = await request('/applications', 'POST', {
        unitId,
        monthlyIncome: 6500,
        employment: 'Software Engineer'
    }, tenant);

    return r.status === 409;
});

await test('Credit check without consent rejected', async () => {
    if (!applicationId || !admin) return false;

    const r = await request(
        `/applications/${applicationId}/credit-result`,
        'POST',
        { creditScore: 750 },
        admin
    );

    return r.status === 400;
});

await test('Tenant credit consent captured', async () => {
    if (!applicationId) return false;

    const r = await request(
        `/applications/${applicationId}/credit-consent`,
        'POST',
        { consentGiven: true },
        tenant
    );

    return r.status === 200;
});

await test('Demo credit check recorded', async () => {
    if (!applicationId) return false;

    const r = await request(
        `/applications/${applicationId}/credit-result`,
        'POST',
        {
            creditScore: 750,
            notes: 'Synthetic demo credit score'
        },
        admin
    );

    return r.status === 200;
});

await test('Application moved to review', async () => {
    if (!applicationId) return false;

    const r = await request(
        `/applications/${applicationId}/review`,
        'PATCH',
        { status: 'UNDER_REVIEW' },
        admin
    );

    return r.status === 200;
});

await test('Tenant cannot approve application', async () => {
    if (!applicationId) return false;

    const r = await request(
        `/applications/${applicationId}/review`,
        'PATCH',
        { status: 'APPROVED' },
        tenant
    );

    return r.status === 403;
});

await test('Admin approves application', async () => {
    if (!applicationId) return false;

    const r = await request(
        `/applications/${applicationId}/review`,
        'PATCH',
        { status: 'APPROVED' },
        admin
    );

    return r.status === 200;
});

await test('Tenant can view approved application', async () => {
    if (!applicationId) return false;

    const r = await request(
        '/applications', 'GET', null, tenant
    );

    return r.status === 200 &&
        r.data.data.some(a =>
            a.id === applicationId &&
            a.status === 'APPROVED'
        );
});

await test('Manager can view assigned applications', async () => {
    if (!applicationId || !manager) return false;

    const r = await request(
        '/applications', 'GET', null, manager
    );

    return r.status === 200 &&
        r.data.data.some(a => a.id === applicationId);
});

await test('Unauthenticated access blocked', async () => {
    const r = await request('/applications');
    return r.status === 401;
});

console.log('\nLEASELOOP RENTAL APPLICATION TEST RESULTS');
console.table(results);

const passed = results.filter(r => r.result === 'PASS').length;

console.log(`${passed}/${results.length} TESTS PASSED`);

if (passed !== results.length) {
    process.exitCode = 1;
}

