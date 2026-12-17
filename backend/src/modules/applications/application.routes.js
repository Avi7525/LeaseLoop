import { Router } from 'express';

import {
    authenticate,
    authorize,
    requireOrganization
} from '../../middleware/auth.middleware.js';

import { validate } from '../../middleware/validate.middleware.js';
import { asyncHandler } from '../../utils/api.js';

import {
    applicationSchema,
    creditCheckSchema,
    creditResultSchema,
    reviewSchema
} from './application.validation.js';

import * as controller from './application.controller.js';

const router = Router();

const tenant = authorize('TENANT');
const staff = authorize('ADMIN', 'MANAGER');

router.use(authenticate, requireOrganization);

router.get(
    '/available-units',
    tenant,
    asyncHandler(controller.availableUnits)
);

router.post(
    '/',
    tenant,
    validate(applicationSchema),
    asyncHandler(controller.createApplication)
);

router.get(
    '/',
    authorize('ADMIN', 'MANAGER', 'TENANT'),
    asyncHandler(controller.listApplications)
);

router.post(
    '/:id/credit-consent',
    tenant,
    validate(creditCheckSchema),
    asyncHandler(controller.giveCreditConsent)
);

router.post(
    '/:id/credit-result',
    staff,
    validate(creditResultSchema),
    asyncHandler(controller.recordCreditResult)
);

router.patch(
    '/:id/review',
    staff,
    validate(reviewSchema),
    asyncHandler(controller.reviewApplication)
);

export default router;
