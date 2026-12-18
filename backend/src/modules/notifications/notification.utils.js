export const notificationTypes = Object.freeze({
    GENERAL: 'GENERAL',
    APPLICATION: 'APPLICATION',
    LEASE: 'LEASE',
    RENEWAL: 'RENEWAL',
    RENT: 'RENT',
    PAYMENT: 'PAYMENT',
    MAINTENANCE: 'MAINTENANCE',
    INVOICE: 'INVOICE',
    DISTRIBUTION: 'DISTRIBUTION',
    INSPECTION: 'INSPECTION',
    SECURITY_DEPOSIT: 'SECURITY_DEPOSIT',
    SYSTEM: 'SYSTEM'
});

export function normalizeNotification({
    title,
    message,
    type = notificationTypes.GENERAL
} = {}) {
    if (typeof title !== 'string') {
        throw new TypeError('Notification title is required');
    }

    if (typeof message !== 'string') {
        throw new TypeError('Notification message is required');
    }

    const cleanTitle = title.trim();
    const cleanMessage = message.trim();

    if (
        cleanTitle.length < 1 ||
        cleanTitle.length > 150
    ) {
        throw new RangeError(
            'Title must contain 1 to 150 characters'
        );
    }

    if (
        cleanMessage.length < 1 ||
        cleanMessage.length > 2000
    ) {
        throw new RangeError(
            'Message must contain 1 to 2000 characters'
        );
    }

    if (!Object.values(notificationTypes).includes(type)) {
        throw new TypeError('Invalid notification type');
    }

    return {
        title: cleanTitle,
        message: cleanMessage,
        type
    };
}

export function uniqueRecipients(userIds = []) {
    if (!Array.isArray(userIds)) {
        throw new TypeError('Recipients must be an array');
    }

    return [...new Set(
        userIds
            .filter(id => typeof id === 'string')
            .map(id => id.trim())
            .filter(Boolean)
    )];
}
