import prisma from './src/config/database.js';
import Decimal from 'decimal.js';
import { createInterface } from 'node:readline/promises';
import { randomUUID } from 'node:crypto';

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

    check(`${role} authenticated`,
        result.status === 200 && Boolean(token));

    if (!token) {
        throw new Error(`Login failed for ${role}`);
    }

    tokens[role] = token;
}

async function main() {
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
        }
    });

    const manager = await prisma.user.findUnique({
        where: {
            email: 'manager@leaseloop.example'
        }
    });

    const owner = await prisma.user.findUnique({
        where: {
            email: 'owner@leaseloop.example'
        }
    });

    const property = await prisma.property.findFirst({
        where: {
            organizationId: admin.organizationId,
            managerId: manager.id,
            isActive: true,
            owner: {
                userId: owner.id
            }
        }
    });

    if (!property) {
        throw new Error('Demo property not found');
    }

    const period = new Date().toISOString().slice(0, 7);

    const start = new Date(`${period}-01T00:00:00.000Z`);
    const end = new Date(start);

    end.setUTCMonth(end.getUTCMonth() + 1);

    const payload = {
        propertyId: property.id,
        period
    };

    console.log(`Property: ${property.name}`);
    console.log(`Reporting period: ${period}`);

    let result;

    result = await request(
        '/financial-reports/generate',
        'POST',
        null,
        payload
    );

    check('Unauthenticated generation denied',
        result.status === 401);

    for (const role of ['owner', 'tenant', 'contractor']) {
        result = await request(
            '/financial-reports/generate',
            'POST',
            tokens[role],
            payload
        );

        check(`${role} generation denied`,
            result.status === 403);
    }

    for (const invalidPeriod of [
        'invalid',
        '2026-13',
        '2099-01'
    ]) {
        result = await request(
            '/financial-reports/generate',
            'POST',
            tokens.admin,
            {
                ...payload,
                period: invalidPeriod
            }
        );

        check(`Invalid period rejected: ${invalidPeriod}`,
            result.status === 400);
    }

    result = await request(
        '/financial-reports/generate',
        'POST',
        tokens.admin,
        {
            ...payload,
            propertyId: randomUUID()
        }
    );

    check('Unknown property rejected',
        result.status === 404);

    result = await request(
        '/financial-reports/generate',
        'POST',
        tokens.admin,
        payload
    );

    check('Admin generated financial report',
        result.status === 200);

    if (!result.data?.id) {
        console.error(result.body);
        throw new Error('Report generation failed');
    }

    const report = result.data;
    const reportId = report.id;
    const details = report.reportData;

    check('Correct property linked',
        report.propertyId === property.id);

    check('Correct owner linked',
        report.ownerId === property.ownerId);

    check('Correct reporting period',
        report.period === period);

    check('Cash accounting basis',
        details.accountingBasis === 'CASH');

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
        },
        _count: {
            _all: true
        }
    });

    const expenses = await prisma.expense.aggregate({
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

    const settings = await prisma.organizationSetting.findUnique({
        where: {
            organizationId: admin.organizationId
        }
    });

    const gross = new Decimal(
        payments._sum.amount ?? 0
    );

    const operatingExpenses = new Decimal(
        expenses._sum.amount ?? 0
    );

    const fee = gross
        .times(settings?.managementFee ?? 10)
        .dividedBy(100)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

    const net = gross
        .minus(operatingExpenses)
        .minus(fee);

    check('Gross income matches database',
        equalMoney(report.totalIncome, gross));

    check('Expenses match database',
        equalMoney(report.totalExpenses, operatingExpenses));

    check('Management fee correct',
        equalMoney(details.managementFee, fee));

    check('Net income correct',
        equalMoney(report.netIncome, net));

    check('Distributable amount correct',
        equalMoney(
            details.distributableAmount,
            Decimal.max(net, 0)
        ));

    check('Payment count correct',
        details.paymentCount === payments._count._all);

    const expenseBreakdownTotal =
        details.expenseBreakdown.reduce(
            (total, item) => total.plus(item.amount),
            new Decimal(0)
        );

    check('Expense breakdown total correct',
        equalMoney(expenseBreakdownTotal, operatingExpenses));

    const totalUnits = await prisma.unit.count({
        where: {
            building: {
                propertyId: property.id
            },
            status: {
                not: 'INACTIVE'
            }
        }
    });

    const occupiedUnits = await prisma.unit.count({
        where: {
            building: {
                propertyId: property.id
            },
            status: 'OCCUPIED'
        }
    });

    const occupancy = totalUnits === 0
        ? new Decimal(0)
        : new Decimal(occupiedUnits)
            .times(100)
            .dividedBy(totalUnits)
            .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

    check('Total units correct',
        details.occupancy.totalUnits === totalUnits);

    check('Occupied units correct',
        details.occupancy.occupiedUnits === occupiedUnits);

    check('Occupancy rate correct',
        equalMoney(report.occupancyRate, occupancy));

    check('Occupancy snapshot labelled',
        details.occupancy.measurement === 'CURRENT_SNAPSHOT');

    const stored = await prisma.financialReport.findUnique({
        where: {
            id: reportId
        }
    });

    check('Financial report saved in database',
        Boolean(stored));

    const audit = await prisma.auditLog.findFirst({
        where: {
            entityId: reportId,
            action: 'FINANCIAL_REPORT_GENERATED'
        }
    });

    check('Financial report audit log recorded',
        Boolean(audit));

    result = await request(
        '/financial-reports/generate',
        'POST',
        tokens.manager,
        payload
    );

    check('Manager generated assigned property report',
        result.status === 200);

    check('Regeneration preserves report ID',
        result.data?.id === reportId);

    const reportCount = await prisma.financialReport.count({
        where: {
            propertyId: property.id,
            period
        }
    });

    check('No duplicate monthly reports',
        reportCount === 1);

    for (const role of ['admin', 'manager', 'owner']) {
        result = await request(
            `/financial-reports/${reportId}`,
            'GET',
            tokens[role]
        );

        check(`${role} can view permitted report`,
            result.status === 200 &&
            result.data?.id === reportId);

        result = await request(
            `/financial-reports?propertyId=${property.id}&period=${period}`,
            'GET',
            tokens[role]
        );

        check(`${role} can list filtered reports`,
            result.status === 200 &&
            result.data?.reports?.some(
                item => item.id === reportId
            ));
    }

    for (const role of ['tenant', 'contractor']) {
        result = await request(
            `/financial-reports/${reportId}`,
            'GET',
            tokens[role]
        );

        check(`${role} report access denied`,
            result.status === 403);
    }

    result = await request(
        '/financial-reports',
        'GET'
    );

    check('Unauthenticated list denied',
        result.status === 401);

    result = await request(
        '/financial-reports?period=invalid',
        'GET',
        tokens.admin
    );

    check('Invalid period filter rejected',
        result.status === 400);

    result = await request(
        '/financial-reports?page=1&limit=1',
        'GET',
        tokens.admin
    );

    check('Report pagination working',
        result.status === 200 &&
        result.data?.reports?.length <= 1 &&
        result.data?.pagination?.limit === 1);

    result = await request(
        `/financial-reports/${randomUUID()}`,
        'GET',
        tokens.admin
    );

    check('Unknown report rejected',
        result.status === 404);

    console.log('\nMONTHLY FINANCIAL STATEMENT');

    console.table({
        property: property.name,
        period,
        grossIncome: gross.toFixed(2),
        operatingExpenses: operatingExpenses.toFixed(2),
        managementFee: fee.toFixed(2),
        netIncome: net.toFixed(2),
        distributableAmount: Decimal.max(net, 0).toFixed(2),
        totalUnits,
        occupiedUnits,
        occupancyRate: `${occupancy.toFixed(2)}%`
    });
}

try {
    await main();
} catch (error) {
    failed++;
    console.error('TEST ERROR:', error);
} finally {
    await prisma.$disconnect();

    console.log('\n===== FINANCIAL REPORT TEST RESULTS =====');

    console.table({
        passed,
        failed,
        total: passed + failed
    });

    if (failed === 0) {
        console.log('FINANCIAL REPORTING VERIFIED');
    } else {
        process.exitCode = 1;
    }
}
