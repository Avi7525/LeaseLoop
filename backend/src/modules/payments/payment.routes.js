import { downloadReceipt } from './receipt.controller.js';
import { Router } from 'express';

import {
    authenticate,
    authorize,
    requireOrganization
} from '../../middleware/auth.middleware.js';

import { validate } from '../../middleware/validate.middleware.js';
import { asyncHandler } from '../../utils/api.js';

import { checkoutSchema } from './payment.validation.js';

import {
    createCheckout,
    listPayments,
    getPayment
} from './payment.controller.js';

const router = Router();

router.use(authenticate, requireOrganization);

router.post(
    '/checkout',
    authorize('TENANT'),
    validate(checkoutSchema),
    asyncHandler(createCheckout)
);

router.get(
    '/',
    authorize('ADMIN', 'MANAGER', 'TENANT'),
    asyncHandler(listPayments)
);

router.get(
    '/:id',
    authorize('ADMIN', 'MANAGER', 'TENANT'),
    asyncHandler(getPayment)
);

router.get('/:id/receipt', authorize('ADMIN', 'MANAGER', 'TENANT'), asyncHandler(downloadReceipt));

export default router;

