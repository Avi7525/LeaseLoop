import { z } from 'zod';

export const generateInvoiceSchema = z.object({
    leaseId: z.string().uuid(),
    billingPeriod: z.string().regex(
        /^20\d{2}-(0[1-9]|1[0-2])$/
    )
}).strict();

export const generateMonthlySchema = z.object({
    billingPeriod: z.string().regex(
        /^20\d{2}-(0[1-9]|1[0-2])$/
    )
}).strict();
