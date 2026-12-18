import nodeHttp from 'node:http';
import { verifyBrowser } from './verify-browser-workspaces.js';
import prisma from './src/config/database.js';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

import {
    notifyOnce,
    eventId
} from './src/modules/notifications/business-notification.service.js';

const contract = JSON.parse(
    readFileSync(
        new URL(
            '../frontend/src/leaseloop/contract.json',
            import.meta.url
        ),
        'utf8'
    )
);

const BASE = 'http://127.0.0.1:5001/api';

const password = process.env.LEASELOOP_TEST_PASSWORD;

const timings = [];
let passed = 0;
let failed = 0;
let fixtureId;
let fixtureUserId;

function check(label, condition, detail = '') {
    if (condition) {
        passed++;
        console.log(`PASS: ${label}`);
    } else {
        failed++;
        console.log(`FAIL: ${label} ${detail}`);
    }
}

async function request(path, method = 'GET', token, body) {
    const started = performance.now();

    const payload = body !== undefined
        ? JSON.stringify(body)
        : undefined;

    return new Promise((resolve, reject) => {
        const req = nodeHttp.request(
            new URL(BASE + path),
            {
                method,
                agent: false,
                timeout: 15000,

                headers: {
                    'Connection': 'close',
                    'Origin': 'http://localhost:5174',

                    ...(token ? {
                        Authorization: `Bearer ${token}`
                    } : {}),

                    ...(payload !== undefined ? {
                        'Content-Type': 'application/json',
                        'Content-Length': Buffer.byteLength(payload)
                    } : {})
                }
            },
            res => {
                let raw = '';

                res.setEncoding('utf8');

                res.on('data', chunk => {
                    raw += chunk;
                });

                res.on('error', reject);

                res.on('end', () => {
                    let result = {};

                    try {
                        result = JSON.parse(raw);
                    } catch {}

                    if (typeof timings !== 'undefined') {
                        timings.push({
                            method,
                            path,
                            status: res.statusCode,
                            ms: performance.now() - started
                        });
                    }

                    resolve({
                        status: res.statusCode,
                        data: result.data ?? result,
                        message: result.message,
                        cors: res.headers[
                            'access-control-allow-origin'
                        ]
                    });
                });
            }
        );

        req.on('error', error => {
            console.error(
                'HTTP CONNECTION ERROR:',
                method,
                path,
                error.code
            );

            reject(error);
        });

        req.on('timeout', () => {
            req.destroy(new Error(
                `Request timed out: ${method} ${path}`
            ));
        });

        if (payload !== undefined) {
            req.write(payload);
        }

        req.end();
    });
}

function choose(...paths) {
    return paths.find(path =>
        contract.routes.some(route =>
            route.method === 'GET' &&
            route.path === path
        )
    ) ?? paths[0];
}

