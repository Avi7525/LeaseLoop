import prisma from '../../config/database.js';

import {
    ApiError,
    success
} from '../../utils/api.js';

import {
    getCurrentPeriod,
    getPeriodRange
} from '../financials/financial.utils.js';

import {
    buildOwnerDashboard
} from './owner-dashboard.service.js';

export async function getOwnerDashboard(req, res) {
    const period =
        req.query.period ?? getCurrentPeriod();

    if (typeof period !== 'string') {
        throw new ApiError(
            400,
            'Invalid reporting period'
        );
    }

    try {
        getPeriodRange(period);
    } catch {
        throw new ApiError(
            400,
            'Reporting period must use YYYY-MM format'
        );
    }

    if (period > getCurrentPeriod()) {
        throw new ApiError(
            400,
            'Future reporting periods are not allowed'
        );
    }

    const dashboard = await prisma.$transaction(
        tx => buildOwnerDashboard(
            tx,
            req.organizationId,
            req.user.id,
            period
        ),
        {
            isolationLevel: 'RepeatableRead'
        }
    );

    return success(
        res,
        dashboard,
        'Owner dashboard retrieved successfully'
    );
}
