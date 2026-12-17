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
let tenant;
let manager;
let applicationId;
let leaseId;
let hash;

await test('Admin authentication', async () => {
    admin = await login('admin');
    return !!admin;
});

await test('Tenant authentication', async () => {
    tenant = await login('tenant');
    return !!tenant;
});

await test('Manager authentication', async () => {
    manager = await login('manager');
    return !!manager;
});

await test('Find approved application', async () => {
    const r = await request(
        '/applications', 'GET', null, admin
    );

    if (r.status !== 200) return false;

    applicationId = r.data.data.find(a =>
        a.status === 'APPROVED' &&
        !a.lease &&
        a.unit.status === 'AVAILABLE'
    )?.id;

    return !!applicationId;
});

const startDate = new Date(Date.now() - 60000).toISOString();

const endDate = new Date(
    Date.now() + 365 * 86400000
).toISOString();

const agreement = () => ({
    applicationId,
    startDate,
    endDate,
    terms: 'Tenant agrees to pay monthly rent and comply with the property rules. This is a demonstration lease agreement.'
});

await test('Create lease agreement', async () => {
    if (!applicationId) return false;

    const r = await request(
        '/leases', 'POST', agreement(), admin
    );

    leaseId = r.data.data?.id;
    hash = r.data.data?.documentHash;

    return r.status === 201 && !!leaseId && !!hash;
});

await test('Duplicate lease rejected', async () => {
    if (!leaseId) return false;

    const r = await request(
        '/leases', 'POST', agreement(), admin
    );

    return r.status === 409;
});

await test('Tenant views lease agreement', async () => {
    if (!leaseId) return false;

    const r = await request(
        `/leases/${leaseId}`, 'GET', null, tenant
    );

    return r.status === 200 &&
        r.data.data.documentHash === hash;
});

await test('Unsigned activation blocked', async () => {
    if (!leaseId) return false;

    const r = await request(
        `/leases/${leaseId}/activate`,
        'POST', {}, admin
    );

    return r.status === 400;
});

await test('Invalid document hash rejected', async () => {
    if (!leaseId) return false;

    const r = await request(
        `/leases/${leaseId}/sign`,
        'POST',
        {
            signerName: 'Demo Tenant',
            consentGiven: true,
            documentHash: '0'.repeat(64)
        },
        tenant
    );

    return r.status === 409;
});

await test('Tenant signs lease', async () => {
    if (!leaseId) return false;

    const r = await request(
        `/leases/${leaseId}/sign`,
        'POST',
        {
            signerName: 'Demo Tenant',
            consentGiven: true,
            documentHash: hash
        },
        tenant
    );

    return r.status === 201;
});

await test('Duplicate signature rejected', async () => {
    if (!leaseId) return false;

    const r = await request(
        `/leases/${leaseId}/sign`,
        'POST',
        {
            signerName: 'Demo Tenant',
            consentGiven: true,
            documentHash: hash
        },
        tenant
    );

    return r.status === 409;
});

await test('Single signature activation blocked', async () => {
    if (!leaseId) return false;

    const r = await request(
        `/leases/${leaseId}/activate`,
        'POST', {}, admin
    );

    return r.status === 400;
});

await test('Admin signs lease', async () => {
    if (!leaseId) return false;

    const r = await request(
        `/leases/${leaseId}/sign`,
        'POST',
        {
            signerName: 'Organization Admin',
            consentGiven: true,
            documentHash: hash
        },
        admin
    );

    return r.status === 201;
});

await test('Tenant activation denied', async () => {
    if (!leaseId) return false;

    const r = await request(
        `/leases/${leaseId}/activate`,
        'POST', {}, tenant
    );

    return r.status === 403;
});

await test('Activate signed lease', async () => {
    if (!leaseId) return false;

    const r = await request(
        `/leases/${leaseId}/activate`,
        'POST', {}, admin
    );

    return r.status === 200 &&
        r.data.data.status === 'ACTIVE';
});

await test('Unit occupancy updated', async () => {
    if (!leaseId) return false;

    const r = await request(
        `/leases/${leaseId}`, 'GET', null, admin
    );

    return r.status === 200 &&
        r.data.data.unit.status === 'OCCUPIED';
});

await test('Manager can view assigned lease', async () => {
    if (!leaseId) return false;

    const r = await request(
        `/leases/${leaseId}`, 'GET', null, manager
    );

    return r.status === 200;
});

await test('Unauthenticated access blocked', async () => {
    const r = await request('/leases');
    return r.status === 401;
});

console.log('\nLEASELOOP LEASE MANAGEMENT TEST RESULTS');
console.table(results);

const passed = results.filter(r => r.result === 'PASS').length;

console.log(`${passed}/${results.length} TESTS PASSED`);

if (passed !== results.length) {
    process.exitCode = 1;
}
