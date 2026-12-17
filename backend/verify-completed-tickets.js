import prisma from './src/config/database.js';

try {
    const tickets = await prisma.maintenanceTicket.findMany({
        where: {
            status: 'CLOSED',
            contractorId: { not: null },
            tenant: {
                organization: {
                    slug: 'leaseloop-demo'
                }
            }
        },

        include: {
            contractor: true,
            invoices: true
        },

        orderBy: {
            createdAt: 'desc'
        }
    });

    console.table(tickets.map(ticket => ({
        id: ticket.id,
        title: ticket.title,
        status: ticket.status,
        contractor: ticket.contractor?.name,
        estimatedCost: String(ticket.estimatedCost),
        invoices: ticket.invoices.length
    })));

    console.log('Completed tickets:', tickets.length);

} catch (error) {
    console.error(error.message);
    process.exitCode = 1;

} finally {
    await prisma.$disconnect();
}
