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
let lease;
let leaseId;
let renewalId;
let inspectionId;
let depositAmount = 0;

await test('Backend health', async () => {
    const r = await request('/health');
    return r.status === 200;
});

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

await test('Find active tenant lease', async () => {
    if (!tenant) return false;

    const r = await request(
        '/leases', 'GET', null, tenant
    );

    if (r.status !== 200) return false;

    lease = r.data.data.find(l =>
        l.status === 'ACTIVE'
    );

    leaseId = lease?.id;

    return !!leaseId;
});

await test('Tenant views security deposit', async () => {
    if (!leaseId) return false;

    const r = await request(
        `/leases/${leaseId}/deposits`,
        'GET', null, tenant
    );

    if (r.status !== 200) return false;

    const deposit = r.data.data[0];

    if (!deposit) return false;

    depositAmount = Number(deposit.amount);

    return true;
});

await test('Tenant cannot record deposit receipt', async () => {
    if (!leaseId) return false;

    const r = await request(
        `/leases/${leaseId}/deposits/receive`,
        'POST',
        { confirmed: true },
        tenant
    );

    return r.status === 403;
});

await test('Admin records deposit receipt', async () => {
    if (!leaseId || !admin) return false;

    const r = await request(
        `/leases/${leaseId}/deposits/receive`,
        'POST',
        { confirmed: true },
        admin
    );

    return r.status === 200 &&
        r.data.data.status === 'RECEIVED';
});

const renewalBody = () => ({
    newStartDate: lease.endDate,
    newEndDate: new Date(
        new Date(lease.endDate).getTime() +
        365 * 86400000
    ).toISOString(),
    newRent: Number(lease.monthlyRent) + 50
});

await test('Invalid renewal dates rejected', async () => {
    if (!leaseId) return false;

    const r = await request(
        `/leases/${leaseId}/renewals`,
        'POST',
        {
            ...renewalBody(),
            newStartDate: lease.startDate
        },
        admin
    );

    return r.status === 400;
});

await test('Admin proposes renewal', async () => {
    if (!leaseId) return false;

    const r = await request(
        `/leases/${leaseId}/renewals`,
        'POST',
        renewalBody(),
        admin
    );

    renewalId = r.data.data?.id;

    return r.status === 201 && !!renewalId;
});

await test('Duplicate renewal rejected', async () => {
    if (!renewalId) return false;

    const r = await request(
        `/leases/${leaseId}/renewals`,
        'POST',
        renewalBody(),
        admin
    );

    return r.status === 409;
});

await test('Tenant views renewal proposal', async () => {
    if (!renewalId) return false;

    const r = await request(
        `/leases/${leaseId}/renewals`,
        'GET', null, tenant
    );

    return r.status === 200 &&
        r.data.data.some(x => x.id === renewalId);
});

await test('Admin cannot accept for tenant', async () => {
    if (!renewalId) return false;

    const r = await request(
        `/leases/${leaseId}/renewals/${renewalId}/decision`,
        'PATCH',
        { decision: 'ACCEPTED' },
        admin
    );

    return r.status === 403;
});

await test('Tenant rejects renewal proposal', async () => {
    if (!renewalId) return false;

    const r = await request(
        `/leases/${leaseId}/renewals/${renewalId}/decision`,
        'PATCH',
        { decision: 'REJECTED' },
        tenant
    );

    return r.status === 200 &&
        r.data.data.status === 'REJECTED';
});

await test('Move-out without inspection blocked', async () => {
    if (!leaseId) return false;

    const r = await request(
        `/leases/${leaseId}/move-out`,
        'POST',
        { confirmed: true },
        admin
    );

    return r.status === 400;
});

await test('Manager schedules move-out inspection', async () => {
    if (!leaseId || !manager) return false;

    const r = await request(
        `/leases/${leaseId}/inspections`,
        'POST',
        {
            scheduledAt: new Date(
                Date.now() - 60000
            ).toISOString(),
            inspector: 'Demo Property Manager',
            notes: 'Synthetic integration test'
        },
        manager
    );

    inspectionId = r.data.data?.id;

    return r.status === 201 && !!inspectionId;
});

await test('Duplicate inspection rejected', async () => {
    if (!inspectionId) return false;

    const r = await request(
        `/leases/${leaseId}/inspections`,
        'POST',
        {
            scheduledAt: new Date().toISOString(),
            inspector: 'Demo Property Manager'
        },
        manager
    );

    return r.status === 409;
});

await test('Tenant views scheduled inspection', async () => {
    if (!inspectionId) return false;

    const r = await request(
        `/leases/${leaseId}/inspections`,
        'GET', null, tenant
    );

    return r.status === 200 &&
        r.data.data.some(x => x.id === inspectionId);
});

const checklist = {
    walls: true,
    flooring: true,
    plumbing: true,
    electrical: true,
    appliances: true,
    keysReturned: true
};

await test('Excessive deductions rejected', async () => {
    if (!inspectionId) return false;

    const r = await request(
        `/leases/${leaseId}/inspections/${inspectionId}/complete`,
        'PATCH',
        {
            condition: 'GOOD',
            checklist,
            deductions: depositAmount + 100,
            notes: 'Invalid deduction test'
        },
        manager
    );

    return r.status === 400;
});

await test('Manager completes inspection', async () => {
    if (!inspectionId) return false;

    const r = await request(
        `/leases/${leaseId}/inspections/${inspectionId}/complete`,
        'PATCH',
        {
            condition: 'GOOD',
            checklist,
            deductions: Math.min(100, depositAmount),
            notes: 'Demo cleaning deduction'
        },
        manager
    );

    return r.status === 200 &&
        !!r.data.data.completedAt;
});

await test('Admin settles move-out', async () => {
    if (!inspectionId) return false;

    const r = await request(
        `/leases/${leaseId}/move-out`,
        'POST',
        { confirmed: true },
        admin
    );

    return r.status === 200 &&
        r.data.data.deposit.status === 'SETTLED' &&
        ['TERMINATED', 'EXPIRED'].includes(
            r.data.data.lease.status
        );
});

await test('Deposit refund calculated correctly', async () => {
    if (!leaseId) return false;

    const r = await request(
        `/leases/${leaseId}/deposits`,
        'GET', null, tenant
    );

    if (r.status !== 200) return false;

    const deposit = r.data.data.find(
        d => d.status === 'SETTLED'
    );

    if (!deposit) return false;

    return Math.round(Number(deposit.refundedAmount) * 100) ===
        Math.round(
            (depositAmount - Math.min(100, depositAmount)) * 100
        );
});

await test('Unit released after move-out', async () => {
    if (!leaseId) return false;

    const r = await request(
        `/leases/${leaseId}`,
        'GET', null, admin
    );

    return r.status === 200 &&
        r.data.data.unit.status === 'AVAILABLE';
});

await test('Duplicate settlement blocked', async () => {
    if (!leaseId) return false;

    const r = await request(
        `/leases/${leaseId}/move-out`,
        'POST',
        { confirmed: true },
        admin
    );

    return [404, 409].includes(r.status);
});

await test('Unauthenticated lifecycle access blocked', async () => {
    if (!leaseId) return false;

    const r = await request(
        `/leases/${leaseId}/renewals`
    );

    return r.status === 401;
});

console.log('\nLEASELOOP LIFECYCLE TEST RESULTS');

console.table(results);

const passed = results.filter(
    r => r.result === 'PASS'
).length;

console.log(`${passed}/${results.length} TESTS PASSED`);

if (passed !== results.length) {
    process.exitCode = 1;
}
