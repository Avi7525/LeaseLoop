import prisma from '../../config/database.js';
import { ApiError, success } from '../../utils/api.js';

export const createOwner = async (req, res) => {
    const owner = await prisma.owner.create({
        data: {
            ...req.body,
            organizationId: req.organizationId
        }
    });

    return success(res, owner, 'Owner created', 201);
};

export const listOwners = async (req, res) => {
    const owners = await prisma.owner.findMany({
        where: {
            organizationId: req.organizationId
        },
        include: {
            _count: {
                select: { properties: true }
            }
        },
        orderBy: { createdAt: 'desc' }
    });

    return success(res, owners);
};

export const createTenant = async (req, res) => {
    const tenant = await prisma.tenant.create({
        data: {
            ...req.body,
            organizationId: req.organizationId
        }
    });

    return success(res, tenant, 'Tenant created', 201);
};

export const listTenants = async (req, res) => {
    const tenants = await prisma.tenant.findMany({
        where: {
            organizationId: req.organizationId
        },
        orderBy: { createdAt: 'desc' }
    });

    return success(res, tenants);
};

export const getTenant = async (req, res) => {
    const tenant = await prisma.tenant.findFirst({
        where: {
            id: req.params.id,
            organizationId: req.organizationId
        },
        include: {
            leases: true,
            applications: true
        }
    });

    if (!tenant) {
        throw new ApiError(404, 'Tenant not found');
    }

    return success(res, tenant);
};

export const createContractor = async (req, res) => {
    const contractor = await prisma.contractor.create({
        data: {
            ...req.body,
            organizationId: req.organizationId
        }
    });

    return success(res, contractor, 'Contractor created', 201);
};

export const listContractors = async (req, res) => {
    const contractors = await prisma.contractor.findMany({
        where: {
            organizationId: req.organizationId
        },
        orderBy: { name: 'asc' }
    });

    return success(res, contractors);
};

export const listManagers = async (req, res) => {
    const managers = await prisma.user.findMany({
        where: {
            organizationId: req.organizationId,
            role: 'MANAGER',
            isActive: true
        },
        select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            role: true
        }
    });

    return success(res, managers);
};
