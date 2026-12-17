import prisma from '../../config/database.js';
import { success } from '../../utils/api.js';
import { ticketScope } from './maintenance.controller.js';

export async function getMaintenanceDashboard(req, res) {
    const where = ticketScope(req);

    const financialAccess = [
        'ADMIN',
        'MANAGER',
        'CONTRACTOR'
    ].includes(req.user.role);

    const [
        totalTickets,
        statusGroups,
        priorityGroups,
        categoryGroups,
        recentTickets,
        invoiceGroups
    ] = await prisma.$transaction([
        prisma.maintenanceTicket.count({ where }),

        prisma.maintenanceTicket.groupBy({
            by: ['status'],
            where,
            _count: { _all: true }
        }),

        prisma.maintenanceTicket.groupBy({
            by: ['priority'],
            where,
            _count: { _all: true }
        }),

        prisma.maintenanceTicket.groupBy({
            by: ['category'],
            where,
            _count: { _all: true }
        }),

        prisma.maintenanceTicket.findMany({
            where,
            take: 10,
            orderBy: { createdAt: 'desc' },
            select: {
                id: true,
                ticketNumber: true,
                title: true,
                category: true,
                priority: true,
                status: true,
                createdAt: true,
                resolvedAt: true,
                contractor: {
                    select: {
                        id: true,
                        name: true
                    }
                }
            }
        }),

        prisma.maintenanceInvoice.groupBy({
            by: ['status'],
            where: financialAccess
                ? { ticket: where }
                : { id: { in: [] } },
            _count: { _all: true },
            _sum: { amount: true }
        })
    ], {
        isolationLevel: 'RepeatableRead'
    });

    const byStatus = Object.fromEntries(
        [
            'OPEN',
            'ASSIGNED',
            'IN_PROGRESS',
            'ON_HOLD',
            'RESOLVED',
            'CLOSED',
            'CANCELLED'
        ].map(status => [status, 0])
    );

    for (const item of statusGroups) {
        byStatus[item.status] = item._count._all;
    }

    const byPriority = {
        LOW: 0,
        MEDIUM: 0,
        HIGH: 0,
        EMERGENCY: 0
    };

    for (const item of priorityGroups) {
        byPriority[item.priority] = item._count._all;
    }

    const activeTickets =
        byStatus.OPEN +
        byStatus.ASSIGNED +
        byStatus.IN_PROGRESS +
        byStatus.ON_HOLD;

    const completedTickets =
        byStatus.RESOLVED + byStatus.CLOSED;

    const financials = {};

    if (financialAccess) {
        for (const status of [
            'PENDING',
            'APPROVED',
            'REJECTED',
            'PAID'
        ]) {
            const group = invoiceGroups.find(
                item => item.status === status
            );

            financials[status] = {
                count: group?._count._all || 0,
                amount: group?._sum.amount?.toFixed(2) || '0.00'
            };
        }
    }

    return success(res, {
        summary: {
            totalTickets,
            activeTickets,
            completedTickets,
            cancelledTickets: byStatus.CANCELLED,
            completionRate: totalTickets
                ? Number(
                    (
                        completedTickets /
                        totalTickets * 100
                    ).toFixed(2)
                )
                : 0
        },

        byStatus,
        byPriority,

        byCategory: categoryGroups.map(item => ({
            category: item.category,
            count: item._count._all
        })),

        recentTickets,

        ...(financialAccess
            ? { financials }
            : {}),

        generatedAt: new Date().toISOString()
    });
}
