import { z } from 'zod';

import {
    getCurrentPeriod
} from './financial.utils.js';

export const generateReportSchema = z.object({
    propertyId: z.string().uuid(),

    period: z.string()
        .regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/)
        .refine(
            value => value <= getCurrentPeriod(),
            'Future reporting periods are not allowed'
        )
}).strict();
