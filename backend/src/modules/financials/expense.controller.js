import prisma from '../../config/database.js';

import {
    ApiError,
    success
} from '../../utils/api.js';

import {
    getPeriodRange,
    money
} from './financial.utils.js';

import {
    expenseCategories
} from './expense.validation.js';

export function financialPropertyScope(req) {
    return {
        organizationId: req.organizationId,

        ...(req.user.role === 'MANAGER'
            ? { managerId: req.user.id }
            : {}),

        ...(req.user.role === 'OWNER'
            ? {
                owner: {
                    userId: req.user.id,
                    organizationId: req.organizationId
                }
            }
            : {})
    };
}

const expenseInclude = {
    property: {
        select: {
            id: true,
            name: true,
            city: true,
            ownerId: true
        }
    },

    maintenanceInvoice: {
        select: {
            id: true,
            invoiceNumber: true,
            status: true
        }
    }
};

export async function createExpense(req, res) {
    const {
        propertyId,
        category,
        description,
        amount,
        expenseDate
    } = req.body;

    const expense = await prisma.$transaction(
        async tx => {
            const property = await tx.property.findFirst({
                where: {
                    id: propertyId,
                    isActive: true,
                    ...financialPropertyScope(req)
                }
            });

            if (!property) {
                throw new ApiError(
                    404,
                    'Property not found'
                );
            }

            const created = await tx.expense.create({
                data: {
                    propertyId,
                    category,
                    description,
                    amount: money(amount).toFixed(2),
                    expenseDate: new Date(expenseDate)
                },

                include: expenseInclude
            });

            await tx.auditLog.create({
                data: {
                    organizationId: req.organizationId,
                    userId: req.user.id,
                    action: 'EXPENSE_CREATED',
                    entity: 'Expense',
                    entityId: created.id,
                    metadata: {
                        propertyId,
                        category,
                        amount: money(amount).toFixed(2)
                    }
                }
            });

            return created;
        }
    );

    return success(
        res,
        expense,
        'Expense recorded successfully',
        201
    );
}

export async function listExpenses(req, res) {
    const {
        propertyId,
        category,
        period
    } = req.query;

    const page = Math.min(
        10000,
        Math.max(1, parseInt(req.query.page, 10) || 1)
    );

    const limit = Math.min(
        100,
        Math.max(1, parseInt(req.query.limit, 10) || 20)
    );

    const where = {
        property: financialPropertyScope(req)
    };

    if (propertyId) {
        if (typeof propertyId !== 'string') {
            throw new ApiError(400, 'Invalid property ID');
        }

        where.propertyId = propertyId;
    }

    if (category) {
        if (!expenseCategories.includes(category)) {
            throw new ApiError(
                400,
                'Invalid expense category'
            );
        }

        where.category = category;
    }

    if (period) {
        try {
            const range = getPeriodRange(period);

            where.expenseDate = {
                gte: range.start,
                lt: range.end
            };
        } catch {
            throw new ApiError(
                400,
                'Invalid period. Expected YYYY-MM'
            );
        }
    }

    const [expenses, total, aggregate] =
        await prisma.$transaction([
            prisma.expense.findMany({
                where,
                include: expenseInclude,
                orderBy: [
                    { expenseDate: 'desc' },
                    { id: 'desc' }
                ],
                skip: (page - 1) * limit,
                take: limit
            }),

            prisma.expense.count({ where }),

            prisma.expense.aggregate({
                where,
                _sum: {
                    amount: true
                }
            })
        ], {
            isolationLevel: 'RepeatableRead'
        });

    return success(res, {
        expenses,

        summary: {
            totalExpenses: total,
            totalAmount: money(
                aggregate._sum.amount ?? 0
            ).toFixed(2)
        },

        pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit)
        }
    });
}

export async function getExpense(req, res) {
    const expense = await prisma.expense.findFirst({
        where: {
            id: req.params.id,
            property: financialPropertyScope(req)
        },

        include: expenseInclude
    });

    if (!expense) {
        throw new ApiError(
            404,
            'Expense not found'
        );
    }

    return success(res, expense);
}
