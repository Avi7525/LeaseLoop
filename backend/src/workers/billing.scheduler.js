import { runBillingJob } from '../jobs/billing.job.js';

let timer;
let running = false;

async function executeBilling() {
    if (running) {
        console.log('[Billing] Previous job still running');
        return;
    }

    running = true;

    try {
        const result = await runBillingJob();

        console.log('[Billing] Job completed', result);

    } catch (error) {
        console.error('[Billing] Job failed:', error.message);

    } finally {
        running = false;
    }
}

export function startBillingScheduler() {
    if (timer) return;

    if (process.env.BILLING_SCHEDULER_ENABLED !== 'true') {
        console.log('[Billing] Scheduler disabled');
        return;
    }

    const minutes = Number(
        process.env.BILLING_INTERVAL_MINUTES || 60
    );

    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 1440) {
        throw new Error('Invalid billing interval');
    }

    console.log(
        `[Billing] Scheduler enabled: every ${minutes} minutes`
    );

    timer = setInterval(
        executeBilling,
        minutes * 60000
    );

    timer.unref();

    void executeBilling();
}

export function stopBillingScheduler() {
    if (timer) {
        clearInterval(timer);
        timer = undefined;
    }
}
