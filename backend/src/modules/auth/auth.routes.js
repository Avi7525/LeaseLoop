import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';

import {
    register,
    login,
    getMe,
    refresh,
    logout
} from './auth.controller.js';

import {
    loginSchema,
    registerSchema,
    refreshSchema
} from './auth.validation.js';

import {
    authenticate,
    authorize,
    requireOrganization
} from '../../middleware/auth.middleware.js';

import { validate } from '../../middleware/validate.middleware.js';

const router = Router();

const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: 'Too many authentication attempts'
    }
});

router.post('/register', authLimiter, validate(registerSchema), register);
router.post('/login', authLimiter, validate(loginSchema), login);
router.post('/refresh', authLimiter, validate(refreshSchema), refresh);
router.post('/logout', validate(refreshSchema), logout);

router.get('/me', authenticate, getMe);

router.get(
    '/admin-check',
    authenticate,
    authorize('ADMIN', 'MANAGER'),
    requireOrganization,
    (req, res) => {
        res.json({
            success: true,
            message: 'Authorized organization access',
            organizationId: req.organizationId
        });
    }
);

export default router;

