import { Router } from 'express';

import {
    authenticate,
    authorize,
    requireOrganization
} from '../../middleware/auth.middleware.js';

import {
    validate
} from '../../middleware/validate.middleware.js';

import {
    asyncHandler
} from '../../utils/api.js';

import {
    generateReportSchema
} from './report.validation.js';

import {
    generateReport,
    listReports,
    getReport
} from './report.controller.js';

import {
    downloadFinancialReportPDF
} from './report-pdf.controller.js';

const router = Router();

router.use(
    authenticate,
    requireOrganization
);

router.post(
    '/generate',
    authorize('ADMIN', 'MANAGER'),
    validate(generateReportSchema),
    asyncHandler(generateReport)
);

router.get(
    '/',
    authorize('ADMIN', 'MANAGER', 'OWNER'),
    asyncHandler(listReports)
);

router.get(
    '/:id/pdf',
    authorize('ADMIN', 'MANAGER', 'OWNER'),
    asyncHandler(downloadFinancialReportPDF)
);

router.get(
    '/:id',
    authorize('ADMIN', 'MANAGER', 'OWNER'),
    asyncHandler(getReport)
);

export default router;
