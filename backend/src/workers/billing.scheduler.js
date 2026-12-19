import { Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import { runBillingJob } from '../jobs/billing.job.js';

const QUEUE_NAME =
    process.env.BILLING_QUEUE_NAME || 'leaseloop-billing';const SCHEDULER_ID = 'recurring-rent-billing';

let queue;
let worker;
let queueRedis;
let workerRedis;
let startup;

async function initializeScheduler() {
    if (process.env.BILLING_SCHEDULER_ENABLED !== 'true') {
        console.log('[Billing] Scheduler disabled');
        return;
    }

    const redisUrl = process.env.REDIS_URL;

    if (!redisUrl) {
        throw new Error('REDIS_URL is required');
    }

    const minutes = Number(
        process.env.BILLING_INTERVAL_MINUTES || 60
    );

    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 1440) {
        throw new Error('Invalid billing interval');
    }

    queueRedis = new Redis(redisUrl, {
        maxRetriesPerRequest: 1,
        connectTimeout: 10000
    });

    workerRedis = new Redis(redisUrl, {
        maxRetriesPerRequest: null,
        connectTimeout: 10000
    });

    queueRedis.on('error', () => {
        console.error('[Billing] Queue Redis connection error');
    });

    workerRedis.on('error', () => {
        console.error('[Billing] Worker Redis connection error');
    });

    queue = new Queue(QUEUE_NAME, {
        connection: queueRedis
    });

    queue.on('error', error => {
        console.error('[Billing] Queue error:', error.message);
    });

    await queue.waitUntilReady();

    await queue.setGlobalConcurrency(1);

    worker = new Worker(
        QUEUE_NAME,
        async job => {
            console.log('[Billing] Processing job:', job.id);

            const result = await runBillingJob();

            if (Number(result?.failed || 0) > 0) {
                throw new Error(
                    `Billing completed with ${result.failed} failed operations`
                );
            }

            return result;
        },
        {
            connection: workerRedis,
            concurrency: 1,
            autorun: false,
            lockDuration: 60000,
            maxStalledCount: 2
        }
    );

    worker.on('completed', job => {
        console.log('[Billing] Job completed:', job.id);
    });

    worker.on('failed', (job, error) => {
        console.error(
            '[Billing] Job failed:',
            job?.id,
            error.message
        );
    });

    worker.on('error', error => {
        console.error('[Billing] Worker error:', error.message);
    });

    await worker.waitUntilReady();

    await queue.upsertJobScheduler(
        SCHEDULER_ID,
        {
            every: minutes * 60000
        },
        {
            name: 'generate-rent-invoices',
            data: {},
            opts: {
                attempts: 5,
                backoff: {
                    type: 'exponential',
                    delay: 5000
                },
                removeOnComplete: {
                    age: 86400,
                    count: 100
                },
                removeOnFail: {
                    age: 604800,
                    count: 100
                }
            }
        }
    );

    void worker.run().catch(error => {
        console.error('[Billing] Worker stopped:', error.message);
    });

    console.log(
        `[Billing] BullMQ scheduler enabled: every ${minutes} minutes`
    );
}

async function closeResources() {
    try {
        await worker?.close();
    } finally {
        try {
            await queue?.close();
        } finally {
            workerRedis?.disconnect();
            queueRedis?.disconnect();

            worker = undefined;
            queue = undefined;
            workerRedis = undefined;
            queueRedis = undefined;
        }
    }
}

export function startBillingScheduler() {
    if (!startup) {
        startup = initializeScheduler().catch(async error => {
            await closeResources();
            startup = undefined;
            throw error;
        });
    }

    return startup;
}

export async function stopBillingScheduler() {
    try {
        await startup;
    } catch {
        // Startup failure already handled.
    }

    await closeResources();
    startup = undefined;

    console.log('[Billing] BullMQ scheduler stopped');
}
