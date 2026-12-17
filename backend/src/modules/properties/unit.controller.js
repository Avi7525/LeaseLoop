import prisma from '../../config/database.js';
import { ApiError, success } from '../../utils/api.js';

const propertyScope = (req) => ({
    organizationId: req.organizationId,
    ...(req.user.role === 'MANAGER'
        ? { managerId: req.user.id }
        : {})
});

export const createBuilding = async (req, res) => {
    const property = await prisma.property.findFirst({
        where: {
            id: req.body.propertyId,
            ...propertyScope(req),
            isActive: true
        }
    });

    if (!property) {
        throw new ApiError(404, 'Property not found');
    }

    const building = await prisma.building.create({
        data: req.body
    });

    return success(res, building, 'Building created', 201);
};

export const listBuildings = async (req, res) => {
    const buildings = await prisma.building.findMany({
        where: {
            property: propertyScope(req),
            ...(req.query.propertyId ? {
                propertyId: String(req.query.propertyId)
            } : {})
        },
        include: {
            _count: {
                select: { units: true }
            }
        },
        orderBy: { name: 'asc' }
    });

    return success(res, buildings);
};

export const createUnit = async (req, res) => {
    const building = await prisma.building.findFirst({
        where: {
            id: req.body.buildingId,
            property: {
                ...propertyScope(req),
                isActive: true
            }
        }
    });

    if (!building) {
        throw new ApiError(404, 'Building not found');
    }

    const unit = await prisma.unit.create({
        data: req.body
    });

    return success(res, unit, 'Unit created', 201);
};

export const listUnits = async (req, res) => {
    const units = await prisma.unit.findMany({
        where: {
            building: {
                property: propertyScope(req)
            },
            ...(req.query.buildingId ? {
                buildingId: String(req.query.buildingId)
            } : {})
        },
        include: {
            building: {
                include: {
                    property: {
                        select: {
                            id: true,
                            name: true,
                            city: true
                        }
                    }
                }
            }
        },
        orderBy: { unitNumber: 'asc' }
    });

    return success(res, units);
};

export const getUnit = async (req, res) => {
    const unit = await prisma.unit.findFirst({
        where: {
            id: req.params.id,
            building: {
                property: propertyScope(req)
            }
        }
    });

    if (!unit) {
        throw new ApiError(404, 'Unit not found');
    }

    return success(res, unit);
};

export const updateUnit = async (req, res) => {
    const where = {
        id: req.params.id,
        building: {
            property: propertyScope(req)
        }
    };

    const unit = await prisma.unit.findFirst({ where });

    if (!unit) {
        throw new ApiError(404, 'Unit not found');
    }

    const updated = await prisma.unit.update({
        where,
        data: req.body
    });

    return success(res, updated, 'Unit updated');
};
