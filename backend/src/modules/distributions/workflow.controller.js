import prisma from '../../config/database.js';
import Decimal from 'decimal.js';

import {
    ApiError,
    success
} from '../../utils/api.js';

import {
    distributionScope
} from './distribution.controller.js';

import {
    buildOwnerDistribution
} from './distribution.service.js';

import {
    canTransitionDistribution
} from './distribution.utils.js';

import {
    getCurrentPeriod
} from '../financials/financial.utils.js';

function requireCompletedPeriod(period) {
    if (period >= getCurrentPeriod()) {
        throw new ApiError(
            409,
            'Only completed monthly periods can be approved or paid'
        );
    }
}

function verifyCalculation(distribution, calculation) {
    const fields = [
        'grossIncome',
        'totalExpenses',
        'managementFee',
        'netAmount'
    ];

    for (const field of fields) {
        if (
            !new Decimal(distribution[field])
                .equals(calculation[field])
        ) {
            throw new ApiError(
                409,
                'Financial amounts have changed. Distribution requires reconciliation'
            );
        }
    }
}

export async function approveDistribution(req, res) {
    const result = await prisma.$transaction(
        async tx => {
            const distribution =
                await tx.distribution.findFirst({
                    where: {
                        id: req.params.id,
                        ...distributionScope(req)
                    }
                });

            if (!distribution) {
                throw new ApiError(
                    404,
                    'Distribution not found'
                );
            }

            if (!canTransitionDistribution(
                distribution.status,
                'APPROVED'
            )) {
                throw new ApiError(
                    409,
                    'Only pending distributions can be approved'
                );
            }

            requireCompletedPeriod(
                distribution.period
            );

            const calculation =
                await buildOwnerDistribution(
                    tx,
                    req.organizationId,
                    distribution.ownerId,
                    distribution.period
                );

            verifyCalculation(
                distribution,
                calculation
            );

            const updated =
                await tx.distribution.update({
                    where: {
                        id: distribution.id
                    },
                    data: {
                        status: 'APPROVED'
                    }
                });

            await tx.auditLog.create({
                data: {
                    organizationId: req.organizationId,
                    userId: req.user.id,
                    action: 'DISTRIBUTION_APPROVED',
                    entity: 'Distribution',
                    entityId: updated.id,
                    metadata: {
                        ownerId: updated.ownerId,
                        period: updated.period,
                        netAmount:
                            updated.netAmount.toFixed(2)
                    }
                }
            });

            return updated;
        },
        {
            isolationLevel: 'Serializable'
        }
    );

    return success(
        res,
        result,
        'Distribution approved'
    );
}

export async function confirmDistributionPayout(req, res) {
    const result = await prisma.$transaction(
        async tx => {
            const distribution =
                await tx.distribution.findFirst({
                    where: {
                        id: req.params.id,
                        ...distributionScope(req)
                    }
                });

            if (!distribution) {
                throw new ApiError(
                    404,
                    'Distribution not found'
                );
            }

            if (distribution.status === 'PAID') {
                return {
                    distribution,
                    alreadyPaid: true
                };
            }

            if (!canTransitionDistribution(
                distribution.status,
                'PAID'
            )) {
                throw new ApiError(
                    409,
                    'Distribution must be approved before payout'
                );
            }

            requireCompletedPeriod(
                distribution.period
            );

            const calculation =
                await buildOwnerDistribution(
                    tx,
                    req.organizationId,
                    distribution.ownerId,
                    distribution.period
                );

            verifyCalculation(
                distribution,
                calculation
            );

            const updated =
                await tx.distribution.update({
                    where: {
                        id: distribution.id
                    },
                    data: {
                        status: 'PAID',
                        paidAt: new Date()
                    }
                });

            await tx.auditLog.create({
                data: {
                    organizationId: req.organizationId,
                    userId: req.user.id,
                    action: 'DISTRIBUTION_PAID',
                    entity: 'Distribution',
                    entityId: updated.id,
                    metadata: {
                        ownerId: updated.ownerId,
                        period: updated.period,
                        netAmount:
                            updated.netAmount.toFixed(2),
                        method: 'MANUAL',
                        confirmed: true
                    }
                }
            });

            return {
                distribution: updated,
                alreadyPaid: false
            };
        },
        {
            isolationLevel: 'Serializable'
        }
    );

    return success(
        res,
        result,
        result.alreadyPaid
            ? 'Distribution already settled'
            : 'Manual distribution settlement recorded'
    );
}
