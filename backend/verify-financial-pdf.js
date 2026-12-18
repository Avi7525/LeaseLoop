import prisma from './src/config/database.js';

import {
    generateFinancialStatementPDF
} from './src/modules/financials/report-pdf.service.js';

import {
    mkdir,
    writeFile
} from 'node:fs/promises';

try {
    const report = await prisma.financialReport.findFirst({
        where: {
            property: {
                organization: {
                    slug: 'leaseloop-demo'
                }
            }
        },

        orderBy: {
            generatedAt: 'desc'
        },

        include: {
            property: true,
            owner: true
        }
    });

    if (!report) {
        throw new Error(
            'No saved financial report found'
        );
    }

    const pdf = await generateFinancialStatementPDF(
        report
    );

    if (pdf.subarray(0, 5).toString() !== '%PDF-') {
        throw new Error('Invalid PDF signature');
    }

    const directory = '../screenshots/financials';

    await mkdir(directory, {
        recursive: true
    });

    const filename =
        `${directory}/financial-statement-${report.period}.pdf`;

    await writeFile(filename, pdf);

    console.table({
        reportId: report.id,
        property: report.property.name,
        owner: report.owner.name,
        period: report.period,
        grossIncome: String(report.totalIncome),
        expenses: String(report.totalExpenses),
        managementFee: report.reportData.managementFee,
        netIncome: String(report.netIncome),
        distributableAmount:
            report.reportData.distributableAmount,
        pdfBytes: pdf.length,
        filename
    });

    console.log('FINANCIAL STATEMENT PDF GENERATED');

} catch (error) {
    console.error(error);
    process.exitCode = 1;
} finally {
    await prisma.$disconnect();
}
