import { z } from 'zod';

export const applicationSchema = z.object({
    unitId: z.string().uuid(),
    monthlyIncome: z.coerce.number().positive().max(99999999),
    employment: z.string().trim().min(2).max(200),
    notes: z.string().max(2000).optional()
}).strict();

export const creditCheckSchema = z.object({
    consentGiven: z.literal(true)
}).strict();

export const creditResultSchema = z.object({
    creditScore: z.coerce.number().int().min(300).max(850),
    notes: z.string().max(2000).optional()
}).strict();

export const reviewSchema = z.object({
    status: z.enum(['UNDER_REVIEW', 'APPROVED', 'REJECTED']),
    notes: z.string().max(2000).optional()
}).strict();
