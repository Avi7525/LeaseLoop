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
    createExpenseSchema
} from './expense.validation.js';

import {
    createExpense,
    listExpenses,
    getExpense
} from './expense.controller.js';

const router = Router();

router.use(
    authenticate,
    requireOrganization
);

const staff = authorize(
    'ADMIN',
    'MANAGER'
);

const readers = authorize(
    'ADMIN',
    'MANAGER',
    'OWNER'
);

router.post(
    '/',
    staff,
    validate(createExpenseSchema),
    asyncHandler(createExpense)
);

router.get(
    '/',
    readers,
    asyncHandler(listExpenses)
);

router.get(
    '/:id',
    readers,
    asyncHandler(getExpense)
);

export default router;
