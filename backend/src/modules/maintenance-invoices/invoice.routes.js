import { Router } from 'express';

import {
    authenticate,
    authorize,
    requireOrganization
} from '../../middleware/auth.middleware.js';

import {
    validate
} from '../../middleware/validate.middleware.js';

import {
    asyncHandler
} from '../../utils/api.js';

import {
    createMaintenanceInvoiceSchema,
    rejectMaintenanceInvoiceSchema,
    payMaintenanceInvoiceSchema
} from './invoice.validation.js';

import {
    createInvoice,
    listInvoices,
    getInvoice,
    approveInvoice,
    rejectInvoice,
    payInvoice
} from './invoice.controller.js';

const router = Router();

router.use(
    authenticate,
    requireOrganization
);

const staff = authorize(
    'ADMIN',
    'MANAGER'
);

const participants = authorize(
    'ADMIN',
    'MANAGER',
    'CONTRACTOR'
);

router.post(
    '/',
    authorize('CONTRACTOR'),
    validate(createMaintenanceInvoiceSchema),
    asyncHandler(createInvoice)
);

router.get(
    '/',
    participants,
    asyncHandler(listInvoices)
);

router.get(
    '/:id',
    participants,
    asyncHandler(getInvoice)
);

router.patch(
    '/:id/approve',
    staff,
    asyncHandler(approveInvoice)
);

router.patch(
    '/:id/reject',
    staff,
    validate(rejectMaintenanceInvoiceSchema),
    asyncHandler(rejectInvoice)
);

router.post(
    '/:id/pay',
    staff,
    validate(payMaintenanceInvoiceSchema),
    asyncHandler(payInvoice)
);

export default router;
