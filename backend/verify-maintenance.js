import readline from 'node:readline/promises';

const BASE = 'http://127.0.0.1:5001/api';

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

let passed = 0;
let failed = 0;

function check(name, condition) {
    if (condition) {
        passed++;
        console.log(`PASS: ${name}`);
    } else {
        failed++;
        console.log(`FAIL: ${name}`);
    }
}

async function request(path, method = 'GET', token, body) {
    const response = await fetch(`${BASE}${path}`, {
        method,
        headers: {
            'Content-Type': 'application/json',
            ...(token
                ? { Authorization: `Bearer ${token}` }
                : {})
        },
        ...(body
            ? { body: JSON.stringify(body) }
            : {})
    });

    return {
        status: response.status,
        data: await response.json()
    };
}

async function login(role, password) {
    const result = await request(
        '/auth/login',
        'POST',
        null,
        {
            email: `${role}@leaseloop.example`,
            password
        }
    );

    if (result.status !== 200) {
        throw new Error(`${role} login failed`);
    }

    return result.data.data.accessToken;
}

try {
    const password = process.env.DEMO_PASSWORD ||
        await rl.question('Enter demo password: ');

    const health = await request('/health');

    check('Backend health', health.status === 200);

    const tenant = await login('tenant', password);
    const admin = await login('admin', password);
    const manager = await login('manager', password);
    const owner = await login('owner', password);
    const contractor = await login('contractor', password);

    check('Tenant login', !!tenant);
    check('Admin login', !!admin);
    check('Manager login', !!manager);
    check('Owner login', !!owner);
    check('Contractor login', !!contractor);

    const leaseResponse = await request(
        '/leases',
        'GET',
        tenant
    );

    const leases = Array.isArray(leaseResponse.data.data)
        ? leaseResponse.data.data
        : leaseResponse.data.data?.leases;

    const now = new Date();

    const lease = leases?.find(item =>
        ['ACTIVE', 'EXPIRING'].includes(item.status) &&
        new Date(item.startDate) <= now &&
        new Date(item.endDate) > now
    );

    check('Active tenant lease found', !!lease);

    if (!lease) {
        throw new Error('Active lease required');
    }

    const payload = {
        unitId: lease.unitId,
        title: 'Test kitchen water leak',
        description: 'Simulated water leak under kitchen sink.',
        category: 'PLUMBING'
    };

    check(
        'Unauthenticated ticket creation rejected',
        (await request(
            '/maintenance', 'POST', null, payload
        )).status === 401
    );

    check(
        'Invalid ticket rejected',
        (await request(
            '/maintenance', 'POST', tenant, {}
        )).status === 400
    );

    check(
        'Owner ticket creation rejected',
        (await request(
            '/maintenance', 'POST', owner, payload
        )).status === 403
    );

    check(
        'Admin tenant-only creation rejected',
        (await request(
            '/maintenance', 'POST', admin, payload
        )).status === 403
    );

    check(
        'Unleased unit rejected',
        (await request(
            '/maintenance',
            'POST',
            tenant,
            {
                ...payload,
                unitId: '00000000-0000-4000-8000-000000000000'
            }
        )).status === 403
    );

    const created = await request(
        '/maintenance', 'POST', tenant, payload
    );

    check('Maintenance ticket created', created.status === 201);

    if (created.status !== 201) {
        throw new Error(JSON.stringify(created.data));
    }

    const ticket = created.data.data;

    check('Automatic HIGH priority', ticket.priority === 'HIGH');
    check('Initial OPEN status', ticket.status === 'OPEN');
    check('Ticket number generated', !!ticket.ticketNumber);

    console.log('Ticket ID:', ticket.id);

    const endpoint = `/maintenance/${ticket.id}`;

    check(
        'Tenant ticket access',
        (await request(endpoint, 'GET', tenant)).status === 200
    );

    check(
        'Admin ticket access',
        (await request(endpoint, 'GET', admin)).status === 200
    );

    check(
        'Assigned manager ticket access',
        (await request(endpoint, 'GET', manager)).status === 200
    );

    check(
        'Unassigned contractor denied',
        (await request(endpoint, 'GET', contractor)).status === 404
    );

    check(
        'Owner ticket access denied',
        (await request(endpoint, 'GET', owner)).status === 403
    );

    const details = await request(endpoint, 'GET', tenant);

    check(
        'Initial maintenance history recorded',
        details.data.data?.updates?.length > 0
    );

    const filtered = await request(
        '/maintenance?status=OPEN&priority=HIGH',
        'GET',
        tenant
    );

    check('Ticket filtering successful', filtered.status === 200);

    check(
        'Created ticket appears in filtered list',
        filtered.data.data?.tickets?.some(
            item => item.id === ticket.id
        )
    );

    check(
        'Invalid priority filter rejected',
        (await request(
            '/maintenance?priority=INVALID',
            'GET',
            tenant
        )).status === 400
    );

    const emergency = await request(
        '/maintenance',
        'POST',
        tenant,
        {
            unitId: lease.unitId,
            title: 'Simulated gas leak test',
            description: 'Synthetic emergency integration test only.',
            category: 'GENERAL',
            priority: 'LOW'
        }
    );

    check(
        'Emergency ticket created',
        emergency.status === 201
    );

    check(
        'Emergency priority cannot be lowered',
        emergency.data.data?.priority === 'EMERGENCY'
    );

    check(
        'Unauthenticated ticket listing rejected',
        (await request('/maintenance')).status === 401
    );

} catch (error) {
    failed++;
    console.error('TEST ERROR:', error.message);
} finally {
    rl.close();

    console.log('\n====== MAINTENANCE TEST RESULTS ======');

    console.table({
        passed,
        failed,
        total: passed + failed
    });

    if (failed > 0) {
        process.exitCode = 1;
    } else {
        console.log('MAINTENANCE API VERIFIED');
    }
}
