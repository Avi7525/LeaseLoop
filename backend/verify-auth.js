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

let admin;
let tenant;
let rotated;

await test('Backend health', async () => {
    const r = await request('/health');
    return r.status === 200;
});

await test('Admin login', async () => {
    const r = await request('/auth/login', 'POST', {
        email: 'admin@leaseloop.example',
        password
    });

    admin = r.data.data;
    return r.status === 200 && admin?.user.role === 'ADMIN';
});

await test('Tenant login', async () => {
    const r = await request('/auth/login', 'POST', {
        email: 'tenant@leaseloop.example',
        password
    });

    tenant = r.data.data;
    return r.status === 200 && tenant?.user.role === 'TENANT';
});

await test('Invalid password rejected', async () => {
    const r = await request('/auth/login', 'POST', {
        email: 'admin@leaseloop.example',
        password: 'incorrect-password'
    });

    return r.status === 401;
});

await test('Unauthenticated access blocked', async () => {
    const r = await request('/auth/me');
    return r.status === 401;
});

await test('Invalid token blocked', async () => {
    const r = await request('/auth/me', 'GET', null, 'invalid-token');
    return r.status === 401;
});

await test('Authenticated user profile', async () => {
    const r = await request('/auth/me', 'GET', null, admin.accessToken);

    return r.status === 200 &&
        r.data.data.email === 'admin@leaseloop.example' &&
        !('passwordHash' in r.data.data);
});

await test('Admin permission granted', async () => {
    const r = await request(
        '/auth/admin-check',
        'GET',
        null,
        admin.accessToken
    );

    return r.status === 200;
});

await test('Tenant admin access denied', async () => {
    const r = await request(
        '/auth/admin-check',
        'GET',
        null,
        tenant.accessToken
    );

    return r.status === 403;
});

await test('Invalid registration rejected', async () => {
    const r = await request('/auth/register', 'POST', {
        email: 'invalid'
    });

    return r.status === 400;
});

await test('New organization registration', async () => {
    const suffix = crypto.randomBytes(5).toString('hex');

    const r = await request('/auth/register', 'POST', {
        organizationName: `Test Organization ${suffix}`,
        firstName: 'Test',
        lastName: 'Admin',
        email: `test-${suffix}@leaseloop.example`,
        password: `Test!A1${suffix}`
    });

    return r.status === 201 &&
        r.data.data.user.role === 'ADMIN' &&
        r.data.data.user.organizationId !== admin.user.organizationId;
});

await test('Role escalation rejected', async () => {
    const r = await request('/auth/register', 'POST', {
        organizationName: 'Unauthorized',
        firstName: 'Test',
        lastName: 'User',
        email: 'escalation@leaseloop.example',
        password: 'Testing!123',
        role: 'SUPER_ADMIN'
    });

    return r.status === 400;
});

await test('Refresh token rotation', async () => {
    const r = await request('/auth/refresh', 'POST', {
        refreshToken: admin.refreshToken
    });

    rotated = r.data.data;

    return r.status === 200 &&
        rotated.refreshToken !== admin.refreshToken;
});

await test('Old refresh token rejected', async () => {
    const r = await request('/auth/refresh', 'POST', {
        refreshToken: admin.refreshToken
    });

    return r.status === 401;
});

await test('Logout successful', async () => {
    const r = await request('/auth/logout', 'POST', {
        refreshToken: rotated.refreshToken
    });

    return r.status === 200;
});

await test('Logged out refresh token rejected', async () => {
    const r = await request('/auth/refresh', 'POST', {
        refreshToken: rotated.refreshToken
    });

    return r.status === 401;
});

console.log('\nLEASELOOP AUTHENTICATION TEST RESULTS');
console.table(results);

const passed = results.filter(r => r.result === 'PASS').length;

console.log(`${passed}/${results.length} TESTS PASSED`);

if (passed !== results.length) process.exitCode = 1;

