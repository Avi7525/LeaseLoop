import { getMaintenanceDashboard } from './dashboard.controller.js';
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
    createTicketSchema,
    assignContractorSchema,
    updateTicketStatusSchema,
    addTicketUpdateSchema,
    updatePrioritySchema
} from './maintenance.validation.js';

import {
    createTicket,
    listTickets,
    getTicket
} from './maintenance.controller.js';

import {
    assignContractor,
    updateTicketStatus,
    addTicketUpdate,
    updatePriority
} from './workflow.controller.js';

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
    'TENANT',
    'CONTRACTOR'
);

const workers = authorize(
    'ADMIN',
    'MANAGER',
    'CONTRACTOR'
);

router.post(
    '/',
    authorize('TENANT'),
    validate(createTicketSchema),
    asyncHandler(createTicket)
);

router.get(
    '/',
    participants,
    asyncHandler(listTickets)
);







router.get(
    '/dashboard',
    participants,
    asyncHandler(getMaintenanceDashboard)
);

router.get(
    '/:id',
    participants,
    asyncHandler(getTicket)
);

router.patch(
    '/:id/assign',
    staff,
    validate(assignContractorSchema),
    asyncHandler(assignContractor)
);

router.patch(
    '/:id/status',
    workers,
    validate(updateTicketStatusSchema),
    asyncHandler(updateTicketStatus)
);

router.post(
    '/:id/updates',
    participants,
    validate(addTicketUpdateSchema),
    asyncHandler(addTicketUpdate)
);

router.patch(
    '/:id/priority',
    staff,
    validate(updatePrioritySchema),
    asyncHandler(updatePriority)
);

export default router;





