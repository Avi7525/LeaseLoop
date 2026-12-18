import prisma from '../../config/database.js';

import {
    ApiError
} from '../../utils/api.js';

import {
    financialPropertyScope
} from './expense.controller.js';

import {
    generateFinancialStatementPDF
} from './report-pdf.service.js';

export async function downloadFinancialReportPDF(req, res) {
    const where = {
        id: req.params.id,

        property: financialPropertyScope(req),

        ...(req.user.role === 'OWNER'
            ? {
                owner: {
                    userId: req.user.id,
                    organizationId: req.organizationId
                }
            }
            : {})
    };

    const report = await prisma.financialReport.findFirst({
        where,

        include: {
            property: {
                select: {
                    id: true,
                    name: true,
                    city: true
                }
            },

            owner: {
                select: {
                    id: true,
                    name: true
                }
            }
        }
    });

    if (!report) {
        throw new ApiError(
            404,
            'Financial report not found'
        );
    }

    const pdf = await generateFinancialStatementPDF(
        report
    );

    const filename =
        `LeaseLoop-Statement-${report.period}-${report.id.slice(0, 8)}.pdf`;

    res.setHeader(
        'Content-Type',
        'application/pdf'
    );

    res.setHeader(
        'Content-Disposition',
        `attachment; filename="${filename}"`
    );

    res.setHeader(
        'Content-Length',
        pdf.length
    );

    res.setHeader(
        'Cache-Control',
        'private, no-store'
    );

    return res.status(200).send(pdf);
}
