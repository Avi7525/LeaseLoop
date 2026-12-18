import notificationRoutes from './modules/notifications/notification.routes.js';
import dashboardRoutes from './modules/dashboard/dashboard.routes.js';
import analyticsRoutes from './modules/analytics/analytics.routes.js';
import distributionRoutes from './modules/distributions/distribution.routes.js';
import reportRoutes from './modules/financials/report.routes.js';
import expenseRoutes from './modules/financials/expense.routes.js';
import maintenanceInvoiceRoutes from './modules/maintenance-invoices/invoice.routes.js';
import maintenanceRoutes from './modules/maintenance/maintenance.routes.js';
import paymentRoutes from './modules/payments/payment.routes.js';
import { stripeWebhook } from './modules/payments/webhook.controller.js';
import billingRoutes from './modules/billing/billing.routes.js';
import lifecycleRoutes from './modules/leases/lifecycle.routes.js';
import leaseRoutes from './modules/leases/lease.routes.js';
import applicationRoutes from './modules/applications/application.routes.js';
import propertyRoutes from './modules/properties/property.routes.js';
import authRoutes from './modules/auth/auth.routes.js';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import dotenv from 'dotenv';
import { rateLimit } from 'express-rate-limit';

dotenv.config();

const app = express();

app.use(helmet());

app.use(cors({
    origin: process.env.CLIENT_URL || 'http://localhost:5174',
    credentials: true
}));

app.post('/api/payments/webhook', express.raw({ type: 'application/json', limit: '2mb' }), stripeWebhook);

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(morgan('dev'));

app.use('/api', rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: true,
    legacyHeaders: false
}));

app.get('/', (req, res) => {
    res.json({
        success: true,
        application: 'LeaseLoop API',
        version: '1.0.0'
    });
});

app.get('/api/health', (req, res) => {
    res.status(200).json({
        success: true,
        service: 'LeaseLoop Backend',
        status: 'healthy',
        timestamp: new Date().toISOString(),
        uptime: process.uptime()
    });
});

app.use('/api/auth', authRoutes);

app.use('/api/applications', applicationRoutes);
app.use('/api/leases', lifecycleRoutes);
app.use('/api/leases', leaseRoutes);
app.use('/api/billing', billingRoutes);
app.use('/api/payments', paymentRoutes);

app.use('/api/maintenance', maintenanceRoutes);
app.use('/api/maintenance-invoices', maintenanceInvoiceRoutes);
app.use('/api/expenses', expenseRoutes);
app.use('/api/financial-reports', reportRoutes);
app.use('/api/distributions', distributionRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api', propertyRoutes);

app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: 'Route not found'
    });
});

app.use((err, req, res, next) => {
    if (err.code === 'P2034') {
        return res.status(409).json({
            success: false,
            message: 'Concurrent update detected. Please retry.'
        });
    }

        if (err.code === 'P2002') {
        return res.status(409).json({
            success: false,
            message: 'A record with these details already exists'
        });
    }

    if (err.code === 'P2025') {
        return res.status(404).json({
            success: false,
            message: 'Record not found'
        });
    }

    console.error(err);

    res.status(err.status || 500).json({
        success: false,
        message: process.env.NODE_ENV === 'production'
            ? 'Request failed'
            : err.message
    });
});

export default app;
