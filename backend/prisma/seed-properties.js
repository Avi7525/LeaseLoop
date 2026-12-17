import 'dotenv/config';
import prisma from '../src/config/database.js';

if (process.env.NODE_ENV !== 'development') {
    throw new Error('Development seed only');
}

try {
    const organization = await prisma.organization.findUniqueOrThrow({
        where: { slug: 'leaseloop-demo' }
    });

    const owner = await prisma.owner.findFirstOrThrow({
        where: {
            organizationId: organization.id,
            email: 'owner@leaseloop.example'
        }
    });

    const manager = await prisma.user.findUniqueOrThrow({
        where: { email: 'manager@leaseloop.example' }
    });

    if (manager.organizationId !== organization.id) {
        throw new Error('Manager organization mismatch');
    }

    const properties = [
        {
            name: 'Sunrise Residential Apartments',
            address: '120 Demo Avenue',
            city: 'Austin',
            state: 'Texas',
            postalCode: '78701'
        },
        {
            name: 'Green Valley Residences',
            address: '250 Demo Boulevard',
            city: 'Dallas',
            state: 'Texas',
            postalCode: '75201'
        }
    ];

    for (const item of properties) {
        let property = await prisma.property.findFirst({
            where: {
                organizationId: organization.id,
                name: item.name
            }
        });

        if (!property) {
            property = await prisma.property.create({
                data: {
                    ...item,
                    organizationId: organization.id,
                    ownerId: owner.id,
                    managerId: manager.id,
                    propertyType: 'APARTMENT',
                    country: 'US'
                }
            });
        }

        for (const buildingName of ['Building A', 'Building B']) {
            const building = await prisma.building.upsert({
                where: {
                    propertyId_name: {
                        propertyId: property.id,
                        name: buildingName
                    }
                },
                update: {},
                create: {
                    propertyId: property.id,
                    name: buildingName,
                    floors: 5
                }
            });

            for (let i = 1; i <= 10; i++) {
                const unitNumber = String(100 + i);
                const bedrooms = (i % 3) + 1;
                const rent = 850 + bedrooms * 350;

                await prisma.unit.upsert({
                    where: {
                        buildingId_unitNumber: {
                            buildingId: building.id,
                            unitNumber
                        }
                    },
                    update: {},
                    create: {
                        buildingId: building.id,
                        unitNumber,
                        bedrooms,
                        bathrooms: bedrooms > 1 ? 2 : 1,
                        squareFeet: 450 + bedrooms * 250,
                        monthlyRent: rent,
                        deposit: rent,
                        status: 'AVAILABLE'
                    }
                });
            }
        }
    }

    const propertyCount = await prisma.property.count({
        where: { organizationId: organization.id }
    });

    const buildingCount = await prisma.building.count({
        where: {
            property: { organizationId: organization.id }
        }
    });

    const unitCount = await prisma.unit.count({
        where: {
            building: {
                property: { organizationId: organization.id }
            }
        }
    });

    console.log('PROPERTY DEMO SEED COMPLETED');

    console.table({
        properties: propertyCount,
        buildings: buildingCount,
        units: unitCount
    });

} catch (error) {
    console.error('SEED FAILED:', error.message);
    process.exitCode = 1;
} finally {
    await prisma.$disconnect();
}
