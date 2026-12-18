import prisma from './src/config/database.js';
import { randomUUID } from 'node:crypto';

const BASE = 'http://127.0.0.1:5001/api';
const password = process.env.LEASELOOP_TEST_PASSWORD;

let passed = 0;
let failed = 0;
let unitId;
let organizationId;

function check(name, condition) {
    if (condition) {
        passed++;
        console.log(`PASS: ${name}`);
    } else {
        failed++;
        console.error(`FAIL: ${name}`);
    }
}

async function request(path, method = 'GET', token, body) {
    const headers = {
        'Content-Type': 'application/json'
    };

    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(`${BASE}${path}`, {
        method,
        headers,
        body: body === undefined
            ? undefined
            : JSON.stringify(body)
    });

    const result = await response.json();

    return {
        status: response.status,
        data: result.data,
        message: result.message
    };
}

function requireSuccess(result, label) {
    if (result.status < 200 || result.status >= 300) {
        throw new Error(
            `${label}: ${result.status} ${result.message}`
        );
    }

    return result.data;
}

async function main() {
    if (!password) {
        throw new Error('Test password is required');
    }

    if (process.env.NODE_ENV === 'production') {
        throw new Error('Do not run against production');
    }

    const admin = await prisma.user.findUnique({
        where: {
            email: 'admin@leaseloop.example'
        },
        include: {
            organization: true
        }
    });

    if (admin?.organization?.slug !== 'leaseloop-demo') {
        throw new Error('Demo organization required');
    }

    organizationId = admin.organizationId;

    const tokens = {};

    for (const role of [
        'admin',
        'manager',
        'tenant',
        'owner',
        'contractor'
    ]) {
        const result = await request(
            '/auth/login',
            'POST',
            null,
            {
                email: `${role}@leaseloop.example`,
                password
            }
        );

        tokens[role] = requireSuccess(
            result,
            `${role} login`
        ).accessToken;

        check(
            `${role} authenticated`,
            Boolean(tokens[role])
        );
    }

    const manager = await prisma.user.findUnique({
        where: {
            email: 'manager@leaseloop.example'
        }
    });

    const tenant = await prisma.tenant.findFirst({
        where: {
            organizationId,
            user: {
                email: 'tenant@leaseloop.example'
            }
        }
    });

    const building = await prisma.building.findFirst({
        where: {
            property: {
                organizationId,
                managerId: manager.id,
                isActive: true
            }
        }
    });

    if (!building || !tenant) {
        throw new Error('Required demo fixtures missing');
    }

    const unit = await prisma.unit.create({
        data: {
            buildingId: building.id,
            unitNumber: `RENEWAL-TEST-${randomUUID()}`,
            monthlyRent: '1000.00',
            deposit: '500.00',
            status: 'OCCUPIED'
        }
    });

    unitId = unit.id;

    const now = new Date();

    const boundary = new Date(
        now.getTime() - 60000
    );

    const start = new Date(
        boundary.getTime() - 30 * 86400000
    );

    const end = new Date(
        boundary.getTime() + 365 * 86400000
    );

    const oldLease = await prisma.lease.create({
        data: {
            unitId,
            tenantId: tenant.id,
            leaseNumber: `TEST-${randomUUID()}`,
            startDate: start,
            endDate: boundary,
            monthlyRent: '1000.00',
            securityDeposit: '500.00',
            terms: 'Isolated renewal integration test agreement.',
            status: 'ACTIVE'
        }
    });

    const originalDeposit = await prisma.securityDeposit.create({
        data: {
            leaseId: oldLease.id,
            amount: '500.00',
            status: 'RECEIVED',
            receivedAt: start
        }
    });

    check('Isolated test lease created', Boolean(oldLease.id));

    const endpoint = `/leases/${oldLease.id}/renewals`;

    let result = await request(
        endpoint,
        'POST',
        tokens.manager,
        {
            newStartDate: boundary.toISOString(),
            newEndDate: end.toISOString(),
            newRent: 1100
        }
    );

    const renewal = requireSuccess(
        result,
        'Create renewal'
    );

    check('Renewal proposal created', result.status === 201);

    check(
        'Renewal initially pending',
        renewal.status === 'PENDING'
    );

    const activatePath =
        `${endpoint}/${renewal.id}/activate`;

    result = await request(
        activatePath,
        'POST',
        tokens.admin
    );

    check(
        'Pending renewal cannot activate',
        result.status === 409
    );

    result = await request(
        `${endpoint}/${renewal.id}/decision`,
        'PATCH',
        tokens.tenant,
        {
            decision: 'ACCEPTED'
        }
    );

    const accepted = requireSuccess(
        result,
        'Accept renewal'
    );

    check(
        'Tenant accepted renewal',
        accepted.status === 'ACCEPTED'
    );

    const successorId = accepted.newLease.id;

    check(
        'Successor requires signatures',
        accepted.newLease.status === 'PENDING_SIGNATURE'
    );

    result = await request(activatePath, 'POST');

    check(
        'Unauthenticated activation denied',
        result.status === 401
    );

    for (const role of ['tenant', 'owner', 'contractor']) {
        result = await request(
            activatePath,
            'POST',
            tokens[role]
        );

        check(
            `${role} activation denied`,
            result.status === 403
        );
    }

    result = await request(
        activatePath,
        'POST',
        tokens.manager
    );

    check(
        'Missing signatures rejected',
        result.status === 400
    );

    result = await request(
        `/leases/${successorId}`,
        'GET',
        tokens.tenant
    );

    const successor = requireSuccess(
        result,
        'Get successor'
    );

    check(
        'Successor document hash available',
        /^[a-f0-9]{64}$/.test(successor.documentHash)
    );

    result = await request(
        `/leases/${successorId}/sign`,
        'POST',
        tokens.tenant,
        {
            signerName: 'Test Tenant',
            consentGiven: true,
            documentHash: successor.documentHash
        }
    );

    check('Tenant signature recorded', result.status === 201);

    result = await request(
        activatePath,
        'POST',
        tokens.manager
    );

    check(
        'Single signature insufficient',
        result.status === 400
    );

    result = await request(
        `/leases/${successorId}/sign`,
        'POST',
        tokens.manager,
        {
            signerName: 'Test Manager',
            consentGiven: true,
            documentHash: successor.documentHash
        }
    );

    check('Manager signature recorded', result.status === 201);

    result = await request(
        `/leases/${successorId}/activate`,
        'POST',
        tokens.manager
    );

    check(
        'Ordinary activation cannot claim occupied unit',
        result.status === 409
    );

    await prisma.securityDeposit.update({
        where: { id: originalDeposit.id },
        data: { status: 'PENDING' }
    });

    result = await request(
        activatePath,
        'POST',
        tokens.manager
    );

    check(
        'Unreceived deposit blocks renewal',
        result.status === 409
    );

    await prisma.securityDeposit.update({
        where: { id: originalDeposit.id },
        data: { status: 'RECEIVED' }
    });

    result = await request(
        activatePath,
        'POST',
        tokens.manager
    );

    const activated = requireSuccess(
        result,
        'Activate renewal'
    );

    check('Renewal activation successful', result.status === 200);

    check(
        'Previous lease renewed',
        activated.previousLease.status === 'RENEWED'
    );

    check(
        'Successor lease active',
        activated.activeLease.status === 'ACTIVE'
    );

    check(
        'Renewal completed',
        activated.renewal.status === 'COMPLETED'
    );

    check(
        'Previous deposit transferred',
        activated.previousDeposit.status === 'TRANSFERRED'
    );

    check(
        'New deposit received',
        activated.transferredDeposit.status === 'RECEIVED'
    );

    check(
        'Deposit amount preserved',
        Number(activated.transferredDeposit.amount) === 500
    );

    check(
        'New monthly rent correct',
        Number(activated.activeLease.monthlyRent) === 1100
    );

    const storedUnit = await prisma.unit.findUnique({
        where: { id: unitId }
    });

    check(
        'Unit remains occupied',
        storedUnit.status === 'OCCUPIED'
    );

    const activeLeases = await prisma.lease.count({
        where: {
            unitId,
            status: {
                in: ['ACTIVE', 'EXPIRING']
            }
        }
    });

    check(
        'Exactly one active lease',
        activeLeases === 1
    );

    const deposits = await prisma.securityDeposit.findMany({
        where: {
            lease: { unitId }
        }
    });

    check(
        'Exactly two historical deposit records',
        deposits.length === 2
    );

    const heldDeposits = deposits.filter(
        deposit => deposit.status === 'RECEIVED'
    );

    check(
        'Exactly one currently held deposit',
        heldDeposits.length === 1
    );

    check(
        'Original deposit receipt date preserved',
        heldDeposits[0]?.receivedAt?.getTime() ===
            originalDeposit.receivedAt.getTime()
    );

    const audit = await prisma.auditLog.findFirst({
        where: {
            organizationId,
            entityId: renewal.id,
            action: 'RENEWAL_ACTIVATED'
        }
    });

    check(
        'Renewal audit log created',
        Boolean(audit)
    );

    check(
        'Audit links predecessor and successor',
        audit?.metadata?.previousLeaseId === oldLease.id &&
        audit?.metadata?.newLeaseId === successorId
    );

    result = await request(
        activatePath,
        'POST',
        tokens.admin
    );

    check(
        'Duplicate activation rejected',
        result.status === 409
    );

    const finalCount = await prisma.securityDeposit.count({
        where: {
            leaseId: successorId
        }
    });

    check(
        'Duplicate deposit prevented',
        finalCount === 1
    );

    console.log('\nRENEWAL HANDOVER SUMMARY');

    console.table({
        previousLease: activated.previousLease.status,
        successorLease: activated.activeLease.status,
        renewal: activated.renewal.status,
        previousDeposit: activated.previousDeposit.status,
        successorDeposit: activated.transferredDeposit.status,
        depositAmount: activated.transferredDeposit.amount,
        monthlyRent: activated.activeLease.monthlyRent,
        unitStatus: storedUnit.status
    });
}

