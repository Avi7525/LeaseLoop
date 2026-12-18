import { createHash } from 'node:crypto';
import prisma from '../../config/database.js';

const DAY = 86400000;

export function eventId(organizationId, userId, key) {
    const hex = createHash('sha256')
        .update(JSON.stringify([organizationId, userId, key]))
        .digest('hex');

    return [
        hex.slice(0, 8),
        hex.slice(8, 12),
        '4' + hex.slice(13, 16),
        '8' + hex.slice(17, 20),
        hex.slice(20, 32)
    ].join('-');
}

export function rentReminderState(invoice, now = new Date()) {
    if (![
        'UNPAID',
        'PENDING',
        'PARTIAL',
        'PARTIALLY_PAID',
        'OVERDUE',
        'ISSUED'
    ].includes(invoice.status)) {
        return null;
    }

    const due = new Date(invoice.dueDate).getTime();

    if (!Number.isFinite(due)) return null;

    if (due < now.getTime()) return 'PAST_DUE';

    if (due <= now.getTime() + 7 * DAY) return 'DUE_SOON';

    return null;
}

export async function notifyOnce(db, {
    organizationId,
    userId,
    key,
    title,
    message,
    type
}) {
    if (!organizationId || !userId) return 0;

    const user = await db.user.findFirst({
        where: {
            id: userId,
            organizationId,
            isActive: true
        },
        select: { id: true }
    });

    if (!user) return 0;

    const result = await db.notification.createMany({
        data: [{
            id: eventId(organizationId, userId, key),
            userId,
            title,
            message,
            type,
            isRead: false
        }],
        skipDuplicates: true
    });

    return result.count;
}

async function* scan(model, options = {}) {
    let cursor;

    while (true) {
        const rows = await model.findMany({
            ...options,
            orderBy: { id: 'asc' },
            take: 200,
            ...(cursor ? {
                cursor: { id: cursor },
                skip: 1
            } : {})
        });

        for (const row of rows) yield row;

        if (rows.length < 200) break;

        cursor = rows.at(-1).id;
    }
}

export async function runBusinessNotifications(
    db = prisma,
    now = new Date()
) {
    let created = 0;

    const settings = await db.organizationSetting.findMany();

    const renewalDays = new Map(
        settings.map(item => [
            item.organizationId,
            item.renewalNoticeDays
        ])
    );

    for await (const lease of scan(db.lease, {
        where: {
            status: { in: ['ACTIVE', 'EXPIRING'] }
        },
        include: { tenant: true }
    })) {
        const tenant = lease.tenant;
        const remaining = new Date(lease.endDate) - now;
        const days = renewalDays.get(tenant.organizationId) ?? 60;

        if (remaining < 0 || remaining > days * DAY) continue;

        created += await notifyOnce(db, {
            organizationId: tenant.organizationId,
            userId: tenant.userId,
            key: `lease:${lease.id}:expiry`,
            title: 'Lease renewal reminder',
            message: 'Your lease is approaching its end date. Review your renewal options.',
            type: 'RENEWAL'
        });
    }

    for await (const invoice of scan(db.invoice, {
        where: {
            dueDate: { lte: new Date(now.getTime() + 7 * DAY) }
        },
        include: {
            lease: {
                include: { tenant: true }
            }
        }
    })) {
        const state = rentReminderState(invoice, now);

        if (!state) continue;

        const tenant = invoice.lease.tenant;

        created += await notifyOnce(db, {
            organizationId: tenant.organizationId,
            userId: tenant.userId,
            key: `rent:${invoice.id}:${state}`,
            title: state === 'PAST_DUE'
                ? 'Rent payment reminder'
                : 'Rent payment due soon',
            message: 'Please review your rent invoice and outstanding balance.',
            type: 'RENT'
        });
    }

    for await (const payment of scan(db.payment, {
        include: {
            invoice: {
                include: {
                    lease: {
                        include: { tenant: true }
                    }
                }
            }
        }
    })) {
        if (!['SUCCEEDED', 'SUCCESS', 'COMPLETED'].includes(payment.status)) {
            continue;
        }

        const date = new Date(payment.paidAt ?? payment.createdAt);

        if (!(date >= new Date(now.getTime() - 30 * DAY))) continue;

        const tenant = payment.invoice?.lease?.tenant;

        if (!tenant) continue;

        created += await notifyOnce(db, {
            organizationId: tenant.organizationId,
            userId: tenant.userId,
            key: `payment:${payment.id}:success`,
            title: 'Payment recorded',
            message: 'Your successful payment has been recorded. Review your payment history.',
            type: 'PAYMENT'
        });
    }

    for await (const ticket of scan(db.maintenanceTicket, {
        include: {
            tenant: true,
            contractor: true
        }
    })) {
        const tenant = ticket.tenant;

        if (!tenant) continue;

        const date = new Date(ticket.updatedAt ?? ticket.createdAt);

        if (!(date >= new Date(now.getTime() - 30 * DAY))) continue;

        if ([
            'ASSIGNED',
            'IN_PROGRESS',
            'ON_HOLD',
            'RESOLVED',
            'CLOSED',
            'CANCELLED'
        ].includes(ticket.status)) {
            created += await notifyOnce(db, {
                organizationId: tenant.organizationId,
                userId: tenant.userId,
                key: `maintenance:${ticket.id}:${ticket.status}`,
                title: 'Maintenance request updated',
                message: `${ticket.title}: ${ticket.status.replaceAll('_', ' ')}`,
                type: 'MAINTENANCE'
            });
        }

        if (ticket.contractor?.userId &&
            ['ASSIGNED', 'IN_PROGRESS', 'ON_HOLD'].includes(ticket.status)) {
            created += await notifyOnce(db, {
                organizationId: tenant.organizationId,
                userId: ticket.contractor.userId,
                key: `maintenance:${ticket.id}:assignment:${ticket.contractorId}`,
                title: 'Maintenance work assigned',
                message: 'A maintenance request is assigned to you.',
                type: 'MAINTENANCE'
            });
        }
    }

    for await (const distribution of scan(db.distribution, {
        where: {
            status: { in: ['APPROVED', 'PAID'] }
        },
        include: { owner: true }
    })) {
        created += await notifyOnce(db, {
            organizationId: distribution.owner.organizationId,
            userId: distribution.owner.userId,
            key: `distribution:${distribution.id}:${distribution.status}`,
            title: `Owner distribution ${distribution.status.toLowerCase()}`,
            message: `Your distribution for ${distribution.period} has been ${distribution.status.toLowerCase()}.`,
            type: 'DISTRIBUTION'
        });
    }

    return { created };
}
