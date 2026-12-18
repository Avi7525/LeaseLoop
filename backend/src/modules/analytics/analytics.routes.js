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
    getOccupancyAnalytics
} from './occupancy.controller.js';

const router = Router();

router.use(
    authenticate,
    requireOrganization
);

router.get(
    '/occupancy',
    authorize('ADMIN', 'MANAGER', 'OWNER'),
    asyncHandler(getOccupancyAnalytics)
);

export default router;
