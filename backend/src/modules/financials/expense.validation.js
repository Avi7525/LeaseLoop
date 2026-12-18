import { z } from 'zod';

export const expenseCategories = [
    'MAINTENANCE',
    'UTILITIES',
    'INSURANCE',
    'PROPERTY_TAX',
    'MANAGEMENT_FEE',
    'OTHER'
];

export const createExpenseSchema = z.object({
    propertyId: z.string().uuid(),

    category: z.enum([
        'MAINTENANCE',
        'UTILITIES',
        'INSURANCE',
        'PROPERTY_TAX',
        'OTHER'
    ]),

    description: z.string()
        .trim()
        .min(5)
        .max(2000),

    amount: z.number()
        .finite()
        .positive()
        .max(99999999)
        .multipleOf(0.01),

    expenseDate: z.string()
        .datetime({ offset: true })
        .refine(
            value => new Date(value) <= new Date(),
            'Expense date cannot be in the future'
        )
}).strict();
