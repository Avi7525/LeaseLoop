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
        throw new Error(`${role} login failed: ${result.status}`);
    }

    return result.data.data.accessToken;
}

function requireStatus(result, expected) {
    if (result.status !== expected) {
        throw new Error(
            `Expected ${expected}, received ${result.status}: ` +
            JSON.stringify(result.data)
        );
    }
}

try {
    const password = process.env.DEMO_PASSWORD ||
        await rl.question('Enter demo password: ');

    const admin = await login('admin', password);
    const manager = await login('manager', password);
    const tenant = await login('tenant', password);
    const contractor = await login('contractor', password);
    const owner = await login('owner', password);

    check('Admin authenticated', !!admin);
    check('Manager authenticated', !!manager);
    check('Tenant authenticated', !!tenant);
    check('Contractor authenticated', !!contractor);
    check('Owner authenticated', !!owner);

    const profile = await request(
        '/auth/me', 'GET', contractor
    );

    requireStatus(profile, 200);

    const contractorId = profile.data.data?.contractor?.id;

    check('Contractor profile found', !!contractorId);

    if (!contractorId) {
        throw new Error('Contractor profile missing');
    }

    const leaseResponse = await request(
        '/leases', 'GET', tenant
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

    const created = await request(
        '/maintenance',
        'POST',
        tenant,
        {
            unitId: lease.unitId,
            title: 'Workflow test water leak',
            description: 'Synthetic plumbing repair workflow test.',
            category: 'PLUMBING'
        }
    );

    requireStatus(created, 201);

    check('New workflow ticket created', true);

    const ticket = created.data.data;
    const endpoint = `/maintenance/${ticket.id}`;

    console.log('Workflow Ticket ID:', ticket.id);

    const assignPayload = {
        contractorId,
        estimatedCost: 150
    };

    check(
        'Tenant assignment rejected',
        (await request(
            `${endpoint}/assign`,
            'PATCH',
            tenant,
            assignPayload
        )).status === 403
    );

    check(
        'Owner assignment rejected',
        (await request(
            `${endpoint}/assign`,
            'PATCH',
            owner,
            assignPayload
        )).status === 403
    );

    check(
        'Invalid contractor rejected',
        (await request(
            `${endpoint}/assign`,
            'PATCH',
            admin,
            {
                contractorId:
                    '00000000-0000-4000-8000-000000000000'
            }
        )).status === 404
    );

    check(
        'Unassigned contractor access denied',
        (await request(
            endpoint, 'GET', contractor
        )).status === 404
    );

    check(
        'Invalid OPEN to RESOLVED transition rejected',
        (await request(
            `${endpoint}/status`,
            'PATCH',
            admin,
            {
                status: 'RESOLVED',
                message: 'Invalid direct transition'
            }
        )).status === 409
    );

    const assigned = await request(
        `${endpoint}/assign`,
        'PATCH',
        manager,
        assignPayload
    );

    requireStatus(assigned, 200);

    check('Manager assigned contractor', true);

    check(
        'Assigned status recorded',
        assigned.data.data.status === 'ASSIGNED'
    );

    check(
        'Correct contractor assigned',
        assigned.data.data.contractorId === contractorId
    );

    check(
        'Estimated cost recorded',
        Number(assigned.data.data.estimatedCost) === 150
    );

    check(
        'Assigned contractor can view ticket',
        (await request(
            endpoint, 'GET', contractor
        )).status === 200
    );

    check(
        'Tenant priority change rejected',
        (await request(
            `${endpoint}/priority`,
            'PATCH',
            tenant,
            { priority: 'LOW' }
        )).status === 403
    );

    const priority = await request(
        `${endpoint}/priority`,
        'PATCH',
        manager,
        { priority: 'EMERGENCY' }
    );

    check(
        'Manager priority update successful',
        priority.status === 200 &&
        priority.data.data?.priority === 'EMERGENCY'
    );

    check(
        'Tenant maintenance comment added',
        (await request(
            `${endpoint}/updates`,
            'POST',
            tenant,
            { message: 'Available for scheduled repair.' }
        )).status === 201
    );

    async function changeStatus(token, status, message) {
        return request(
            `${endpoint}/status`,
            'PATCH',
            token,
            { status, message }
        );
    }

    check(
        'Tenant status change rejected',
        (await changeStatus(
            tenant,
            'IN_PROGRESS',
            'Unauthorized change'
        )).status === 403
    );

    const started = await changeStatus(
        contractor,
        'IN_PROGRESS',
        'Repair work started'
    );

    requireStatus(started, 200);

    check(
        'Contractor started work',
        started.data.data.status === 'IN_PROGRESS'
    );

    const held = await changeStatus(
        contractor,
        'ON_HOLD',
        'Waiting for replacement parts'
    );

    check(
        'Contractor placed ticket on hold',
        held.status === 200 &&
        held.data.data?.status === 'ON_HOLD'
    );

    const resumed = await changeStatus(
        contractor,
        'IN_PROGRESS',
        'Replacement parts received'
    );

    check(
        'Contractor resumed work',
        resumed.status === 200 &&
        resumed.data.data?.status === 'IN_PROGRESS'
    );

    check(
        'Contractor progress update added',
        (await request(
            `${endpoint}/updates`,
            'POST',
            contractor,
            { message: 'Damaged pipe replaced.' }
        )).status === 201
    );

    const resolved = await changeStatus(
        contractor,
        'RESOLVED',
        'Repair completed successfully'
    );

    requireStatus(resolved, 200);

    check(
        'Contractor resolved ticket',
        resolved.data.data.status === 'RESOLVED'
    );

    check(
        'Resolution timestamp recorded',
        !!resolved.data.data.resolvedAt
    );

    check(
        'Contractor cannot close ticket',
        (await changeStatus(
            contractor,
            'CLOSED',
            'Unauthorized closure'
        )).status === 403
    );

    const closed = await changeStatus(
        manager,
        'CLOSED',
        'Repair inspected and approved'
    );

    requireStatus(closed, 200);

    check(
        'Manager closed ticket',
        closed.data.data.status === 'CLOSED'
    );

    check(
        'Closed ticket cannot be reopened',
        (await changeStatus(
            admin,
            'IN_PROGRESS',
            'Invalid reopening'
        )).status === 409
    );

    check(
        'Closed ticket rejects new comments',
        (await request(
            `${endpoint}/updates`,
            'POST',
            tenant,
            { message: 'Late comment' }
        )).status === 409
    );

    const details = await request(
        endpoint, 'GET', admin
    );

    check(
        'Complete maintenance history available',
        details.status === 200 &&
        details.data.data?.updates?.length >= 10
    );

    check(
        'Final ticket status is CLOSED',
        details.data.data?.status === 'CLOSED'
    );

    console.log('Completed Ticket ID:', ticket.id);

} catch (error) {
    failed++;
    console.error('TEST ERROR:', error.message);

} finally {
    rl.close();

    console.log('\n===== WORKFLOW TEST RESULTS =====');

    console.table({
        passed,
        failed,
        total: passed + failed
    });

    if (failed > 0) {
        process.exitCode = 1;
    } else {
        console.log('MAINTENANCE WORKFLOW VERIFIED');
    }
}
