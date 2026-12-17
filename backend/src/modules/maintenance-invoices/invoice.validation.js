import { z } from 'zod';

export const createMaintenanceInvoiceSchema = z.object({
    ticketId: z.string().uuid(),

    description: z.string()
        .trim()
        .min(5)
        .max(2000),

    amount: z.number()
        .finite()
        .positive()
        .max(99999999)
        .multipleOf(0.01)

}).strict();

export const rejectMaintenanceInvoiceSchema = z.object({
    reason: z.string()
        .trim()
        .min(5)
        .max(1000)

}).strict();

export const payMaintenanceInvoiceSchema = z.object({
    confirmed: z.literal(true)
}).strict();
