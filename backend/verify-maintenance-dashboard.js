import readline from 'node:readline/promises';
import prisma from './src/config/database.js';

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

async function dashboard(token) {
    const result = await request(
        '/maintenance/dashboard',
        'GET',
        token
    );

    if (result.status !== 200) {
        throw new Error(
            `Dashboard failed: ${result.status} ` +
            JSON.stringify(result.data)
        );
    }

    return result.data.data;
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

    check(
        'Unauthenticated dashboard denied',
        (await request('/maintenance/dashboard')).status === 401
    );

    check(
        'Owner maintenance dashboard denied',
        (await request(
            '/maintenance/dashboard', 'GET', owner
        )).status === 403
    );

    const adminData = await dashboard(admin);
    const managerData = await dashboard(manager);
    const tenantData = await dashboard(tenant);
    const contractorData = await dashboard(contractor);

    check('Admin dashboard loaded', !!adminData.summary);
    check('Manager dashboard loaded', !!managerData.summary);
    check('Tenant dashboard loaded', !!tenantData.summary);
    check('Contractor dashboard loaded', !!contractorData.summary);

    const organization = await prisma.organization.findUnique({
        where: {
            slug: 'leaseloop-demo'
        }
    });

    if (!organization) {
        throw new Error('Demo organization not found');
    }

    const where = {
        tenant: {
            organizationId: organization.id
        },
        unit: {
            building: {
                property: {
                    organizationId: organization.id
                }
            }
        }
    };

    const actualTotal = await prisma.maintenanceTicket.count({
        where
    });

    check(
        'Dashboard total matches database',
        adminData.summary.totalTickets === actualTotal
    );

    check(
        'Status distribution matches total',
        Object.values(adminData.byStatus)
            .reduce((a, b) => a + b, 0) === actualTotal
    );

    check(
        'Priority distribution matches total',
        Object.values(adminData.byPriority)
            .reduce((a, b) => a + b, 0) === actualTotal
    );

    check(
        'Category distribution matches total',
        adminData.byCategory
            .reduce((a, b) => a + b.count, 0) === actualTotal
    );

    check(
        'Active ticket calculation correct',
        adminData.summary.activeTickets ===
            adminData.byStatus.OPEN +
            adminData.byStatus.ASSIGNED +
            adminData.byStatus.IN_PROGRESS +
            adminData.byStatus.ON_HOLD
    );

    check(
        'Completed ticket calculation correct',
        adminData.summary.completedTickets ===
            adminData.byStatus.RESOLVED +
            adminData.byStatus.CLOSED
    );

    const expectedRate = actualTotal
        ? Number((
            adminData.summary.completedTickets /
            actualTotal * 100
        ).toFixed(2))
        : 0;

    check(
        'Completion rate correct',
        adminData.summary.completionRate === expectedRate
    );

    check(
        'Recent ticket limit enforced',
        adminData.recentTickets.length <= 10
    );

    check(
        'Admin financial summary available',
        !!adminData.financials
    );

    check(
        'Manager financial summary available',
        !!managerData.financials
    );

    check(
        'Contractor financial summary available',
        !!contractorData.financials
    );

    check(
        'Tenant financial summary hidden',
        !Object.hasOwn(tenantData, 'financials')
    );

    for (const status of [
        'PENDING',
        'APPROVED',
        'REJECTED',
        'PAID'
    ]) {
        const actual = await prisma.maintenanceInvoice.aggregate({
            where: {
                status,
                ticket: where
            },
            _count: { _all: true },
            _sum: { amount: true }
        });

        check(
            `${status} invoice count matches database`,
            adminData.financials[status].count ===
                actual._count._all
        );

        check(
            `${status} invoice amount matches database`,
            adminData.financials[status].amount ===
                (actual._sum.amount?.toFixed(2) || '0.00')
        );
    }

    const scopes = [
        {
            role: 'Manager',
            data: managerData,
            where: {
                ...where,
                unit: {
                    building: {
                        property: {
                            organizationId: organization.id,
                            manager: {
                                email: 'manager@leaseloop.example'
                            }
                        }
                    }
                }
            }
        },
        {
            role: 'Tenant',
            data: tenantData,
            where: {
                ...where,
                tenant: {
                    organizationId: organization.id,
                    user: {
                        email: 'tenant@leaseloop.example'
                    }
                }
            }
        },
        {
            role: 'Contractor',
            data: contractorData,
            where: {
                ...where,
                contractor: {
                    organizationId: organization.id,
                    user: {
                        email: 'contractor@leaseloop.example'
                    }
                }
            }
        }
    ];

    for (const scope of scopes) {
        const count = await prisma.maintenanceTicket.count({
            where: scope.where
        });

        check(
            `${scope.role} dashboard scope correct`,
            scope.data.summary.totalTickets === count
        );

        const ids = scope.data.recentTickets.map(
            ticket => ticket.id
        );

        const allowed = await prisma.maintenanceTicket.count({
            where: {
                ...scope.where,
                id: { in: ids }
            }
        });

        check(
            `${scope.role} recent tickets correctly scoped`,
            allowed === ids.length
        );
    }

    console.log('\nADMIN DASHBOARD SUMMARY');
    console.table(adminData.summary);

    console.log('\nTICKET STATUS DISTRIBUTION');
    console.table(adminData.byStatus);

    console.log('\nFINANCIAL SUMMARY');
    console.table(adminData.financials);

} catch (error) {
    failed++;
    console.error('TEST ERROR:', error.message);

} finally {
    rl.close();
    await prisma.$disconnect();

    console.log('\n===== DASHBOARD TEST RESULTS =====');

    console.table({
        passed,
        failed,
        total: passed + failed
    });

    if (failed > 0) {
        process.exitCode = 1;
    } else {
        console.log('MAINTENANCE DASHBOARD VERIFIED');
    }
}
