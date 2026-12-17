import { z } from 'zod';

export const renewalSchema = z.object({
    newStartDate: z.string().datetime({ offset: true }),
    newEndDate: z.string().datetime({ offset: true }),
    newRent: z.coerce.number().positive().max(99999999)
}).strict().refine(
    data => new Date(data.newEndDate) > new Date(data.newStartDate),
    {
        message: 'End date must be after start date',
        path: ['newEndDate']
    }
);

export const renewalDecisionSchema = z.object({
    decision: z.enum(['ACCEPTED', 'REJECTED'])
}).strict();

export const inspectionSchema = z.object({
    scheduledAt: z.string().datetime({ offset: true }),
    inspector: z.string().trim().min(2).max(150),
    notes: z.string().max(3000).optional()
}).strict();

export const inspectionCompletionSchema = z.object({
    condition: z.enum(['EXCELLENT', 'GOOD', 'FAIR', 'POOR']),
    checklist: z.object({
        walls: z.boolean(),
        flooring: z.boolean(),
        plumbing: z.boolean(),
        electrical: z.boolean(),
        appliances: z.boolean(),
        keysReturned: z.boolean()
    }).strict(),
    deductions: z.coerce.number().min(0).max(99999999),
    notes: z.string().max(3000).optional()
}).strict().refine(
    data => data.deductions === 0 || !!data.notes?.trim(),
    {
        message: 'Deduction explanation is required',
        path: ['notes']
    }
);

export const depositReceiptSchema = z.object({
    confirmed: z.literal(true)
}).strict();

export const settlementSchema = z.object({
    confirmed: z.literal(true)
}).strict();
