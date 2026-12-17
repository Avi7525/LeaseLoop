import { z } from 'zod';

export const leaseSchema = z.object({
    applicationId: z.string().uuid(),
    startDate: z.string().datetime({ offset: true }),
    endDate: z.string().datetime({ offset: true }),
    terms: z.string().trim().min(20).max(20000)
}).strict().refine(
    data => new Date(data.endDate) > new Date(data.startDate),
    {
        message: 'End date must be after start date',
        path: ['endDate']
    }
);

export const signatureSchema = z.object({
    signerName: z.string().trim().min(2).max(150),
    consentGiven: z.literal(true),
    documentHash: z.string().regex(/^[a-f0-9]{64}$/)
}).strict();
