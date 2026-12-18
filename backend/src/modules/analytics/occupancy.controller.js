import prisma from '../../config/database.js';

import {
    success
} from '../../utils/api.js';

import {
    financialPropertyScope
} from '../financials/expense.controller.js';

import {
    buildPortfolioAnalytics
} from './occupancy.service.js';

export async function getOccupancyAnalytics(req, res) {
    const scope = {
        ...financialPropertyScope(req),
        isActive: true
    };

    const analytics = await prisma.$transaction(
        async tx => {
            return buildPortfolioAnalytics(
                tx,
                scope
            );
        },
        {
            isolationLevel: 'RepeatableRead'
        }
    );

    return success(
        res,
        analytics,
        'Occupancy analytics retrieved'
    );
}
