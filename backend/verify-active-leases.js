import prisma from './src/config/database.js';

try {
    const leases = await prisma.lease.findMany({
        where: {
            status: 'ACTIVE',
            tenant: {
                organization: {
                    slug: 'leaseloop-demo'
                }
            }
        },
        include: {
            unit: true,
            tenant: true
        }
    });

    console.log('\nACTIVE DEMO LEASES');

    console.table(leases.map(lease => ({
        leaseNumber: lease.leaseNumber,
        tenant: lease.tenant.firstName,
        unit: lease.unit.unitNumber,
        rent: String(lease.monthlyRent),
        status: lease.status,
        occupancy: lease.unit.status
    })));

    console.log(`TOTAL ACTIVE LEASES: ${leases.length}`);

    if (leases.length === 0) {
        process.exitCode = 1;
    }
} finally {
    await prisma.$disconnect();
}
