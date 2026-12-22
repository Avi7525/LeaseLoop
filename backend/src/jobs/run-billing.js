import prisma from '../config/database.js';
import { runBillingJob } from './billing.job.js';

try {
    const result = await runBillingJob();

    console.log('\nLEASELOOP RECURRING BILLING RESULTS');

    console.table(result);

    if (result.failed > 0) {
        process.exitCode = 1;
    }

} catch (error) {
    console.error('[Billing] Manual billing execution failed');
    process.exitCode = 1;

} finally {
    await prisma.$disconnect();
}
