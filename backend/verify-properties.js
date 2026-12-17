import readline from 'node:readline/promises';
import crypto from 'node:crypto';

const BASE = 'http://127.0.0.1:5001/api';
const results = [];

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

const password = await rl.question('Enter local demo password: ');
rl.close();

const suffix = crypto.randomBytes(4).toString('hex');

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

async function test(name, fn) {
    try {
        const passed = await fn();

        results.push({
            test: name,
            result: passed ? 'PASS' : 'FAIL'
        });
    } catch (error) {
        results.push({
            test: name,
            result: 'FAIL',
            error: error.message
        });
    }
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

let admin;
let manager;
let tenant;
let outsider;
let ownerId;
let managerId;
let propertyId;
let buildingId;
let unitId;
let tenantId;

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

await test('List owners', async () => {
    const r = await request('/owners', 'GET', null, admin);
    ownerId = r.data.data?.[0]?.id;
    return r.status === 200 && !!ownerId;
});

await test('List managers', async () => {
    const r = await request('/users/managers', 'GET', null, admin);
    managerId = r.data.data?.[0]?.id;
    return r.status === 200 && !!managerId;
});

await test('Create property', async () => {
    const r = await request('/properties', 'POST', {
        ownerId,
        managerId,
        name: `Test Property ${suffix}`,
        address: '100 Test Avenue',
        city: 'Austin',
        state: 'Texas',
        postalCode: '78701',
        propertyType: 'APARTMENT'
    }, admin);

    propertyId = r.data.data?.id;

    return r.status === 201 && !!propertyId;
});

await test('List properties', async () => {
    const r = await request('/properties', 'GET', null, admin);
    return r.status === 200 && r.data.data.items.length > 0;
});

await test('Get property details', async () => {
    const r = await request(`/properties/${propertyId}`, 'GET', null, admin);
    return r.status === 200 && r.data.data.id === propertyId;
});

await test('Update property', async () => {
    const r = await request(`/properties/${propertyId}`, 'PATCH', {
        description: 'Updated test property'
    }, admin);

    return r.status === 200;
});

await test('Create building', async () => {
    const r = await request('/buildings', 'POST', {
        propertyId,
        name: `Test Building ${suffix}`,
        floors: 3
    }, manager);

    buildingId = r.data.data?.id;
    return r.status === 201 && !!buildingId;
});

await test('List buildings', async () => {
    const r = await request(
        `/buildings?propertyId=${propertyId}`,
        'GET', null, manager
    );

    return r.status === 200 && r.data.data.length > 0;
});

await test('Create unit', async () => {
    const r = await request('/units', 'POST', {
        buildingId,
        unitNumber: 'TEST-101',
        bedrooms: 2,
        bathrooms: 2,
        monthlyRent: 1500,
        deposit: 1500
    }, manager);

    unitId = r.data.data?.id;
    return r.status === 201 && !!unitId;
});

await test('Duplicate unit rejected', async () => {
    const r = await request('/units', 'POST', {
        buildingId,
        unitNumber: 'TEST-101',
        monthlyRent: 1500
    }, manager);

    return r.status === 409;
});

await test('Negative rent rejected', async () => {
    const r = await request('/units', 'POST', {
        buildingId,
        unitNumber: 'INVALID',
        monthlyRent: -500
    }, manager);

    return r.status === 400;
});

await test('Get unit details', async () => {
    const r = await request(`/units/${unitId}`, 'GET', null, manager);
    return r.status === 200;
});

await test('Update unit rent', async () => {
    const r = await request(`/units/${unitId}`, 'PATCH', {
        monthlyRent: 1600
    }, manager);

    return r.status === 200 &&
        Number(r.data.data.monthlyRent) === 1600;
});

await test('Create tenant', async () => {
    const r = await request('/tenants', 'POST', {
        firstName: 'Test',
        lastName: 'Tenant',
        email: `tenant-${suffix}@leaseloop.example`
    }, admin);

    tenantId = r.data.data?.id;
    return r.status === 201 && !!tenantId;
});

await test('Get tenant details', async () => {
    const r = await request(`/tenants/${tenantId}`, 'GET', null, admin);
    return r.status === 200;
});

await test('Create contractor', async () => {
    const r = await request('/contractors', 'POST', {
        name: `Test Contractor ${suffix}`,
        email: `contractor-${suffix}@leaseloop.example`,
        specialty: 'Plumbing'
    }, admin);

    return r.status === 201;
});

await test('Tenant management access denied', async () => {
    const r = await request('/properties', 'GET', null, tenant);
    return r.status === 403;
});

await test('Unauthenticated request denied', async () => {
    const r = await request('/properties');
    return r.status === 401;
});

await test('Register separate organization', async () => {
    const r = await request('/auth/register', 'POST', {
        organizationName: `Isolation Test ${suffix}`,
        firstName: 'Test',
        lastName: 'Admin',
        email: `isolation-${suffix}@leaseloop.example`,
        password: `Test!A1${suffix}`
    });

    outsider = r.data.data?.accessToken;

    return r.status === 201 && !!outsider;
});

await test('Cross-organization property access blocked', async () => {
    const r = await request(`/properties/${propertyId}`, 'GET', null, outsider);
    return r.status === 404;
});

await test('Cross-organization unit access blocked', async () => {
    const r = await request(`/units/${unitId}`, 'GET', null, outsider);
    return r.status === 404;
});

await test('Cross-organization property update blocked', async () => {
    const r = await request(`/properties/${propertyId}`, 'PATCH', {
        name: 'Unauthorized Change'
    }, outsider);

    return r.status === 404;
});

console.log('\nLEASELOOP PROPERTY MANAGEMENT TEST RESULTS');
console.table(results);

const passed = results.filter(r => r.result === 'PASS').length;

console.log(`${passed}/${results.length} TESTS PASSED`);

if (passed !== results.length) {
    process.exitCode = 1;
}

