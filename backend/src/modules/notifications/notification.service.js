import {
    normalizeNotification,
    uniqueRecipients
} from './notification.utils.js';

export async function createNotifications(
    tx,
    {
        organizationId,
        userIds = [],
        title,
        message,
        type
    }
) {
    if (
        typeof organizationId !== 'string' ||
        !organizationId.trim()
    ) {
        throw new TypeError('Organization ID is required');
    }

    const notification = normalizeNotification({
        title,
        message,
        type
    });

    const recipients = uniqueRecipients(userIds);

    if (recipients.length === 0) {
        return { count: 0 };
    }

    const users = await tx.user.findMany({
        where: {
            id: { in: recipients },
            organizationId,
            isActive: true,
            organization: {
                isActive: true
            }
        },
        select: {
            id: true
        }
    });

    if (users.length === 0) {
        return { count: 0 };
    }

    return tx.notification.createMany({
        data: users.map(user => ({
            userId: user.id,
            ...notification,
            isRead: false
        }))
    });
}

export async function notifyUser(
    tx,
    {
        organizationId,
        userId,
        title,
        message,
        type
    }
) {
    return createNotifications(tx, {
        organizationId,
        userIds: [userId],
        title,
        message,
        type
    });
}

export async function notifyOrganizationAdmins(
    tx,
    {
        organizationId,
        title,
        message,
        type
    }
) {
    const users = await tx.user.findMany({
        where: {
            organizationId,
            role: 'ADMIN',
            isActive: true
        },
        select: {
            id: true
        }
    });

    return createNotifications(tx, {
        organizationId,
        userIds: users.map(user => user.id),
        title,
        message,
        type
    });
}