async function main() {
    if (!password) {
        throw new Error('Test password is missing');
    }

    const health = await request('/health');

    check('Backend healthy', health.status === 200);

    check(
        'Frontend CORS origin permitted',
        health.cors === 'http://localhost:5174'
    );

    const frontend = await fetch(
        'http://localhost:5174',
        { signal: AbortSignal.timeout(10000) }
    );

    check('Frontend server accessible', frontend.ok);

    const organization = await prisma.organization.findUnique({
        where: { slug: 'leaseloop-demo' }
    });

    if (!organization) {
        throw new Error('Demo organization not found');
    }

    const users = await prisma.user.findMany({
        where: {
            organizationId: organization.id,
            isActive: true
        },
        select: {
            id: true,
            email: true,
            role: true
        }
    });

    const roles = [
        'ADMIN',
        'MANAGER',
        'OWNER',
        'TENANT',
        'CONTRACTOR'
    ];

    const accounts = {};

    for (const role of roles) {
        const user = users.find(item => item.role === role);

        if (!user) {
            throw new Error(`Missing demo user: ${role}`);
        }

        const body = {
            email: user.email,
            password
        };

        if (contract.organizationField) {
            body[contract.organizationField] =
                contract.organizationField === 'organizationId'
                    ? organization.id
                    : organization.slug;
        }

        const result = await request(
            '/auth/login',
            'POST',
            undefined,
            body
        );

        const token =
            result.data.accessToken ??
            result.data.token ??
            result.data.tokens?.accessToken;

        const profile =
            result.data.user ??
            result.data.profile;

        check(
            `${role} authentication`,
            result.status === 200 && !!token,
            result.message
        );

        if (!token) {
            throw new Error(`${role} login failed`);
        }

        check(
            `${role} frontend authentication contract`,
            profile?.role === role
        );

        accounts[role] = {
            ...user,
            token
        };
    }

    const billing = choose(
        '/billing/invoices',
        '/invoices'
    );

    const access = {
        ADMIN: [
            '/properties',
            '/applications',
            '/leases',
            billing,
            '/maintenance',
            '/maintenance/dashboard',
            '/maintenance-invoices',
            '/expenses',
            '/financial-reports',
            '/distributions',
            '/analytics/occupancy',
            '/notifications'
        ],

        MANAGER: [
            '/properties',
            '/applications',
            '/leases',
            billing,
            '/maintenance',
            '/maintenance/dashboard',
            '/maintenance-invoices',
            '/expenses',
            '/financial-reports',
            '/analytics/occupancy',
            '/notifications'
        ],

        OWNER: [
            '/dashboard/owner',
            '/expenses',
            '/financial-reports',
            '/distributions',
            '/analytics/occupancy',
            '/notifications'
        ],

        TENANT: [
            '/applications',
            '/leases',
            billing,
            '/maintenance',
            '/maintenance/dashboard',
            '/notifications'
        ],

        CONTRACTOR: [
            '/maintenance',
            '/maintenance/dashboard',
            '/maintenance-invoices',
            '/notifications'
        ]
    };

    console.log('\n===== ROLE ACCESS CHECKS =====');

    const workflowContract = JSON.parse(readFileSync(
        new URL('../frontend/src/leaseloop/workflow-contract.json', import.meta.url),
        'utf8'
    ));

    const additionalPortalChecks = {
        ADMIN: ['/buildings','/units','/owners','/tenants','/contractors','/users/managers','/payments','/billing/summary'],
        MANAGER: ['/buildings','/units','/tenants','/contractors','/payments','/billing/summary'],
        TENANT: ['/applications/available-units','/payments']
    };

    for (const [role, endpoints] of Object.entries(additionalPortalChecks)) {
        for (const endpoint of endpoints) {
            const allowed = workflowContract.access?.['GET ' + endpoint];
            const registered = workflowContract.routes.some(r =>
                r.method === 'GET' && r.path === endpoint
            );

            if (registered && (!allowed || allowed.includes(role)) &&
                !access[role].includes(endpoint)) {
                access[role].push(endpoint);
            }
        }
    }

    for (const [role, paths] of Object.entries(access)) {
        for (const path of paths) {
            const result = await request(
                path,
                'GET',
                accounts[role].token
            );

            check(
                `${role}: ${path}`,
                result.status === 200,
                `${result.status} ${result.message ?? ''}`
            );
        }
    }

    console.log('\n===== AUTHORIZATION CHECKS =====');

    check(
        'Owner staff property access denied',
        (await request(
            '/properties',
            'GET',
            accounts.OWNER.token
        )).status === 403
    );


    check(
        'Unauthenticated notifications denied',
        (await request('/notifications')).status === 401
    );

    check(
        'Tenant financial reports denied',
        (await request(
            '/financial-reports',
            'GET',
            accounts.TENANT.token
        )).status === 403
    );

    check(
        'Contractor distributions denied',
        (await request(
            '/distributions',
            'GET',
            accounts.CONTRACTOR.token
        )).status === 403
    );

    check(
        'Invalid notification pagination rejected',
        (await request(
            '/notifications?limit=1000',
            'GET',
            accounts.ADMIN.token
        )).status === 400
    );

    check(
        'Invalid notification filter rejected',
        (await request(
            '/notifications?isRead=invalid',
            'GET',
            accounts.ADMIN.token
        )).status === 400
    );

    console.log('\n===== NOTIFICATION WORKFLOW =====');

    const tenant = accounts.TENANT;
    const key = `integration-test:${randomUUID()}`;

    const payload = {
        organizationId: organization.id,
        userId: tenant.id,
        key,
        title: 'LeaseLoop integration test',
        message: 'Temporary notification fixture.',
        type: 'SYSTEM'
    };

    fixtureId = eventId(
        organization.id,
        tenant.id,
        key
    );

    fixtureUserId = tenant.id;

    check(
        'Notification created successfully',
        await notifyOnce(prisma, payload) === 1
    );

    check(
        'Duplicate notification prevented',
        await notifyOnce(prisma, payload) === 0
    );

    const list = await request(
        '/notifications?isRead=false&limit=100',
        'GET',
        tenant.token
    );

    check(
        'Notification visible to recipient',
        list.status === 200 &&
        list.data.notifications?.some(
            item => item.id === fixtureId
        )
    );

    const unread = await request(
        '/notifications/unread-count',
        'GET',
        tenant.token
    );

    check(
        'Unread count available',
        unread.status === 200 &&
        unread.data.count >= 1
    );

    check(
        'Other users cannot modify notification',
        (await request(
            `/notifications/${fixtureId}/read`,
            'PATCH',
            accounts.OWNER.token
        )).status === 404
    );

    check(
        'Recipient marked notification as read',
        (await request(
            `/notifications/${fixtureId}/read`,
            'PATCH',
            tenant.token
        )).status === 200
    );

    const saved = await prisma.notification.findUnique({
        where: { id: fixtureId }
    });

    check(
        'Read status persisted',
        saved?.isRead === true
    );

    check(
        'Repeated mark-read is idempotent',
        (await request(
            `/notifications/${fixtureId}/read`,
            'PATCH',
            tenant.token
        )).status === 200
    );

    await verifyBrowser(accounts, check);
console.log('\n===== DISCOVERED API ROUTES =====');

    console.table(
        contract.routes.map(route => ({
            method: route.method,
            endpoint: '/api' + route.path
        }))
    );
}

try {
    await main();
} catch (error) {
    failed++;
    console.error('TEST ERROR:', error);
} finally {
    if (fixtureId && fixtureUserId) {
        await prisma.notification.deleteMany({
            where: {
                id: fixtureId,
                userId: fixtureUserId
            }
        });

        console.log('Temporary test notification removed');
    }

    await prisma.$disconnect();


    const samples = timings.filter(item =>
        item.method === 'GET' && item.status === 200
    ).map(item => item.ms).sort((a,b) => a-b);

    if (samples.length) {
        const percentile = p =>
            samples[Math.min(samples.length - 1, Math.ceil(samples.length * p) - 1)];

        console.log('LOCAL API LATENCY (successful GET requests, sequential)');
        console.table({
            samples: samples.length,
            medianMs: percentile(0.5).toFixed(2),
            p95Ms: percentile(0.95).toFixed(2)
        });
    }

    console.log('\n===== FULL STACK TEST RESULTS =====');

    console.table({
        passed,
        failed,
        total: passed + failed
    });

    if (failed === 0) {
        console.log('FULL STACK API INTEGRATION VERIFIED');
    } else {
        process.exitCode = 1;
    }
}
