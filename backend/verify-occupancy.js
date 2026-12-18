import prisma from './src/config/database.js';
import Decimal from 'decimal.js';
import { createInterface } from 'node:readline/promises';

const BASE = 'http://127.0.0.1:5001/api';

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

    const data = await response.json();

    return {
        status: response.status,
        data: data.data,
        body: data
    };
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

    let result = await request('/analytics/occupancy');

    check(
        'Unauthenticated access denied',
        result.status === 401
    );

    for (const role of ['tenant', 'contractor']) {
        result = await request(
            '/analytics/occupancy',
            'GET',
            tokens[role]
        );

        check(
            `${role} analytics access denied`,
            result.status === 403
        );
    }

    for (const role of ['admin', 'manager', 'owner']) {
        const user = await prisma.user.findUnique({
            where: {
                email: `${role}@leaseloop.example`
            }
        });

        const scope = {
            organizationId: user.organizationId,
            isActive: true
        };

        if (role === 'manager') {
            scope.managerId = user.id;
        }

        if (role === 'owner') {
            scope.owner = {
                userId: user.id,
                organizationId: user.organizationId
            };
        }

        const properties = await prisma.property.findMany({
            where: scope,
            include: {
                buildings: {
                    include: {
                        units: true
                    }
                }
            }
        });

        const buildings = properties.flatMap(
            property => property.buildings
        );

        const units = buildings.flatMap(
            building => building.units
        );

        const active = units.filter(
            unit => unit.status !== 'INACTIVE'
        );

        const occupied = units.filter(
            unit => unit.status === 'OCCUPIED'
        );

        const available = units.filter(
            unit => unit.status === 'AVAILABLE'
        );

        const maintenance = units.filter(
            unit => unit.status === 'MAINTENANCE'
        );

        const inactive = units.filter(
            unit => unit.status === 'INACTIVE'
        );

        function sumRent(items) {
            return items.reduce(
                (total, unit) => total.plus(
                    String(unit.monthlyRent)
                ),
                new Decimal(0)
            );
        }

        function percentage(count, total) {
            return total === 0
                ? '0.00'
                : new Decimal(count)
                    .div(total)
                    .times(100)
                    .toFixed(2, Decimal.ROUND_HALF_UP);
        }

        result = await request(
            '/analytics/occupancy',
            'GET',
            tokens[role]
        );

        check(
            `${role} analytics accessible`,
            result.status === 200
        );

        if (!result.data?.summary) {
            throw new Error(
                `Missing analytics response: ${role}`
            );
        }

        const summary = result.data.summary;

        const expected = {
            totalProperties: properties.length,
            totalBuildings: buildings.length,
            totalUnits: units.length,
            activeUnits: active.length,
            occupiedUnits: occupied.length,
            availableUnits: available.length,
            maintenanceUnits: maintenance.length,
            inactiveUnits: inactive.length,

            occupancyRate: percentage(
                occupied.length,
                active.length
            ),

            vacancyRate: percentage(
                available.length,
                active.length
            ),

            potentialMonthlyRent:
                sumRent(active).toFixed(2),

            occupiedMonthlyRent:
                sumRent(occupied).toFixed(2),

            availableMonthlyRent:
                sumRent(available).toFixed(2),

            unrealizedMonthlyRent:
                sumRent(active)
                    .minus(sumRent(occupied))
                    .toFixed(2)
        };

        for (const [field, value] of Object.entries(expected)) {
            check(
                `${role}: ${field} matches database`,
                summary[field] === value
            );
        }

        const expectedIds = properties
            .map(property => property.id)
            .sort();

        const actualIds = result.data.properties
            .map(property => property.propertyId)
            .sort();

        check(
            `${role}: property scope correct`,
            JSON.stringify(expectedIds) ===
            JSON.stringify(actualIds)
        );

        check(
            `${role}: snapshot measurement correct`,
            result.data.measurement === 'CURRENT_SNAPSHOT'
        );

        check(
            `${role}: property unit totals reconcile`,
            result.data.properties.reduce(
                (total, property) =>
                    total + property.totalUnits,
                0
            ) === summary.totalUnits
        );

        console.log(
            `\n${role.toUpperCase()} PORTFOLIO ANALYTICS`
        );

        console.table(summary);

        console.table(
            result.data.properties.map(property => ({
                property: property.propertyName,
                units: property.totalUnits,
                occupied: property.occupiedUnits,
                available: property.availableUnits,
                occupancy: property.occupancyRate + '%',
                potentialRent: property.potentialMonthlyRent
            }))
        );
    }
}

try {
    await main();
} catch (error) {
    failed++;
    console.error('TEST ERROR:', error);
} finally {
    await prisma.$disconnect();

    console.log('\n===== OCCUPANCY ANALYTICS TEST RESULTS =====');

    console.table({
        passed,
        failed,
        total: passed + failed
    });

    if (failed === 0) {
        console.log('OCCUPANCY ANALYTICS VERIFIED');
    } else {
        process.exitCode = 1;
    }
}
