import Decimal from 'decimal.js';

import {
    money,
    calculateOccupancyRate
} from '../financials/financial.utils.js';

export function summarizeUnits(units = []) {
    const summary = {
        totalUnits: units.length,
        activeUnits: 0,
        occupiedUnits: 0,
        availableUnits: 0,
        maintenanceUnits: 0,
        inactiveUnits: 0
    };

    let potentialMonthlyRent = new Decimal(0);
    let occupiedMonthlyRent = new Decimal(0);
    let availableMonthlyRent = new Decimal(0);

    for (const unit of units) {
        const rent = money(unit.monthlyRent ?? 0);

        if (unit.status === 'INACTIVE') {
            summary.inactiveUnits++;
            continue;
        }

        summary.activeUnits++;

        potentialMonthlyRent =
            potentialMonthlyRent.plus(rent);

        switch (unit.status) {
            case 'OCCUPIED':
                summary.occupiedUnits++;

                occupiedMonthlyRent =
                    occupiedMonthlyRent.plus(rent);

                break;

            case 'AVAILABLE':
                summary.availableUnits++;

                availableMonthlyRent =
                    availableMonthlyRent.plus(rent);

                break;

            case 'MAINTENANCE':
                summary.maintenanceUnits++;
                break;
        }
    }

    return {
        ...summary,

        occupancyRate: calculateOccupancyRate(
            summary.occupiedUnits,
            summary.activeUnits
        ),

        vacancyRate: calculateOccupancyRate(
            summary.availableUnits,
            summary.activeUnits
        ),

        potentialMonthlyRent:
            potentialMonthlyRent.toFixed(2),

        occupiedMonthlyRent:
            occupiedMonthlyRent.toFixed(2),

        availableMonthlyRent:
            availableMonthlyRent.toFixed(2),

        unrealizedMonthlyRent:
            potentialMonthlyRent
                .minus(occupiedMonthlyRent)
                .toFixed(2)
    };
}

export async function buildPortfolioAnalytics(tx, scope) {
    const properties = await tx.property.findMany({
        where: scope,

        select: {
            id: true,
            name: true,
            city: true,
            state: true,
            isActive: true,

            owner: {
                select: {
                    id: true,
                    name: true
                }
            },

            buildings: {
                select: {
                    id: true,
                    name: true,

                    units: {
                        select: {
                            id: true,
                            status: true,
                            monthlyRent: true
                        }
                    }
                }
            }
        },

        orderBy: {
            name: 'asc'
        }
    });

    const allUnits = [];

    let totalBuildings = 0;

    const propertyAnalytics = properties.map(property => {
        const units = property.buildings.flatMap(
            building => building.units
        );

        allUnits.push(...units);

        totalBuildings += property.buildings.length;

        return {
            propertyId: property.id,
            propertyName: property.name,
            city: property.city,
            state: property.state,
            isActive: property.isActive,
            owner: property.owner,

            totalBuildings:
                property.buildings.length,

            ...summarizeUnits(units)
        };
    });

    return {
        measurement: 'CURRENT_SNAPSHOT',

        generatedAt: new Date().toISOString(),

        summary: {
            totalProperties: properties.length,
            totalBuildings,

            ...summarizeUnits(allUnits)
        },

        properties: propertyAnalytics
    };
}