async function cleanup() {
    if (!unitId) return;

    await prisma.$transaction(async tx => {
        const leases = await tx.lease.findMany({
            where: { unitId },
            select: { id: true }
        });

        const ids = leases.map(item => item.id);

        const renewals = await tx.leaseRenewal.findMany({
            where: {
                leaseId: { in: ids }
            },
            select: { id: true }
        });

        await tx.auditLog.deleteMany({
            where: {
                organizationId,
                entityId: {
                    in: [
                        ...ids,
                        ...renewals.map(item => item.id)
                    ]
                }
            }
        });

        await tx.leaseSignature.deleteMany({
            where: {
                leaseId: { in: ids }
            }
        });

        await tx.securityDeposit.deleteMany({
            where: {
                leaseId: { in: ids }
            }
        });

        await tx.leaseRenewal.deleteMany({
            where: {
                leaseId: { in: ids }
            }
        });

        await tx.lease.deleteMany({
            where: { unitId }
        });

        await tx.unit.delete({
            where: { id: unitId }
        });
    });

    console.log('Temporary renewal fixtures removed');
}

try {
    await main();
} catch (error) {
    failed++;
    console.error('TEST ERROR:', error.message);
} finally {
    try {
        await cleanup();
    } catch (error) {
        failed++;
        console.error('CLEANUP ERROR:', error.message);
    }

    await prisma.$disconnect();

    console.log('\n===== RENEWAL TEST RESULTS =====');

    console.table({
        passed,
        failed,
        total: passed + failed
    });

    if (failed === 0) {
        console.log('RENEWAL HANDOVER VERIFIED');
    } else {
        process.exitCode = 1;
    }
}
