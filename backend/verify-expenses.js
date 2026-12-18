import prisma from './src/config/database.js';
import readline from 'node:readline/promises';
import Decimal from 'decimal.js';

const BASE = 'http://127.0.0.1:5001/api';

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

let passed = 0;
let failed = 0;

function check(condition, message) {
    if (condition) {
        passed++;
        console.log(`PASS: ${message}`);
    } else {
        failed++;
        console.error(`FAIL: ${message}`);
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
        ...(body !== undefined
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
        undefined,
        {
            email: `${role}@leaseloop.example`,
            password
        }
    );

    check(result.status === 200, `${role} authenticated`);

    if (result.status !== 200) {
        throw new Error(`Login failed for ${role}`);
    }

    return result.data.data.accessToken;
}

async function main() {
    const health = await request('/health');

    check(health.status === 200, 'Backend healthy');

    const password = process.env.DEMO_PASSWORD ||
        await rl.question('Enter demo password: ');

    const admin = await login('admin', password);
    const manager = await login('manager', password);
    const owner = await login('owner', password);
    const tenant = await login('tenant', password);
    const contractor = await login('contractor', password);

    const adminUser = await prisma.user.findUnique({
        where: { email: 'admin@leaseloop.example' }
    });

    const managerUser = await prisma.user.findUnique({
        where: { email: 'manager@leaseloop.example' }
    });

    const ownerUser = await prisma.user.findUnique({
        where: { email: 'owner@leaseloop.example' }
    });

    const organizationId = adminUser.organizationId;

    const property = await prisma.property.findFirst({
        where: {
            organizationId,
            isActive: true,
            managerId: managerUser.id,
            owner: { userId: ownerUser.id }
        }
    });

    if (!property) {
        throw new Error('Required demo property not found');
    }

    console.log(`Property: ${property.name}`);

    const expenseDate = new Date().toISOString();
    const period = expenseDate.slice(0, 7);

    const payload = {
        propertyId: property.id,
        category: 'UTILITIES',
        description: 'Synthetic utility expense test',
        amount: 85.50,
        expenseDate
    };

    for (const [role, token, expected] of [
        ['Unauthenticated', undefined, 401],
        ['Tenant', tenant, 403],
        ['Owner', owner, 403],
        ['Contractor', contractor, 403]
    ]) {
        const result = await request(
            '/expenses', 'POST', token, payload
        );

        check(
            result.status === expected,
            `${role} expense creation denied`
        );
    }

    for (const [changes, message] of [
        [{ amount: -100 }, 'Negative expense rejected'],
        [{ amount: 0 }, 'Zero expense rejected'],
        [{ amount: 12.345 }, 'Invalid precision rejected'],
        [{ category: 'INVALID' }, 'Invalid category rejected'],
        [{ category: 'MANAGEMENT_FEE' }, 'Manual fee rejected'],
        [{
            expenseDate: '2099-01-01T00:00:00Z'
        }, 'Future expense rejected']
    ]) {
        const result = await request(
            '/expenses',
            'POST',
            admin,
            { ...payload, ...changes }
        );

        check(result.status === 400, message);
    }

    let result = await request(
        '/expenses',
        'POST',
        admin,
        {
            ...payload,
            propertyId: '00000000-0000-4000-8000-000000000000'
        }
    );

    check(result.status === 404, 'Unknown property rejected');

    result = await request(
        '/expenses', 'POST', admin, payload
    );

    check(result.status === 201, 'Admin expense created');

    if (result.status !== 201) {
        throw new Error(JSON.stringify(result.data));
    }

    const expense = result.data.data;

    check(
        new Decimal(expense.amount).eq('85.50'),
        'Expense amount correct'
    );

    check(
        expense.propertyId === property.id,
        'Correct property linked'
    );

    check(
        expense.category === 'UTILITIES',
        'Correct expense category'
    );

    const stored = await prisma.expense.findUnique({
        where: { id: expense.id }
    });

    check(stored !== null, 'Expense saved in database');

    const audit = await prisma.auditLog.count({
        where: {
            organizationId,
            action: 'EXPENSE_CREATED',
            entityId: expense.id
        }
    });

    check(audit === 1, 'Expense audit log recorded');

    result = await request(
        '/expenses',
        'POST',
        manager,
        {
            ...payload,
            category: 'INSURANCE',
            description: 'Synthetic insurance expense test',
            amount: 45.25
        }
    );

    check(result.status === 201, 'Manager expense created');

    for (const [role, token] of [
        ['Admin', admin],
        ['Manager', manager],
        ['Owner', owner]
    ]) {
        result = await request(
            `/expenses/${expense.id}`, 'GET', token
        );

        check(
            result.status === 200,
            `${role} can view permitted expense`
        );
    }

    result = await request(
        `/expenses/${expense.id}`, 'GET', tenant
    );

    check(result.status === 403, 'Tenant details denied');

    result = await request('/expenses', 'GET', contractor);

    check(result.status === 403, 'Contractor list denied');

    result = await request('/expenses');

    check(result.status === 401, 'Unauthenticated list denied');

    result = await request(
        '/expenses?category=INVALID', 'GET', admin
    );

    check(result.status === 400, 'Invalid category filter rejected');

    result = await request(
        '/expenses?period=2026-13', 'GET', admin
    );

    check(result.status === 400, 'Invalid period rejected');

    result = await request(
        `/expenses?propertyId=${property.id}&category=UTILITIES&period=${period}`,
        'GET',
        admin
    );

    check(result.status === 200, 'Combined filters working');

    if (result.status !== 200) {
        throw new Error(JSON.stringify(result.data));
    }

    check(
        result.data.data.expenses.some(
            item => item.id === expense.id
        ),
        'Filtered list contains expense'
    );

    const [year, month] = period.split('-').map(Number);

    const aggregate = await prisma.expense.aggregate({
        where: {
            propertyId: property.id,
            category: 'UTILITIES',
            expenseDate: {
                gte: new Date(Date.UTC(year, month - 1, 1)),
                lt: new Date(Date.UTC(year, month, 1))
            }
        },
        _sum: { amount: true }
    });

    check(
        new Decimal(
            result.data.data.summary.totalAmount
        ).eq(String(aggregate._sum.amount ?? 0)),
        'Financial total matches database'
    );

    result = await request(
        '/expenses?limit=1&page=1', 'GET', admin
    );

    check(
        result.status === 200 &&
        result.data.data.expenses.length <= 1,
        'Pagination working'
    );

    for (const [role, token, scope] of [
        ['Owner', owner, {
            owner: { userId: ownerUser.id }
        }],
        ['Manager', manager, {
            managerId: managerUser.id
        }]
    ]) {
        result = await request(
            '/expenses?limit=100', 'GET', token
        );

        check(result.status === 200, `${role} expense list loaded`);

        const properties = await prisma.property.findMany({
            where: {
                organizationId,
                ...scope
            },
            select: { id: true }
        });

        const ids = new Set(properties.map(item => item.id));

        check(
            result.status === 200 &&
            result.data.data.expenses.every(
                item => ids.has(item.propertyId)
            ),
            `${role} property scope correct`
        );
    }

    const maintenanceExpense = await prisma.expense.findFirst({
        where: {
            property: { organizationId },
            category: 'MAINTENANCE',
            maintenanceInvoiceId: { not: null }
        }
    });

    check(
        maintenanceExpense !== null,
        'Maintenance expense exists'
    );

    if (maintenanceExpense) {
        result = await request(
            `/expenses/${maintenanceExpense.id}`,
            'GET',
            admin
        );

        check(
            result.status === 200,
            'Maintenance expense accessible'
        );

        check(
            result.status === 200 &&
            result.data.data.maintenanceInvoice?.status === 'PAID',
            'Paid contractor invoice linked'
        );
    }

    console.log('\nCREATED EXPENSE');

    console.table({
        property: property.name,
        category: expense.category,
        amount: expense.amount,
        period
    });
}

try {
    await main();
} catch (error) {
    failed++;
    console.error('TEST ERROR:', error);
} finally {
    console.log('\n===== EXPENSE TEST RESULTS =====');

    console.table({
        passed,
        failed,
        total: passed + failed
    });

    if (failed === 0) {
        console.log('EXPENSE MANAGEMENT VERIFIED');
    }

    rl.close();
    await prisma.$disconnect();

    process.exitCode = failed > 0 ? 1 : 0;
}
