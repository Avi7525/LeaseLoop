import crypto from 'node:crypto';
import prisma from '../../config/database.js';

import {
    ApiError,
    success
} from '../../utils/api.js';

import {
    ticketScope
} from '../maintenance/maintenance.controller.js';

const transaction = callback =>
    prisma.$transaction(callback, {
        isolationLevel: 'Serializable'
    });

const invoiceInclude = {
    expense: true,
    ticket: {
        include: {
            contractor: {
                select: {
                    id: true,
                    name: true,
                    specialty: true
                }
            },
            unit: {
                include: {
                    building: {
                        include: {
                            property: true
                        }
                    }
                }
            }
        }
    }
};

async function findInvoice(tx, req) {
    const invoice = await tx.maintenanceInvoice.findFirst({
        where: {
            id: req.params.id,
            ticket: ticketScope(req)
        },
        include: invoiceInclude
    });

    if (!invoice) {
        throw new ApiError(404, 'Maintenance invoice not found');
    }

    return invoice;
}

async function audit(tx, req, invoiceId, action, metadata) {
    await tx.auditLog.create({
        data: {
            organizationId: req.organizationId,
            userId: req.user.id,
            action,
            entity: 'MaintenanceInvoice',
            entityId: invoiceId,
            metadata
        }
    });
}

export async function createInvoice(req, res) {
    const result = await transaction(async tx => {
        const ticket = await tx.maintenanceTicket.findFirst({
            where: {
                id: req.body.ticketId,
                ...ticketScope(req)
            }
        });

        if (!ticket) {
            throw new ApiError(404, 'Maintenance ticket not found');
        }

        if (!['RESOLVED', 'CLOSED'].includes(ticket.status)) {
            throw new ApiError(
                409,
                'Maintenance work must be completed first'
            );
        }

        if (!ticket.contractorId) {
            throw new ApiError(409, 'No contractor assigned');
        }

        const existing = await tx.maintenanceInvoice.findFirst({
            where: {
                ticketId: ticket.id,
                status: {
                    in: ['PENDING', 'APPROVED', 'PAID']
                }
            }
        });

        if (existing) {
            throw new ApiError(
                409,
                'An active invoice already exists for this ticket'
            );
        }

        const invoice = await tx.maintenanceInvoice.create({
            data: {
                ticketId: ticket.id,
                invoiceNumber: `MINV-${crypto.randomUUID()}`,
                description: req.body.description,
                amount: req.body.amount,
                status: 'PENDING'
            },
            include: invoiceInclude
        });

        await audit(
            tx,
            req,
            invoice.id,
            'MAINTENANCE_INVOICE_CREATED',
            {
                ticketId: ticket.id,
                amount: String(invoice.amount)
            }
        );

        return invoice;
    });

    return success(
        res,
        result,
        'Maintenance invoice submitted',
        201
    );
}

export async function listInvoices(req, res) {
    const statuses = [
        'PENDING',
        'APPROVED',
        'REJECTED',
        'PAID'
    ];

    const status = req.query.status;

    if (status && !statuses.includes(status)) {
        throw new ApiError(400, 'Invalid invoice status');
    }

    const page = Math.max(
        1,
        Math.min(10000, parseInt(req.query.page, 10) || 1)
    );

    const limit = Math.max(
        1,
        Math.min(100, parseInt(req.query.limit, 10) || 20)
    );

    const where = {
        ticket: ticketScope(req),
        ...(status ? { status } : {})
    };

    const [invoices, total] = await Promise.all([
        prisma.maintenanceInvoice.findMany({
            where,
            include: invoiceInclude,
            orderBy: { createdAt: 'desc' },
            skip: (page - 1) * limit,
            take: limit
        }),

        prisma.maintenanceInvoice.count({ where })
    ]);

    return success(res, {
        invoices,
        pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit)
        }
    });
}

export async function getInvoice(req, res) {
    const invoice = await findInvoice(prisma, req);

    return success(res, invoice);
}

export async function approveInvoice(req, res) {
    const result = await transaction(async tx => {
        const invoice = await findInvoice(tx, req);

        if (invoice.status !== 'PENDING') {
            throw new ApiError(
                409,
                'Only pending invoices can be approved'
            );
        }

        if (invoice.ticket.status !== 'CLOSED') {
            throw new ApiError(
                409,
                'Maintenance ticket must be closed before approval'
            );
        }

        const updated = await tx.maintenanceInvoice.update({
            where: { id: invoice.id },
            data: { status: 'APPROVED' },
            include: invoiceInclude
        });

        await audit(
            tx,
            req,
            invoice.id,
            'MAINTENANCE_INVOICE_APPROVED',
            {
                amount: String(invoice.amount)
            }
        );

        return updated;
    });

    return success(res, result, 'Invoice approved');
}

export async function rejectInvoice(req, res) {
    const result = await transaction(async tx => {
        const invoice = await findInvoice(tx, req);

        if (invoice.status !== 'PENDING') {
            throw new ApiError(
                409,
                'Only pending invoices can be rejected'
            );
        }

        const updated = await tx.maintenanceInvoice.update({
            where: { id: invoice.id },
            data: { status: 'REJECTED' },
            include: invoiceInclude
        });

        await audit(
            tx,
            req,
            invoice.id,
            'MAINTENANCE_INVOICE_REJECTED',
            {
                reason: req.body.reason
            }
        );

        return updated;
    });

    return success(res, result, 'Invoice rejected');
}

export async function payInvoice(req, res) {
    const result = await transaction(async tx => {
        const invoice = await findInvoice(tx, req);

        if (invoice.status === 'PAID') {
            if (!invoice.expense) {
                throw new ApiError(
                    409,
                    'Paid invoice requires financial reconciliation'
                );
            }

            return {
                invoice,
                expense: invoice.expense,
                alreadyPaid: true
            };
        }

        if (invoice.status !== 'APPROVED') {
            throw new ApiError(
                409,
                'Invoice must be approved before payment'
            );
        }

        const paidAt = new Date();

        const propertyId =
            invoice.ticket.unit.building.property.id;

        const expense = await tx.expense.create({
            data: {
                propertyId,
                maintenanceInvoiceId: invoice.id,
                category: 'MAINTENANCE',
                description: invoice.description,
                amount: invoice.amount,
                expenseDate: paidAt
            }
        });

        const updated = await tx.maintenanceInvoice.update({
            where: { id: invoice.id },
            data: {
                status: 'PAID',
                paidAt
            },
            include: invoiceInclude
        });

        await audit(
            tx,
            req,
            invoice.id,
            'MAINTENANCE_INVOICE_PAID',
            {
                expenseId: expense.id,
                propertyId,
                amount: String(invoice.amount),
                method: 'MANUAL'
            }
        );

        return {
            invoice: updated,
            expense,
            alreadyPaid: false
        };
    });

    return success(
        res,
        result,
        result.alreadyPaid
            ? 'Invoice already paid'
            : 'Payment recorded and property expense created'
    );
}
