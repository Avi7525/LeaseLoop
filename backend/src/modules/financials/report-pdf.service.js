import PDFDocument from 'pdfkit';
import Decimal from 'decimal.js';

function formatMoney(value, currency = 'USD') {
    const amount = new Decimal(value ?? 0);

    return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency
    }).format(amount.toNumber());
}

export function generateFinancialStatementPDF(report) {
    return new Promise((resolve, reject) => {
        const doc = new PDFDocument({
            size: 'A4',
            margin: 45,
            info: {
                Title: 'LeaseLoop Monthly Financial Statement',
                Author: 'LeaseLoop',
                Subject: 'Property Financial Report'
            }
        });

        const chunks = [];

        doc.on('data', chunk => chunks.push(chunk));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);

        const data = report.reportData ?? {};
        const currency = data.currency ?? 'USD';

        const navy = '#142B49';
        const blue = '#2563EB';
        const gray = '#64748B';
        const dark = '#1E293B';

        const left = 45;
        const width = doc.page.width - 90;

        function money(value) {
            return formatMoney(value, currency);
        }

        function section(title) {
            doc.moveDown(0.8);

            doc.font('Helvetica-Bold')
                .fontSize(12)
                .fillColor(navy)
                .text(title);

            doc.moveDown(0.5);
        }

        function row(label, value, emphasized = false) {
            const y = doc.y;

            doc.font(
                emphasized
                    ? 'Helvetica-Bold'
                    : 'Helvetica'
            );

            doc.fontSize(10)
                .fillColor(dark)
                .text(label, left, y, {
                    width: width * 0.60
                });

            const labelEnd = doc.y;

            doc.text(
                String(value),
                left + width * 0.60,
                y,
                {
                    width: width * 0.40,
                    align: 'right'
                }
            );

            doc.y = Math.max(labelEnd, doc.y) + 7;
            doc.x = left;
        }

        doc.rect(0, 0, doc.page.width, 110)
            .fill(navy);

        doc.fillColor('#FFFFFF')
            .font('Helvetica-Bold')
            .fontSize(28)
            .text('LeaseLoop', left, 25);

        doc.font('Helvetica')
            .fontSize(12)
            .text(
                'Property Management & Financial Analytics',
                left,
                65
            );

        doc.x = left;
        doc.y = 135;

        doc.font('Helvetica-Bold')
            .fontSize(20)
            .fillColor(navy)
            .text('Monthly Financial Statement');

        doc.moveDown(0.4);

        doc.font('Helvetica')
            .fontSize(10)
            .fillColor(gray)
            .text(`Reporting period: ${report.period}`);

        doc.text('Accounting basis: Cash');

        doc.text(
            `Generated: ${new Date(report.generatedAt)
                .toISOString().slice(0, 10)} UTC`
        );

        section('Property Information');

        row(
            'Property',
            report.property?.name ??
            data.propertyName ??
            'Not available'
        );

        row(
            'Owner',
            report.owner?.name ?? 'Not available'
        );

        row('Currency', currency);

        section('Financial Summary');

        row('Gross rental income', money(report.totalIncome));

        row(
            'Operating expenses',
            money(report.totalExpenses)
        );

        row(
            'Management fee',
            money(data.managementFee)
        );

        row(
            'Net income',
            money(report.netIncome),
            true
        );

        const boxY = doc.y + 5;

        doc.roundedRect(left, boxY, width, 60, 6)
            .fill('#EFF6FF');

        doc.fillColor(navy)
            .font('Helvetica')
            .fontSize(10)
            .text(
                'Property-level distributable income',
                left + 15,
                boxY + 10
            );

        doc.fillColor(blue)
            .font('Helvetica-Bold')
            .fontSize(21)
            .text(
                money(data.distributableAmount),
                left + 15,
                boxY + 27
            );

        doc.x = left;
        doc.y = boxY + 70;

        section('Operating Expense Breakdown');

        const expenses = data.expenseBreakdown ?? [];

        if (expenses.length === 0) {
            row('No recorded expenses', money(0));
        } else {
            for (const expense of expenses) {
                row(
                    expense.category.replaceAll('_', ' '),
                    money(expense.amount)
                );
            }
        }

        if (doc.y > 650) {
            doc.addPage();
        }

        section('Occupancy Snapshot');

        row(
            'Total active units',
            data.occupancy?.totalUnits ?? 0
        );

        row(
            'Occupied units',
            data.occupancy?.occupiedUnits ?? 0
        );

        row(
            'Occupancy rate',
            `${report.occupancyRate ?? 0}%`
        );

        row(
            'Successful rental payments',
            data.paymentCount ?? 0
        );

        doc.moveDown(1);

        doc.font('Helvetica')
            .fontSize(8)
            .fillColor(gray)
            .text(
                'Occupancy reflects the snapshot recorded when this report was generated. Property-level distributable income is not confirmation of an owner payout.'
            );

        doc.moveDown(0.5);

        doc.text(
            'Current-month statements are provisional. This document is generated by the LeaseLoop demonstration system.'
        );

        doc.moveDown(0.5);

        doc.text(`Report reference: ${report.id}`);

        doc.end();
    });
}
