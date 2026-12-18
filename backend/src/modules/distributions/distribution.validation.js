import { z } from 'zod';

import {
    getCurrentPeriod
} from '../financials/financial.utils.js';

export const generateDistributionSchema = z.object({
    ownerId: z.string().uuid(),

    period: z.string()
        .regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/)
        .refine(
            value => value <= getCurrentPeriod(),
            'Future distribution periods are not allowed'
        )
}).strict();

export const confirmPayoutSchema = z.object({
    confirmed: z.literal(true)
}).strict();

export const distributionStatuses = [
    'PENDING',
    'APPROVED',
    'PAID'
];
