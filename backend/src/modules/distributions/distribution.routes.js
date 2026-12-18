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
    generateDistributionSchema,
    confirmPayoutSchema
} from './distribution.validation.js';

import {
    generateDistribution,
    listDistributions,
    getDistribution
} from './distribution.controller.js';

import {
    approveDistribution,
    confirmDistributionPayout
} from './workflow.controller.js';

const router = Router();

router.use(
    authenticate,
    requireOrganization
);

router.post(
    '/generate',
    authorize('ADMIN'),
    validate(generateDistributionSchema),
    asyncHandler(generateDistribution)
);

router.get(
    '/',
    authorize('ADMIN', 'OWNER'),
    asyncHandler(listDistributions)
);

router.get(
    '/:id',
    authorize('ADMIN', 'OWNER'),
    asyncHandler(getDistribution)
);

router.patch(
    '/:id/approve',
    authorize('ADMIN'),
    asyncHandler(approveDistribution)
);

router.post(
    '/:id/pay',
    authorize('ADMIN'),
    validate(confirmPayoutSchema),
    asyncHandler(confirmDistributionPayout)
);

export default router;
