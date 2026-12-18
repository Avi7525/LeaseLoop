import { describe, it, expect } from 'vitest';

import {
    eventId,
    rentReminderState
} from '../../src/modules/notifications/business-notification.service.js';

describe('Notification deduplication', () => {
    it('generates a stable identifier', () => {
        expect(eventId('org', 'user', 'event'))
            .toBe(eventId('org', 'user', 'event'));
    });

    it('separates organizations', () => {
        expect(eventId('org1', 'user', 'event'))
            .not.toBe(eventId('org2', 'user', 'event'));
    });

    it('separates recipients', () => {
        expect(eventId('org', 'user1', 'event'))
            .not.toBe(eventId('org', 'user2', 'event'));
    });

    it('separates events', () => {
        expect(eventId('org', 'user', 'event1'))
            .not.toBe(eventId('org', 'user', 'event2'));
    });
});

describe('Rent reminders', () => {
    const now = new Date('2026-12-18T00:00:00Z');

    it('recognizes past due invoices', () => {
        expect(rentReminderState({
            status: 'PENDING',
            dueDate: '2026-12-17'
        }, now)).toBe('PAST_DUE');
    });

    it('recognizes upcoming invoices', () => {
        expect(rentReminderState({
            status: 'PENDING',
            dueDate: '2026-12-20'
        }, now)).toBe('DUE_SOON');
    });

    it('ignores paid invoices', () => {
        expect(rentReminderState({
            status: 'PAID',
            dueDate: '2026-12-17'
        }, now)).toBeNull();
    });

    it('ignores distant due dates', () => {
        expect(rentReminderState({
            status: 'PENDING',
            dueDate: '2027-01-10'
        }, now)).toBeNull();
    });
});
