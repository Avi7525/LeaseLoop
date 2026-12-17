import fs from 'node:fs/promises';
import readline from 'node:readline/promises';

const BASE = 'http://127.0.0.1:5001/api';

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

let passed = 0;
let failed = 0;

function check(name, condition) {
    if (condition) {
        passed++;
        console.log(`PASS: ${name}`);
    } else {
        failed++;
        console.log(`FAIL: ${name}`);
    }
}

async function login(role, password) {
    const response = await fetch(`${BASE}/auth/login`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            email: `${role}@leaseloop.example`,
            password
        })
    });

    const body = await response.json();

    if (!response.ok) {
        throw new Error(`${role} login failed`);
    }

    return body.data.accessToken;
}

async function request(path, token) {
    return fetch(`${BASE}${path}`, {
        headers: token
            ? { Authorization: `Bearer ${token}` }
            : {}
    });
}

try {
    const password = process.env.DEMO_PASSWORD ||
        await rl.question('Enter demo password: ');

    const health = await request('/health');

    check('Backend health', health.ok);

    const tenant = await login('tenant', password);
    const admin = await login('admin', password);
    const manager = await login('manager', password);
    const owner = await login('owner', password);
    const contractor = await login('contractor', password);

    check('Tenant authentication', !!tenant);
    check('Admin authentication', !!admin);
    check('Manager authentication', !!manager);
    check('Owner authentication', !!owner);
    check('Contractor authentication', !!contractor);

    const response = await request('/payments', tenant);
    const body = await response.json();

    const payments = Array.isArray(body.data)
        ? body.data
        : body.data?.payments;

    if (!Array.isArray(payments)) {
        throw new Error('Unexpected payment response format');
    }

    const successful = payments.filter(payment =>
        payment.status === 'SUCCEEDED' &&
        payment.invoice?.invoiceNumber ===
        'INV-83e7001f-1c6d-47f3-861b-ff4da1e66c8f'
    );

    check('Two successful payments found', successful.length === 2);

    if (successful.length !== 2) {
        throw new Error('Expected two successful payments');
    }

    await fs.mkdir('../screenshots/receipts', {
        recursive: true
    });

    for (const payment of successful) {
        const endpoint = `/payments/${payment.id}/receipt`;

        const receipt = await request(endpoint, tenant);

        check(
            `Tenant receipt download: $${payment.amount}`,
            receipt.status === 200
        );

        check(
            'PDF content type',
            receipt.headers.get('content-type')
                ?.includes('application/pdf')
        );

        check(
            'Attachment download header',
            receipt.headers.get('content-disposition')
                ?.includes('attachment')
        );

        const buffer = Buffer.from(
            await receipt.arrayBuffer()
        );

        const validPDF =
            buffer.subarray(0, 5).toString() === '%PDF-';

        check('Valid PDF file signature', validPDF);
        check('PDF file size', buffer.length > 500);

        if (receipt.ok && validPDF) {
            const filename =
                `../screenshots/receipts/receipt-${payment.amount}.pdf`;

            await fs.writeFile(filename, buffer);

            console.log(`Saved: ${filename}`);
        }
    }

    const endpoint =
        `/payments/${successful[0].id}/receipt`;

    check(
        'Unauthenticated receipt rejected',
        (await request(endpoint)).status === 401
    );

    check(
        'Admin receipt access',
        (await request(endpoint, admin)).status === 200
    );

    check(
        'Manager receipt access',
        (await request(endpoint, manager)).status === 200
    );

    check(
        'Owner receipt access rejected',
        (await request(endpoint, owner)).status === 403
    );

    check(
        'Contractor receipt access rejected',
        (await request(endpoint, contractor)).status === 403
    );

    check(
        'Nonexistent payment rejected',
        (await request(
            '/payments/00000000-0000-4000-8000-000000000000/receipt',
            tenant
        )).status === 404
    );

} catch (error) {
    failed++;
    console.error('TEST ERROR:', error.message);
} finally {
    rl.close();

    console.log('\n========== RECEIPT TEST RESULTS ==========');

    console.table({
        passed,
        failed,
        total: passed + failed
    });

    if (failed > 0) {
        process.exitCode = 1;
    } else {
        console.log('PDF RECEIPT VERIFICATION SUCCESSFUL');
    }
}
