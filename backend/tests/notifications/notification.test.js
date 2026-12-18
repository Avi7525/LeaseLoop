import { describe, it, expect, vi } from 'vitest';

import {
    notificationTypes,
    normalizeNotification,
    uniqueRecipients
} from '../../src/modules/notifications/notification.utils.js';

import {
    createNotifications,
    notifyUser,
    notifyOrganizationAdmins
} from '../../src/modules/notifications/notification.service.js';

describe('Notification utilities', () => {
    it('normalizes valid notifications', () => {
        expect(normalizeNotification({
            title: ' Rent due ',
            message: ' Payment required ',
            type: 'RENT'
        })).toEqual({
            title: 'Rent due',
            message: 'Payment required',
            type: 'RENT'
        });
    });

    it('defaults to GENERAL type', () => {
        expect(normalizeNotification({
            title: 'Welcome',
            message: 'Welcome to LeaseLoop'
        }).type).toBe('GENERAL');
    });

    it('rejects missing title', () => {
        expect(() => normalizeNotification({
            message: 'Hello'
        })).toThrow();
    });

    it('rejects missing message', () => {
        expect(() => normalizeNotification({
            title: 'Hello'
        })).toThrow();
    });

    it('rejects empty title', () => {
        expect(() => normalizeNotification({
            title: ' ',
            message: 'Hello'
        })).toThrow();
    });

    it('rejects empty message', () => {
        expect(() => normalizeNotification({
            title: 'Hello',
            message: ' '
        })).toThrow();
    });

    it('rejects oversized title', () => {
        expect(() => normalizeNotification({
            title: 'a'.repeat(151),
            message: 'Hello'
        })).toThrow();
    });

    it('rejects oversized message', () => {
        expect(() => normalizeNotification({
            title: 'Hello',
            message: 'a'.repeat(2001)
        })).toThrow();
    });

    it('rejects invalid notification type', () => {
        expect(() => normalizeNotification({
            title: 'Hello',
            message: 'Hello',
            type: 'INVALID'
        })).toThrow();
    });

    it('accepts all supported notification types', () => {
        for (const type of Object.values(notificationTypes)) {
            expect(normalizeNotification({
                title: 'Test',
                message: 'Test message',
                type
            }).type).toBe(type);
        }
    });

    it('removes duplicate recipients', () => {
        expect(uniqueRecipients([
            'user-1',
            'user-1',
            'user-2'
        ])).toEqual(['user-1', 'user-2']);
    });

    it('removes invalid recipients', () => {
        expect(uniqueRecipients([
            null,
            undefined,
            '',
            123,
            ' ',
            ' user-1 '
        ])).toEqual(['user-1']);
    });

    it('handles empty recipient list', () => {
        expect(uniqueRecipients()).toEqual([]);
    });

    it('rejects non-array recipients', () => {
        expect(() => uniqueRecipients('user-1')).toThrow();
    });
});

function mockTransaction(users = []) {
    return {
        user: {
            findMany: vi.fn().mockResolvedValue(users)
        },
        notification: {
            createMany: vi.fn().mockImplementation(
                async ({ data }) => ({
                    count: data.length
                })
            )
        }
    };
}

const payload = {
    organizationId: 'org-1',
    title: 'Rent reminder',
    message: 'Your rent is due',
    type: 'RENT'
};

describe('Notification service', () => {
    it('creates notifications for valid recipients', async () => {
        const tx = mockTransaction([
            { id: 'user-1' },
            { id: 'user-2' }
        ]);

        const result = await createNotifications(tx, {
            ...payload,
            userIds: ['user-1', 'user-2']
        });

        expect(result.count).toBe(2);
    });

    it('scopes recipients to their organization', async () => {
        const tx = mockTransaction();

        await createNotifications(tx, {
            ...payload,
            userIds: ['user-1']
        });

        expect(tx.user.findMany).toHaveBeenCalledWith({
            where: {
                id: { in: ['user-1'] },
                organizationId: 'org-1',
                isActive: true,
                organization: {
                    isActive: true
                }
            },
            select: {
                id: true
            }
        });
    });

    it('does not create notifications without recipients', async () => {
        const tx = mockTransaction();

        const result = await createNotifications(tx, {
            ...payload,
            userIds: []
        });

        expect(result.count).toBe(0);
        expect(tx.user.findMany).not.toHaveBeenCalled();
        expect(tx.notification.createMany).not.toHaveBeenCalled();
    });

    it('skips recipients not returned by scoped query', async () => {
        const tx = mockTransaction();

        const result = await createNotifications(tx, {
            ...payload,
            userIds: ['foreign-user']
        });

        expect(result.count).toBe(0);
        expect(tx.notification.createMany).not.toHaveBeenCalled();
    });

    it('deduplicates recipient query', async () => {
        const tx = mockTransaction([{ id: 'user-1' }]);

        await createNotifications(tx, {
            ...payload,
            userIds: ['user-1', 'user-1']
        });

        expect(tx.user.findMany.mock.calls[0][0].where.id.in)
            .toEqual(['user-1']);
    });

    it('creates unread notifications', async () => {
        const tx = mockTransaction([{ id: 'user-1' }]);

        await createNotifications(tx, {
            ...payload,
            userIds: ['user-1']
        });

        expect(tx.notification.createMany).toHaveBeenCalledWith({
            data: [{
                userId: 'user-1',
                title: payload.title,
                message: payload.message,
                type: payload.type,
                isRead: false
            }]
        });
    });

    it('rejects missing organization', async () => {
        const tx = mockTransaction();

        await expect(createNotifications(tx, {
            ...payload,
            organizationId: '',
            userIds: ['user-1']
        })).rejects.toThrow();
    });

    it('supports individual user notifications', async () => {
        const tx = mockTransaction([{ id: 'user-1' }]);

        const result = await notifyUser(tx, {
            ...payload,
            userId: 'user-1'
        });

        expect(result.count).toBe(1);
    });

    it('supports organization admin notifications', async () => {
        const tx = mockTransaction([{ id: 'admin-1' }]);

        const result = await notifyOrganizationAdmins(
            tx,
            payload
        );

        expect(result.count).toBe(1);

        expect(tx.user.findMany.mock.calls[0][0].where)
            .toEqual({
                organizationId: 'org-1',
                role: 'ADMIN',
                isActive: true
            });
    });

    it('propagates database errors', async () => {
        const tx = mockTransaction([{ id: 'user-1' }]);

        tx.notification.createMany.mockRejectedValue(
            new Error('Database unavailable')
        );

        await expect(createNotifications(tx, {
            ...payload,
            userIds: ['user-1']
        })).rejects.toThrow('Database unavailable');
    });
});
