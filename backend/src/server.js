import { startNotificationScheduler, stopNotificationScheduler } from './modules/notifications/notification.scheduler.js';
import dotenv from 'dotenv';
import app from './app.js';
import prisma from './config/database.js';

import {
    startBillingScheduler,
    stopBillingScheduler
} from './workers/billing.scheduler.js';

dotenv.config();

const PORT = process.env.PORT || 5001;

let shuttingDown = false;

const server = app.listen(PORT, async () => {
    console.log('========================================');
    console.log('       LEASELOOP BACKEND STARTED        ');
    console.log('========================================');
    console.log(`Environment: ${process.env.NODE_ENV}`);
    console.log(`Server: http://localhost:${PORT}`);
    console.log(`Health: http://localhost:${PORT}/api/health`);
    console.log('========================================');

    try {
        startNotificationScheduler();
    } catch (error) {
        console.error("[Notifications] Startup failed:", 'OPERATION_FAILED');
    }

    try {
        await startBillingScheduler();

    } catch (error) {
        console.error(
            '[Billing] Scheduler startup failed:',
            'OPERATION_FAILED'
        );
    }
});

const shutdown = () => {
    if (shuttingDown) return;

    shuttingDown = true;

    console.log('Shutting down LeaseLoop server...');


    stopNotificationScheduler();

    const timeout = setTimeout(() => {
        console.error('Graceful shutdown timed out');
        process.exit(1);
    }, 15000);

    timeout.unref();

    server.close(async () => {
        try {
            await stopBillingScheduler();
            await prisma.$disconnect();
            clearTimeout(timeout);

            console.log('LeaseLoop server stopped');

            process.exit(0);
        } catch (error) {
            console.error('Shutdown failed:', 'OPERATION_FAILED');
            process.exit(1);
        }
    });
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
