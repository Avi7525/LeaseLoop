import PDFDocument from 'pdfkit';
import prisma from '../../config/database.js';
import { ApiError } from '../../utils/api.js';

export async function downloadReceipt(req, res) {
    const payment = await prisma.payment.findFirst({
        where: {
            id: req.params.id,
            invoice: {
                lease: {
                    tenant: {
                        organizationId: req.organizationId,
                        ...(req.user.role === 'TENANT'
                            ? { userId: req.user.id }
                            : {})
                    },
                    unit: {
                        building: {
                            property: {
                                organizationId: req.organizationId,
                                ...(req.user.role === 'MANAGER'
                                    ? { managerId: req.user.id }
                                    : {})
                            }
                        }
                    }
                }
            }
        },
        include: {
            invoice: {
                include: {
                    lease: {
                        include: {
                            tenant: true,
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
                }
            }
        }
    });

    if (!payment) {
        throw new ApiError(404, 'Payment not found');
    }

    if (payment.status !== 'SUCCEEDED') {
        throw new ApiError(
            400,
            'Receipts are available only for successful payments'
        );
    }

    const invoice = payment.invoice;
    const lease = invoice.lease;
    const tenant = lease.tenant;
    const unit = lease.unit;
    const property = unit.building.property;

    const currency = payment.currency.toUpperCase();

    const formatMoney = value =>
        new Intl.NumberFormat('en-US', {
            style: 'currency',
            currency
        }).format(Number(value));

    const outstanding = invoice.totalAmount.minus(
        invoice.amountPaid
    );

    const doc = new PDFDocument({
        size: 'A4',
        margin: 50,
        info: {
            Title: 'LeaseLoop Payment Receipt',
            Author: 'LeaseLoop'
        }
    });

    res.setHeader('Content-Type', 'application/pdf');

    res.setHeader(
        'Content-Disposition',
        `attachment; filename="receipt-${payment.id}.pdf"`
    );

    res.setHeader('Cache-Control', 'private, no-store');

    doc.on('error', error => res.destroy(error));

    doc.pipe(res);

    doc.fillColor('#0F172A')
        .fontSize(30)
        .text('LeaseLoop');

    doc.fontSize(11)
        .fillColor('#64748B')
        .text('Property Management Platform');

    doc.moveDown(2);

    doc.fillColor('#0F172A')
        .fontSize(22)
        .text('PAYMENT RECEIPT');

    doc.moveDown();

    doc.fillColor('#15803D')
        .fontSize(14)
        .text('PAYMENT SUCCESSFUL');

    doc.moveDown(1.5);

    const field = (label, value) => {
        doc.fontSize(10)
            .fillColor('#64748B')
            .text(label);

        doc.fontSize(12)
            .fillColor('#0F172A')
            .text(String(value));

        doc.moveDown(0.6);
    };

    field('Receipt Reference', payment.id);
    field('Invoice Number', invoice.invoiceNumber);

    field(
        'Payment Date (UTC)',
        payment.paidAt
            ? payment.paidAt.toISOString()
            : 'Not recorded'
    );

    field(
        'Tenant',
        `${tenant.firstName} ${tenant.lastName}`
    );

    field('Property', property.name);
    field('Building / Unit',
        `${unit.building.name} / ${unit.unitNumber}`
    );

    field('Billing Period', invoice.billingPeriod);
    field('Payment Method', payment.method);

    doc.moveDown();

    doc.fontSize(18)
        .fillColor('#15803D')
        .text(`Payment Received: ${formatMoney(payment.amount)}`);

    doc.moveDown();

    field('Current Invoice Total', formatMoney(invoice.totalAmount));
    field('Current Total Paid', formatMoney(invoice.amountPaid));
    field('Current Outstanding Balance', formatMoney(outstanding));
    field('Current Invoice Status', invoice.status);

    doc.moveDown();

    doc.fontSize(9)
        .fillColor('#64748B')
        .text(
            'SANDBOX DEMONSTRATION - No real funds transferred.',
            { align: 'center' }
        );

    doc.end();
}
