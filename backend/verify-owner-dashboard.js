import prisma from './src/config/database.js';
import Decimal from 'decimal.js';

import { createInterface } from 'node:readline/promises';

const BASE = 'http://127.0.0.1:5001/api';
const period = new Date().toISOString().slice(0, 7);

let passed = 0;
let failed = 0;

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
        body: result
    };
}

function money(value) {
    return new Decimal(value ?? 0)
        .toFixed(2, Decimal.ROUND_HALF_UP);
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

    const tokens = {};

    for (const role of [
        'admin',
        'manager',
        'owner',
        'tenant',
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

        tokens[role] = result.data?.accessToken;

        check(
            `${role} authenticated`,
            result.status === 200 &&
            Boolean(tokens[role])
        );

        if (!tokens[role]) {
            throw new Error(`Login failed: ${role}`);
        }
    }

    const endpoint = '/dashboard/owner';

    let result = await request(endpoint);

    check(
        'Unauthenticated access denied',
        result.status === 401
    );

    for (const role of [
        'admin',
        'manager',
        'tenant',
        'contractor'
    ]) {
        result = await request(
            endpoint,
            'GET',
            tokens[role]
        );

        check(
            `${role} owner dashboard access denied`,
            result.status === 403
        );
    }

    result = await request(
        endpoint,
        'GET',
        tokens.owner
    );

    check(
        'Owner dashboard accessible',
        result.status === 200
    );

    const dashboard = result.data;

    if (!dashboard?.portfolio || !dashboard?.financials) {
        throw new Error('Dashboard response incomplete');
    }

    const user = await prisma.user.findUnique({
        where: {
            email: 'owner@leaseloop.example'
        }
    });

    const owner = await prisma.owner.findFirst({
        where: {
            userId: user.id,
            organizationId: user.organizationId
        }
    });

    check(
        'Correct owner profile',
        dashboard.owner.id === owner.id
    );

    check(
        'Correct owner name',
        dashboard.owner.name === owner.name
    );

    check(
        'Default period is current month',
        dashboard.period === period
    );

    const properties = await prisma.property.findMany({
        where: {
            organizationId: user.organizationId,
            ownerId: owner.id
        },
        include: {
            buildings: {
                include: {
                    units: true
                }
            }
        }
    });

    const activeProperties = properties.filter(
        property => property.isActive
    );

    const buildings = activeProperties.flatMap(
        property => property.buildings
    );

    const units = buildings.flatMap(
        building => building.units
    );

    const activeUnits = units.filter(
        unit => unit.status !== 'INACTIVE'
    );

    const occupiedUnits = units.filter(
        unit => unit.status === 'OCCUPIED'
    );

    const availableUnits = units.filter(
        unit => unit.status === 'AVAILABLE'
    );

    check(
        'Property count matches database',
        dashboard.portfolio.totalProperties ===
            activeProperties.length
    );

    check(
        'Building count matches database',
        dashboard.portfolio.totalBuildings ===
            buildings.length
    );

    check(
        'Unit count matches database',
        dashboard.portfolio.totalUnits === units.length
    );

    check(
        'Active unit count correct',
        dashboard.portfolio.activeUnits ===
            activeUnits.length
    );

    check(
        'Occupied unit count correct',
        dashboard.portfolio.occupiedUnits ===
            occupiedUnits.length
    );

    check(
        'Available unit count correct',
        dashboard.portfolio.availableUnits ===
            availableUnits.length
    );

    const expectedOccupancy = activeUnits.length
        ? new Decimal(occupiedUnits.length)
            .div(activeUnits.length)
            .times(100)
            .toFixed(2, Decimal.ROUND_HALF_UP)
        : '0.00';

    check(
        'Occupancy rate correct',
        dashboard.portfolio.occupancyRate ===
            expectedOccupancy
    );

    const propertyIds = properties.map(
        property => property.id
    );

    const activePropertyIds = activeProperties.map(
        property => property.id
    );

    check(
        'Dashboard property scope correct',
        JSON.stringify(
            dashboard.properties
                .map(property => property.propertyId)
                .sort()
        ) === JSON.stringify(activePropertyIds.sort())
    );

    const start = new Date(`${period}-01T00:00:00.000Z`);

    const end = new Date(start);
    end.setUTCMonth(end.getUTCMonth() + 1);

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
                            propertyId: {
                                in: propertyIds
                            }
                        }
                    }
                }
            }
        },
        _sum: {
            amount: true
        }
    });

    const expenses = await prisma.expense.aggregate({
        where: {
            propertyId: {
                in: propertyIds
            },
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

    check(
        'Gross income matches successful payments',
        dashboard.financials.grossIncome ===
            money(payments._sum.amount)
    );

    check(
        'Operating expenses match database',
        dashboard.financials.totalExpenses ===
            money(expenses._sum.amount)
    );

    const settings = await prisma.organizationSetting.findUnique({
        where: {
            organizationId: user.organizationId
        }
    });

    let expectedFee = new Decimal(0);

    for (const property of properties) {
        const collected = await prisma.payment.aggregate({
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

        const fee = new Decimal(
            collected._sum.amount ?? 0
        )
            .times(settings?.managementFee ?? 10)
            .div(100)
            .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

        expectedFee = expectedFee.plus(fee);
    }

    check(
        'Management fee correct',
        dashboard.financials.managementFee ===
            money(expectedFee)
    );

    const expectedNet = new Decimal(
        payments._sum.amount ?? 0
    )
        .minus(expenses._sum.amount ?? 0)
        .minus(expectedFee);

    check(
        'Net income correct',
        dashboard.financials.netIncome ===
            money(expectedNet)
    );

    check(
        'Distributable amount correct',
        dashboard.financials.netAmount ===
            money(Decimal.max(expectedNet, 0))
    );

    check(
        'Financial property count correct',
        dashboard.financials.propertyCount ===
            properties.length
    );

    const distribution = await prisma.distribution.findUnique({
        where: {
            ownerId_period: {
                ownerId: owner.id,
                period
            }
        }
    });

    check(
        'Recorded distribution matches database',
        distribution
            ? dashboard.distribution?.id === distribution.id
            : dashboard.distribution === null
    );

    check(
        'Distribution status correct',
        distribution
            ? dashboard.distribution?.status === distribution.status
            : dashboard.distribution === null
    );

    check(
        'Distribution amount correct',
        distribution
            ? money(dashboard.distribution?.netAmount) ===
                money(distribution.netAmount)
            : dashboard.distribution === null
    );

    check(
        'Recent distributions limited to six',
        dashboard.recentDistributions.length <= 6
    );

    check(
        'Recent distributions belong to owner',
        dashboard.recentDistributions.every(
            item => item.ownerId === owner.id
        )
    );

    check(
        'Recent reports limited to six',
        dashboard.recentReports.length <= 6
    );

    check(
        'Recent reports belong to owner properties',
        dashboard.recentReports.every(
            report => propertyIds.includes(report.property.id)
        )
    );

    check(
        'Report download paths correct',
        dashboard.recentReports.every(
            report => report.downloadPath ===
                `/api/financial-reports/${report.id}/pdf`
        )
    );

    check(
        'Cash accounting metadata correct',
        dashboard.metadata.accountingBasis === 'CASH'
    );

    check(
        'Occupancy snapshot metadata correct',
        dashboard.metadata.occupancyMeasurement ===
            'CURRENT_SNAPSHOT'
    );

    check(
        'Manual payout metadata correct',
        dashboard.metadata.payoutMethod === 'MANUAL'
    );

    result = await request(
        `${endpoint}?period=${period}`,
        'GET',
        tokens.owner
    );

    check(
        'Explicit current period supported',
        result.status === 200 &&
        result.data?.period === period
    );

    result = await request(
        `${endpoint}?period=2020-01`,
        'GET',
        tokens.owner
    );

    check(
        'Historical reporting period supported',
        result.status === 200 &&
        result.data?.period === '2020-01'
    );

    for (const invalid of [
        'invalid',
        '2026-13',
        '2026-00',
        '2026',
        '9999-12'
    ]) {
        result = await request(
            `${endpoint}?period=${invalid}`,
            'GET',
            tokens.owner
        );

        check(
            `Invalid or future period rejected: ${invalid}`,
            result.status === 400
        );
    }

    result = await request(
        `${endpoint}?period=2026-01&period=2026-02`,
        'GET',
        tokens.owner
    );

    check(
        'Multiple period values rejected',
        result.status === 400
    );

    result = await request(
        endpoint,
        'GET',
        'invalid-token'
    );

    check(
        'Invalid token rejected',
        result.status === 401
    );

    console.log('\nOWNER DASHBOARD SUMMARY');

    console.table({
        owner: dashboard.owner.name,
        period: dashboard.period,
        properties: dashboard.portfolio.totalProperties,
        buildings: dashboard.portfolio.totalBuildings,
        units: dashboard.portfolio.totalUnits,
        occupied: dashboard.portfolio.occupiedUnits,
        available: dashboard.portfolio.availableUnits,
        occupancyRate: dashboard.portfolio.occupancyRate,
        grossIncome: dashboard.financials.grossIncome,
        expenses: dashboard.financials.totalExpenses,
        managementFee: dashboard.financials.managementFee,
        netIncome: dashboard.financials.netIncome,
        distributableAmount: dashboard.financials.netAmount,
        distributionStatus:
            dashboard.distribution?.status ?? 'NOT_GENERATED',
        recentReports: dashboard.recentReports.length
    });
}

try {
    await main();
} catch (error) {
    failed++;
    console.error('TEST ERROR:', error);
} finally {
    await prisma.$disconnect();

    console.log('\n===== OWNER DASHBOARD TEST RESULTS =====');

    console.table({
        passed,
        failed,
        total: passed + failed
    });

    if (failed === 0) {
        console.log('OWNER DASHBOARD API VERIFIED');
    } else {
        process.exitCode = 1;
    }
}
