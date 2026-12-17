import prisma from '../../config/database.js';

import {
    ApiError,
    success
} from '../../utils/api.js';

import {
    ticketScope
} from './maintenance.controller.js';

import {
    canTransition
} from './maintenance.utils.js';

const transaction = callback =>
    prisma.$transaction(callback, {
        isolationLevel: 'Serializable'
    });

async function findTicket(tx, req) {
    const ticket = await tx.maintenanceTicket.findFirst({
        where: {
            id: req.params.id,
            ...ticketScope(req)
        }
    });

    if (!ticket) {
        throw new ApiError(
            404,
            'Maintenance ticket not found'
        );
    }

    return ticket;
}

async function recordUpdate(
    tx,
    req,
    ticketId,
    message,
    status
) {
    return tx.maintenanceUpdate.create({
        data: {
            ticketId,
            authorId: req.user.id,
            message,
            status
        }
    });
}

async function recordAudit(
    tx,
    req,
    ticketId,
    action,
    metadata
) {
    return tx.auditLog.create({
        data: {
            organizationId: req.organizationId,
            userId: req.user.id,
            action,
            entity: 'MaintenanceTicket',
            entityId: ticketId,
            metadata
        }
    });
}

export async function assignContractor(req, res) {
    const result = await transaction(async tx => {
        const ticket = await findTicket(tx, req);

        if (!['OPEN', 'ASSIGNED'].includes(ticket.status)) {
            throw new ApiError(
                409,
                'Ticket cannot be assigned in its current status'
            );
        }

        const contractor = await tx.contractor.findFirst({
            where: {
                id: req.body.contractorId,
                organizationId: req.organizationId,
                isAvailable: true
            }
        });

        if (!contractor) {
            throw new ApiError(
                404,
                'Available contractor not found'
            );
        }

        const updated = await tx.maintenanceTicket.update({
            where: {
                id: ticket.id
            },
            data: {
                contractorId: contractor.id,
                status: 'ASSIGNED',

                ...(req.body.estimatedCost !== undefined
                    ? {
                        estimatedCost:
                            req.body.estimatedCost
                    }
                    : {})
            },
            include: {
                contractor: true
            }
        });

        await recordUpdate(
            tx,
            req,
            ticket.id,
            `Contractor assigned: ${contractor.name}`,
            'ASSIGNED'
        );

        await recordAudit(
            tx,
            req,
            ticket.id,
            'MAINTENANCE_CONTRACTOR_ASSIGNED',
            {
                contractorId: contractor.id,
                previousContractorId:
                    ticket.contractorId
            }
        );

        return updated;
    });

    return success(
        res,
        result,
        'Contractor assigned successfully'
    );
}

export async function updateTicketStatus(req, res) {
    const result = await transaction(async tx => {
        const ticket = await findTicket(tx, req);

        const nextStatus = req.body.status;

        if (!canTransition(ticket.status, nextStatus)) {
            throw new ApiError(
                409,
                `Invalid transition: ${ticket.status} to ${nextStatus}`
            );
        }

        if (nextStatus === 'ASSIGNED') {
            throw new ApiError(
                400,
                'Use the contractor assignment endpoint'
            );
        }

        if (req.user.role === 'CONTRACTOR') {
            const allowed = [
                'IN_PROGRESS',
                'ON_HOLD',
                'RESOLVED'
            ];

            if (!allowed.includes(nextStatus)) {
                throw new ApiError(
                    403,
                    'Contractor cannot perform this transition'
                );
            }
        }

        if (
            ['IN_PROGRESS', 'RESOLVED'].includes(nextStatus) &&
            !ticket.contractorId
        ) {
            throw new ApiError(
                409,
                'Contractor assignment required'
            );
        }

        const updated = await tx.maintenanceTicket.update({
            where: {
                id: ticket.id
            },
            data: {
                status: nextStatus,

                ...(nextStatus === 'RESOLVED'
                    ? { resolvedAt: new Date() }
                    : {}),

                ...(nextStatus === 'IN_PROGRESS'
                    ? { resolvedAt: null }
                    : {})
            }
        });

        await recordUpdate(
            tx,
            req,
            ticket.id,
            req.body.message,
            nextStatus
        );

        await recordAudit(
            tx,
            req,
            ticket.id,
            'MAINTENANCE_STATUS_CHANGED',
            {
                previousStatus: ticket.status,
                newStatus: nextStatus
            }
        );

        return updated;
    });

    return success(
        res,
        result,
        'Ticket status updated'
    );
}

export async function addTicketUpdate(req, res) {
    const result = await transaction(async tx => {
        const ticket = await findTicket(tx, req);

        if (
            ['CLOSED', 'CANCELLED'].includes(ticket.status)
        ) {
            throw new ApiError(
                409,
                'Ticket is no longer active'
            );
        }

        return recordUpdate(
            tx,
            req,
            ticket.id,
            req.body.message,
            ticket.status
        );
    });

    return success(
        res,
        result,
        'Maintenance update added',
        201
    );
}

export async function updatePriority(req, res) {
    const result = await transaction(async tx => {
        const ticket = await findTicket(tx, req);

        if (
            ['CLOSED', 'CANCELLED'].includes(ticket.status)
        ) {
            throw new ApiError(
                409,
                'Ticket is no longer active'
            );
        }

        const updated = await tx.maintenanceTicket.update({
            where: {
                id: ticket.id
            },
            data: {
                priority: req.body.priority
            }
        });

        await recordUpdate(
            tx,
            req,
            ticket.id,
            `Priority changed from ${ticket.priority} to ${req.body.priority}`,
            ticket.status
        );

        await recordAudit(
            tx,
            req,
            ticket.id,
            'MAINTENANCE_PRIORITY_CHANGED',
            {
                previousPriority: ticket.priority,
                newPriority: req.body.priority
            }
        );

        return updated;
    });

    return success(
        res,
        result,
        'Ticket priority updated'
    );
}
