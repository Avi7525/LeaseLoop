import prisma from '../../config/database.js';

import {
    ApiError,
    success,
    getPagination,
    paginationResponse
} from '../../utils/api.js';

const propertyScope = (req) => ({
    organizationId: req.organizationId,
    ...(req.user.role === 'MANAGER'
        ? { managerId: req.user.id }
        : {})
});

const verifyOwner = async (ownerId, organizationId) => {
    const owner = await prisma.owner.findFirst({
        where: { id: ownerId, organizationId }
    });

    if (!owner) {
        throw new ApiError(404, 'Owner not found');
    }
};

const verifyManager = async (managerId, organizationId) => {
    if (!managerId) return;

    const manager = await prisma.user.findFirst({
        where: {
            id: managerId,
            organizationId,
            role: 'MANAGER',
            isActive: true
        }
    });

    if (!manager) {
        throw new ApiError(404, 'Manager not found');
    }
};

export const createProperty = async (req, res) => {
    const organizationId = req.organizationId;

    await verifyOwner(req.body.ownerId, organizationId);
    await verifyManager(req.body.managerId, organizationId);

    const property = await prisma.property.create({
        data: {
            ...req.body,
            organizationId
        }
    });

    return success(res, property, 'Property created', 201);
};

export const listProperties = async (req, res) => {
    const { page, limit, skip, take } = getPagination(req.query);

    const search = String(req.query.search || '').slice(0, 100);

    const where = {
        ...propertyScope(req),
        ...(search ? {
            OR: [
                { name: { contains: search, mode: 'insensitive' } },
                { city: { contains: search, mode: 'insensitive' } },
                { address: { contains: search, mode: 'insensitive' } }
            ]
        } : {})
    };

    const [items, total] = await prisma.$transaction([
        prisma.property.findMany({
            where,
            skip,
            take,
            orderBy: { createdAt: 'desc' },
            include: {
                owner: true,
                manager: {
                    select: {
                        id: true,
                        firstName: true,
                        lastName: true,
                        email: true
                    }
                },
                _count: {
                    select: { buildings: true }
                }
            }
        }),
        prisma.property.count({ where })
    ]);

    return success(
        res,
        paginationResponse(items, total, page, limit)
    );
};

export const getProperty = async (req, res) => {
    const property = await prisma.property.findFirst({
        where: {
            id: req.params.id,
            ...propertyScope(req)
        },
        include: {
            owner: true,
            buildings: {
                include: { units: true }
            }
        }
    });

    if (!property) {
        throw new ApiError(404, 'Property not found');
    }

    return success(res, property);
};

export const updateProperty = async (req, res) => {
    const where = {
        id: req.params.id,
        ...propertyScope(req)
    };

    const existing = await prisma.property.findFirst({ where });

    if (!existing) {
        throw new ApiError(404, 'Property not found');
    }

    if (req.body.ownerId) {
        await verifyOwner(req.body.ownerId, req.organizationId);
    }

    if (req.body.managerId) {
        await verifyManager(req.body.managerId, req.organizationId);
    }

    const updated = await prisma.property.update({
        where,
        data: req.body
    });

    return success(res, updated, 'Property updated');
};
