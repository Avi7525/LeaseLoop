import prisma from './src/config/database.js';

import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { mkdir, writeFile } from 'node:fs/promises';

const BASE = 'http://127.0.0.1:5001/api';

let passed = 0;
let failed = 0;

function check(name, condition) {
    if (condition) {
        passed++;
        console.log(`PASS: ${name}`);
    } else {
        failed++;
        console.error(`FAIL: ${name}`);
    }
}

async function request(path, method = 'GET', token, body) {
    const headers = {
        'Content-Type': 'application/json'
    };

    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }

    return fetch(`${BASE}${path}`, {
        method,
        headers,
        body: body === undefined
            ? undefined
            : JSON.stringify(body)
    });
}

async function main() {
    const health = await request('/health');

    check('Backend healthy', health.status === 200);

    const rl = createInterface({
        input: process.stdin,
        output: process.stdout
    });

    const password = await rl.question(
        'Enter demo password: '
    );

    rl.close();

    const tokens = {};
    const users = {};

    for (const role of [
        'admin',
        'manager',
        'owner',
        'tenant',
        'contractor'
    ]) {
        const email = `${role}@leaseloop.example`;

        const response = await request(
            '/auth/login',
            'POST',
            null,
            { email, password }
        );

        const result = await response.json();

        tokens[role] = result.data?.accessToken;

        check(
            `${role} authenticated`,
            response.status === 200 &&
            Boolean(tokens[role])
        );

        if (!tokens[role]) {
            throw new Error(`Login failed: ${role}`);
        }

        users[role] = await prisma.user.findUnique({
            where: { email }
        });
    }

    const report = await prisma.financialReport.findFirst({
        where: {
            property: {
                organizationId: users.admin.organizationId,
                managerId: users.manager.id,
                owner: {
                    userId: users.owner.id
                }
            },
            owner: {
                userId: users.owner.id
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

    check('Shared authorized report exists', Boolean(report));

    if (!report) {
        throw new Error('No suitable demo report found');
    }

    const endpoint =
        `/financial-reports/${report.id}/pdf`;

    console.log('\nTEST FINANCIAL REPORT');

    console.table({
        property: report.property.name,
        period: report.period,
        grossIncome: String(report.totalIncome),
        totalExpenses: String(report.totalExpenses),
        netIncome: String(report.netIncome),
        distributableAmount:
            report.reportData.distributableAmount
    });

    let response = await request(endpoint);

    check(
        'Unauthenticated download denied',
        response.status === 401
    );

    for (const role of ['tenant', 'contractor']) {
        response = await request(
            endpoint,
            'GET',
            tokens[role]
        );

        check(
            `${role} download denied`,
            response.status === 403
        );
    }

    const directory = '../screenshots/financials';

    await mkdir(directory, { recursive: true });

    for (const role of ['admin', 'manager', 'owner']) {
        response = await request(
            endpoint,
            'GET',
            tokens[role]
        );

        check(
            `${role}: download successful`,
            response.status === 200
        );

        check(
            `${role}: PDF content type`,
            response.headers
                .get('content-type')
                ?.includes('application/pdf')
        );

        check(
            `${role}: attachment header`,
            response.headers
                .get('content-disposition')
                ?.includes('attachment')
        );

        check(
            `${role}: correct filename`,
            response.headers
                .get('content-disposition')
                ?.includes(`LeaseLoop-Statement-${report.period}`)
        );

        check(
            `${role}: private cache policy`,
            response.headers
                .get('cache-control')
                ?.includes('no-store')
        );

        const pdf = Buffer.from(
            await response.arrayBuffer()
        );

        check(
            `${role}: valid PDF signature`,
            pdf.subarray(0, 5).toString() === '%PDF-'
        );

        check(
            `${role}: PDF file not empty`,
            pdf.length > 1000
        );

        check(
            `${role}: PDF content length correct`,
            Number(response.headers.get('content-length'))
                === pdf.length
        );

        check(
            `${role}: PDF end marker exists`,
            pdf.subarray(-1024).toString().includes('%%EOF')
        );

        if (
            response.status === 200 &&
            pdf.subarray(0, 5).toString() === '%PDF-'
        ) {
            const filename =
                `${directory}/${role}-statement-${report.period}.pdf`;

            await writeFile(filename, pdf);

            console.log(`Saved: ${filename}`);
        }
    }

    const unknownId = randomUUID();

    for (const role of ['admin', 'manager', 'owner']) {
        response = await request(
            `/financial-reports/${unknownId}/pdf`,
            'GET',
            tokens[role]
        );

        check(
            `${role}: unknown report returns 404`,
            response.status === 404
        );
    }

    response = await request(
        endpoint,
        'GET',
        'invalid-token'
    );

    check(
        'Invalid authentication token denied',
        response.status === 401
    );

    const savedReport = await prisma.financialReport.findUnique({
        where: { id: report.id }
    });

    check(
        'PDF download preserves financial report',
        savedReport.generatedAt.getTime() ===
            report.generatedAt.getTime() &&
        String(savedReport.netIncome) ===
            String(report.netIncome)
    );
}

try {
    await main();
} catch (error) {
    failed++;
    console.error('TEST ERROR:', error);
} finally {
    await prisma.$disconnect();

    console.log('\n===== FINANCIAL PDF API TEST RESULTS =====');

    console.table({
        passed,
        failed,
        total: passed + failed
    });

    if (failed === 0) {
        console.log('FINANCIAL PDF DOWNLOAD API VERIFIED');
    } else {
        process.exitCode = 1;
    }
}
