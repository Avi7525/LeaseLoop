import { activateRenewal } from './renewal-handover.controller.js';
import { Router } from 'express';

import {
    authenticate,
    authorize,
    requireOrganization
} from '../../middleware/auth.middleware.js';

import { validate } from '../../middleware/validate.middleware.js';
import { asyncHandler } from '../../utils/api.js';

import * as controller from './lifecycle.controller.js';
import * as schema from './lifecycle.validation.js';

const router = Router();

const staff = authorize('ADMIN', 'MANAGER');
const tenant = authorize('TENANT');
const participants = authorize('ADMIN', 'MANAGER', 'TENANT');

router.use(authenticate, requireOrganization);

router.post(
    '/:id/renewals',
    staff,
    validate(schema.renewalSchema),
    asyncHandler(controller.createRenewal)
);

router.get(
    '/:id/renewals',
    participants,
    asyncHandler(controller.listRenewals)
);

router.patch(
    '/:id/renewals/:renewalId/decision',
    tenant,
    validate(schema.renewalDecisionSchema),
    asyncHandler(controller.decideRenewal)
);

router.post(
    '/:id/inspections',
    staff,
    validate(schema.inspectionSchema),
    asyncHandler(controller.scheduleInspection)
);

router.get(
    '/:id/inspections',
    participants,
    asyncHandler(controller.listInspections)
);

router.patch(
    '/:id/inspections/:inspectionId/complete',
    staff,
    validate(schema.inspectionCompletionSchema),
    asyncHandler(controller.completeInspection)
);

router.post(
    '/:id/deposits/receive',
    staff,
    validate(schema.depositReceiptSchema),
    asyncHandler(controller.recordDepositReceipt)
);

router.get(
    '/:id/deposits',
    participants,
    asyncHandler(controller.listDeposits)
);

router.post(
    '/:id/move-out',
    staff,
    validate(schema.settlementSchema),
    asyncHandler(controller.settleMoveOut)
);

router.post(
    '/:id/renewals/:renewalId/activate',
    staff,
    asyncHandler(activateRenewal)
);

export default router;
