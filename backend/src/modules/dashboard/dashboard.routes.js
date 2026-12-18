import { Router } from 'express';

import {
    authenticate,
    authorize,
    requireOrganization
} from '../../middleware/auth.middleware.js';

import {
    asyncHandler
} from '../../utils/api.js';

import {
    getOwnerDashboard
} from './owner-dashboard.controller.js';

const router = Router();

router.use(
    authenticate,
    requireOrganization
);

router.get(
    '/owner',
    authorize('OWNER'),
    asyncHandler(getOwnerDashboard)
);

export default router;
