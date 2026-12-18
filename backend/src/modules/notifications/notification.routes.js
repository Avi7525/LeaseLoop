import { Router } from 'express';
import prisma from '../../config/database.js';

import {
    authenticate,
    requireOrganization
} from '../../middleware/auth.middleware.js';

import {
    ApiError,
    asyncHandler
} from '../../utils/api.js';

const router = Router();

router.use(authenticate, requireOrganization);

const scope = req => ({
    userId: req.user.id,
    user: {
        organizationId: req.organizationId
    }
});

const send = (res, data) =>
    res.json({ success: true, data });

router.get('/unread-count', asyncHandler(async (req, res) => {
    const count = await prisma.notification.count({
        where: { ...scope(req), isRead: false }
    });

    return send(res, { count });
}));

router.get('/', asyncHandler(async (req, res) => {
    const page = Number(req.query.page ?? 1);
    const limit = Number(req.query.limit ?? 20);

    if (
        !Number.isSafeInteger(page) ||
        !Number.isSafeInteger(limit) ||
        page < 1 ||
        page > 100000 ||
        limit < 1 ||
        limit > 100
    ) {
        throw new ApiError(400, 'Invalid pagination');
    }

    const where = scope(req);

    if (req.query.isRead !== undefined) {
        if (!['true', 'false'].includes(req.query.isRead)) {
            throw new ApiError(400, 'Invalid read filter');
        }

        where.isRead = req.query.isRead === 'true';
    }

    const [notifications, total, unreadCount] = await Promise.all([
        prisma.notification.findMany({
            where,
            orderBy: [
                { createdAt: 'desc' },
                { id: 'desc' }
            ],
            skip: (page - 1) * limit,
            take: limit
        }),

        prisma.notification.count({ where }),

        prisma.notification.count({
            where: { ...scope(req), isRead: false }
        })
    ]);

    return send(res, {
        notifications,
        total,
        unreadCount,
        page,
        limit
    });
}));

router.patch('/read-all', asyncHandler(async (req, res) => {
    const result = await prisma.notification.updateMany({
        where: {
            ...scope(req),
            isRead: false
        },
        data: { isRead: true }
    });

    return send(res, result);
}));

router.patch('/:id/read', asyncHandler(async (req, res) => {
    const result = await prisma.notification.updateMany({
        where: {
            ...scope(req),
            id: req.params.id
        },
        data: { isRead: true }
    });

    if (!result.count) {
        throw new ApiError(404, 'Notification not found');
    }

    return send(res, { id: req.params.id, isRead: true });
}));

export default router;
