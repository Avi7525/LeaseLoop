import {
    runBusinessNotifications
} from './business-notification.service.js';

let timer;
let running = false;

async function tick() {
    if (running) return;

    running = true;

    try {
        const result = await runBusinessNotifications();
        console.log('[Notifications]', result);
    } catch (error) {
        console.error('[Notifications]', 'OPERATION_FAILED');
    } finally {
        running = false;
    }
}

export function startNotificationScheduler() {
    if (process.env.NOTIFICATION_SCHEDULER_ENABLED === 'false') {
        return;
    }

    if (timer) return;

    timer = setInterval(tick, 60 * 60 * 1000);
    timer.unref();

    console.log('[Notifications] Scheduler enabled');
    void tick();
}

export function stopNotificationScheduler() {
    if (timer) clearInterval(timer);
    timer = undefined;
}
