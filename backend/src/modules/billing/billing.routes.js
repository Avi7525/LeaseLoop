import { Router } from 'express';

import {
    authenticate,
    authorize,
    requireOrganization
} from '../../middleware/auth.middleware.js';

import { validate } from '../../middleware/validate.middleware.js';
import { asyncHandler } from '../../utils/api.js';

import * as controller from './billing.controller.js';

import {
    generateInvoiceSchema,
    generateMonthlySchema
} from './billing.validation.js';

const router = Router();

const staff = authorize('ADMIN', 'MANAGER');

const participants = authorize(
    'ADMIN',
    'MANAGER',
    'TENANT'
);

router.use(authenticate, requireOrganization);

router.post(
    '/generate',
    staff,
    validate(generateInvoiceSchema),
    asyncHandler(controller.generateInvoice)
);

router.post(
    '/generate-monthly',
    staff,
    validate(generateMonthlySchema),
    asyncHandler(controller.generateMonthlyInvoices)
);

router.post(
    '/apply-late-fees',
    staff,
    asyncHandler(controller.applyLateFees)
);

router.get(
    '/summary',
    participants,
    asyncHandler(controller.billingSummary)
);

router.get(
    '/invoices',
    participants,
    asyncHandler(controller.listInvoices)
);

router.get(
    '/invoices/:id',
    participants,
    asyncHandler(controller.getInvoice)
);

export default router;
