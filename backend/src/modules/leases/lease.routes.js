import { Router } from 'express';

import {
    authenticate,
    authorize,
    requireOrganization
} from '../../middleware/auth.middleware.js';

import { validate } from '../../middleware/validate.middleware.js';
import { asyncHandler } from '../../utils/api.js';

import {
    leaseSchema,
    signatureSchema
} from './lease.validation.js';

import * as controller from './lease.controller.js';

const router = Router();

const staff = authorize('ADMIN', 'MANAGER');
const participants = authorize('ADMIN', 'MANAGER', 'TENANT');

router.use(authenticate, requireOrganization);

router.post(
    '/',
    staff,
    validate(leaseSchema),
    asyncHandler(controller.createLease)
);

router.get(
    '/',
    participants,
    asyncHandler(controller.listLeases)
);

router.get(
    '/:id',
    participants,
    asyncHandler(controller.getLease)
);

router.post(
    '/:id/sign',
    participants,
    validate(signatureSchema),
    asyncHandler(controller.signLease)
);

router.post(
    '/:id/activate',
    staff,
    asyncHandler(controller.activateLease)
);

export default router;
