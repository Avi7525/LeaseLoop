import { z } from 'zod';

export const checkoutSchema = z.object({
    invoiceId: z.string().uuid(),

    amount: z.number()
        .finite()
        .min(0.50)
        .max(999999.99)
        .multipleOf(0.01)
        .optional()
}).strict();
