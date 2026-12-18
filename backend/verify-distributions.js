import prisma from './src/config/database.js';
import Decimal from 'decimal.js';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline/promises';

const BASE = 'http://127.0.0.1:5001/api';

let passed = 0;
let failed = 0;

const tokens = {};

function check(name, condition) {
    if (condition) {
        passed++;
        console.log(`PASS: ${name}`);
    } else {
        failed++;
        console.error(`FAIL: ${name}`);
    }
}

function equalMoney(a, b) {
    return new Decimal(a).equals(new Decimal(b));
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

    const data = await response.json();

    return {
        status: response.status,
        body: data,
        data: data.data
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

    const token = result.data?.accessToken;

    check(
        `${role} authenticated`,
        result.status === 200 && Boolean(token)
    );

    if (!token) {
        throw new Error(`Login failed: ${role}`);
    }

    tokens[role] = token;
}

async function main() {
    if (process.env.NODE_ENV === 'production') {
        throw new Error('Do not run this test in production');
    }

    const health = await request('/health');

    check('Backend healthy', health.status === 200);

    const rl = createInterface({
        input: process.stdin,
        output: process.stdout
    });

    const password = await rl.question(
        'Enter demo password: '
    );

    rl.close();

    for (const role of [
        'admin',
        'manager',
        'owner',
        'tenant',
        'contractor'
    ]) {
        await login(role, password);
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

    const ownerUser = await prisma.user.findUnique({
        where: {
            email: 'owner@leaseloop.example'
        }
    });

    const owner = await prisma.owner.findFirst({
        where: {
            userId: ownerUser.id,
            organizationId: admin.organizationId
        }
    });

    if (!owner) {
        throw new Error('Demo owner not found');
    }

    const properties = await prisma.property.findMany({
        where: {
            ownerId: owner.id,
            organizationId: admin.organizationId
        }
    });

    if (!properties.length) {
        throw new Error('Demo properties not found');
    }

    const currentPeriod =
        new Date().toISOString().slice(0, 7);

    const payload = {
        ownerId: owner.id,
        period: currentPeriod
    };

    console.log(`Owner: ${owner.name}`);
    console.log(`Properties: ${properties.length}`);
    console.log(`Current period: ${currentPeriod}`);

    let result;

    result = await request(
        '/distributions/generate',
        'POST',
        null,
        payload
    );

    check(
        'Unauthenticated generation denied',
        result.status === 401
    );

    for (const role of [
        'manager',
        'owner',
        'tenant',
        'contractor'
    ]) {
        result = await request(
            '/distributions/generate',
            'POST',
            tokens[role],
            payload
        );

        check(
            `${role} generation denied`,
            result.status === 403
        );
    }

    for (const period of [
        'invalid',
        '2026-13',
        '2099-01'
    ]) {
        result = await request(
            '/distributions/generate',
            'POST',
            tokens.admin,
            { ...payload, period }
        );

        check(
            `Invalid period rejected: ${period}`,
            result.status === 400
        );
    }

    result = await request(
        '/distributions/generate',
        'POST',
        tokens.admin,
        {
            ...payload,
            ownerId: randomUUID()
        }
    );

    check(
        'Unknown owner rejected',
        result.status === 404
    );

    result = await request(
        '/distributions/generate',
        'POST',
        tokens.admin,
        payload
    );

    check(
        'Current distribution generated',
        result.status === 200
    );

    if (!result.data?.distribution?.id) {
        console.error(result.body);
        throw new Error('Distribution generation failed');
    }

    const distribution = result.data.distribution;
    const calculation = result.data.calculation;
    const id = distribution.id;

    check(
        'Distribution initially pending',
        distribution.status === 'PENDING'
    );

    check(
        'Correct owner linked',
        distribution.ownerId === owner.id
    );

    check(
        'Correct reporting period',
        distribution.period === currentPeriod
    );

    check(
        'Current period marked provisional',
        calculation.provisional === true
    );

    check(
        'All owner properties included',
        calculation.propertyCount === properties.length
    );

    const start = new Date(
        `${currentPeriod}-01T00:00:00.000Z`
    );

    const end = new Date(start);
    end.setUTCMonth(end.getUTCMonth() + 1);

    const settings =
        await prisma.organizationSetting.findUnique({
            where: {
                organizationId: admin.organizationId
            }
        });

    let gross = new Decimal(0);
    let expenses = new Decimal(0);
    let fees = new Decimal(0);

    for (const property of properties) {
        const payments = await prisma.payment.aggregate({
            where: {
                status: 'SUCCEEDED',
                paidAt: {
                    gte: start,
                    lt: end
                },
                invoice: {
                    lease: {
                        unit: {
                            building: {
                                propertyId: property.id
                            }
                        }
                    }
                }
            },
            _sum: {
                amount: true
            }
        });

        const costs = await prisma.expense.aggregate({
            where: {
                propertyId: property.id,
                category: {
                    not: 'MANAGEMENT_FEE'
                },
                expenseDate: {
                    gte: start,
                    lt: end
                }
            },
            _sum: {
                amount: true
            }
        });

        const income = new Decimal(
            payments._sum.amount ?? 0
        );

        gross = gross.plus(income);

        expenses = expenses.plus(
            costs._sum.amount ?? 0
        );

        fees = fees.plus(
            income
                .times(settings?.managementFee ?? 10)
                .dividedBy(100)
                .toDecimalPlaces(
                    2,
                    Decimal.ROUND_HALF_UP
                )
        );
    }

    const net = gross.minus(expenses).minus(fees);
    const payable = Decimal.max(net, 0);

    check(
        'Gross income matches database',
        equalMoney(distribution.grossIncome, gross)
    );

    check(
        'Expenses match database',
        equalMoney(distribution.totalExpenses, expenses)
    );

    check(
        'Management fees match database',
        equalMoney(distribution.managementFee, fees)
    );

    check(
        'Distribution amount correct',
        equalMoney(distribution.netAmount, payable)
    );

    const stored = await prisma.distribution.findUnique({
        where: { id }
    });

    check(
        'Distribution saved in database',
        Boolean(stored)
    );

    result = await request(
        '/distributions/generate',
        'POST',
        tokens.admin,
        payload
    );

    check(
        'Pending distribution regeneration works',
        result.status === 200 &&
        result.data?.distribution?.id === id
    );

    check(
        'No duplicate monthly distributions',
        await prisma.distribution.count({
            where: {
                ownerId: owner.id,
                period: currentPeriod
            }
        }) === 1
    );

    result = await request(
        `/distributions/${id}/approve`,
        'PATCH',
        tokens.admin
    );

    check(
        'Current month approval blocked',
        result.status === 409
    );

    result = await request(
        `/distributions/${id}/pay`,
        'POST',
        tokens.admin,
        { confirmed: true }
    );

    check(
        'Unapproved payout blocked',
        result.status === 409
    );

    for (const role of ['admin', 'owner']) {
        result = await request(
            `/distributions/${id}`,
            'GET',
            tokens[role]
        );

        check(
            `${role} can view distribution`,
            result.status === 200 &&
            result.data?.id === id
        );

        result = await request(
            `/distributions?period=${currentPeriod}`,
            'GET',
            tokens[role]
        );

        check(
            `${role} can list distributions`,
            result.status === 200 &&
            result.data?.distributions?.some(
                item => item.id === id
            )
        );
    }

    for (const role of [
        'manager',
        'tenant',
        'contractor'
    ]) {
        result = await request(
            `/distributions/${id}`,
            'GET',
            tokens[role]
        );

        check(
            `${role} distribution access denied`,
            result.status === 403
        );
    }

    result = await request(
        '/distributions?status=INVALID',
        'GET',
        tokens.admin
    );

    check(
        'Invalid status filter rejected',
        result.status === 400
    );

    result = await request(
        '/distributions?page=1&limit=1',
        'GET',
        tokens.admin
    );

    check(
        'Distribution pagination working',
        result.status === 200 &&
        result.data?.distributions?.length <= 1
    );

    // Use a historical demo period for settlement tests.
    // Never settle the actual current-month distribution.

    const historicalPeriod = '2020-01';

    const existing = await prisma.distribution.findUnique({
        where: {
            ownerId_period: {
                ownerId: owner.id,
                period: historicalPeriod
            }
        }
    });

    if (existing) {
        throw new Error(
            'Historical test distribution already exists. Do not rerun without reviewing the fixture.'
        );
    }

    result = await request(
        '/distributions/generate',
        'POST',
        tokens.admin,
        {
            ownerId: owner.id,
            period: historicalPeriod
        }
    );

    check(
        'Historical distribution generated',
        result.status === 200
    );

    const historical = result.data?.distribution;

    if (!historical?.id) {
        throw new Error('Historical generation failed');
    }

    if (!equalMoney(historical.netAmount, 0)) {
        throw new Error(
            'Historical fixture is not zero. Settlement test stopped.'
        );
    }

    const historicalId = historical.id;

    check(
        'Historical fixture has zero payout',
        equalMoney(historical.netAmount, 0)
    );

    result = await request(
        `/distributions/${historicalId}/approve`,
        'PATCH',
        tokens.owner
    );

    check(
        'Owner approval denied',
        result.status === 403
    );

    result = await request(
        `/distributions/${historicalId}/approve`,
        'PATCH',
        tokens.admin
    );

    check(
        'Completed month approved',
        result.status === 200 &&
        result.data?.status === 'APPROVED'
    );

    result = await request(
        `/distributions/${historicalId}/approve`,
        'PATCH',
        tokens.admin
    );

    check(
        'Duplicate approval blocked',
        result.status === 409
    );

    result = await request(
        '/distributions/generate',
        'POST',
        tokens.admin,
        {
            ownerId: owner.id,
            period: historicalPeriod
        }
    );

    check(
        'Approved regeneration blocked',
        result.status === 409
    );

    result = await request(
        `/distributions/${historicalId}/pay`,
        'POST',
        tokens.admin,
        { confirmed: false }
    );

    check(
        'Invalid payout confirmation rejected',
        result.status === 400
    );

    result = await request(
        `/distributions/${historicalId}/pay`,
        'POST',
        tokens.owner,
        { confirmed: true }
    );

    check(
        'Owner payout confirmation denied',
        result.status === 403
    );

    result = await request(
        `/distributions/${historicalId}/pay`,
        'POST',
        tokens.admin,
        { confirmed: true }
    );

    check(
        'Manual zero-value settlement recorded',
        result.status === 200 &&
        result.data?.distribution?.status === 'PAID'
    );

    check(
        'Settlement timestamp recorded',
        Boolean(result.data?.distribution?.paidAt)
    );

    const paidAt = result.data?.distribution?.paidAt;

    result = await request(
        `/distributions/${historicalId}/pay`,
        'POST',
        tokens.admin,
        { confirmed: true }
    );

    check(
        'Repeated settlement is idempotent',
        result.status === 200 &&
        result.data?.alreadyPaid === true
    );

    check(
        'Original settlement timestamp preserved',
        result.data?.distribution?.paidAt === paidAt
    );

    result = await request(
        '/distributions/generate',
        'POST',
        tokens.admin,
        {
            ownerId: owner.id,
            period: historicalPeriod
        }
    );

    check(
        'Paid distribution regeneration blocked',
        result.status === 409
    );

    result = await request(
        '/financial-reports/generate',
        'POST',
        tokens.admin,
        {
            propertyId: properties[0].id,
            period: historicalPeriod
        }
    );

    check(
        'Paid-period report regeneration blocked',
        result.status === 409
    );

    for (const action of [
        'DISTRIBUTION_GENERATED',
        'DISTRIBUTION_APPROVED',
        'DISTRIBUTION_PAID'
    ]) {
        const audit = await prisma.auditLog.findFirst({
            where: {
                entityId: historicalId,
                action
            }
        });

        check(
            `Audit recorded: ${action}`,
            Boolean(audit)
        );
    }

    const paidAuditCount = await prisma.auditLog.count({
        where: {
            entityId: historicalId,
            action: 'DISTRIBUTION_PAID'
        }
    });

    check(
        'No duplicate settlement audit',
        paidAuditCount === 1
    );

    console.log('\nCURRENT OWNER DISTRIBUTION');

    console.table({
        owner: owner.name,
        period: currentPeriod,
        properties: properties.length,
        grossIncome: gross.toFixed(2),
        totalExpenses: expenses.toFixed(2),
        managementFee: fees.toFixed(2),
        netIncome: net.toFixed(2),
        distributableAmount: payable.toFixed(2),
        status: 'PENDING'
    });
}

try {
    await main();
} catch (error) {
    failed++;
    console.error('TEST ERROR:', error);
} finally {
    await prisma.$disconnect();

    console.log('\n===== DISTRIBUTION TEST RESULTS =====');

    console.table({
        passed,
        failed,
        total: passed + failed
    });

    if (failed === 0) {
        console.log('OWNER DISTRIBUTIONS VERIFIED');
    } else {
        process.exitCode = 1;
    }
}
