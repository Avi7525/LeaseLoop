import readline from 'node:readline/promises';
import prisma from './src/config/database.js';

const BASE = 'http://127.0.0.1:5001/api';
const PATH = '/maintenance-invoices';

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

async function request(path, method = 'GET', token, body) {
    const response = await fetch(`${BASE}${path}`, {
        method,
        headers: {
            'Content-Type': 'application/json',
            ...(token
                ? { Authorization: `Bearer ${token}` }
                : {})
        },
        ...(body
            ? { body: JSON.stringify(body) }
            : {})
    });

    return {
        status: response.status,
        data: await response.json()
    };
}

function expect(result, status) {
    if (result.status !== status) {
        throw new Error(
            `Expected ${status}, received ${result.status}: ` +
            JSON.stringify(result.data)
        );
    }

    return result.data.data;
}

async function login(role, password) {
    const result = await request(
        '/auth/login',
        'POST',
        null,
        {
            email: `${role}@leaseloop.example`,
            password
        }
    );

    return expect(result, 200).accessToken;
}

try {
    const password = process.env.DEMO_PASSWORD ||
        await rl.question('Enter demo password: ');

    const admin = await login('admin', password);
    const manager = await login('manager', password);
    const contractor = await login('contractor', password);
    const tenant = await login('tenant', password);
    const owner = await login('owner', password);

    check('Admin authenticated', !!admin);
    check('Manager authenticated', !!manager);
    check('Contractor authenticated', !!contractor);
    check('Tenant authenticated', !!tenant);
    check('Owner authenticated', !!owner);

    const tickets = await prisma.maintenanceTicket.findMany({
        where: {
            status: 'CLOSED',
            contractor: {
                user: {
                    email: 'contractor@leaseloop.example'
                }
            },
            tenant: {
                organization: {
                    slug: 'leaseloop-demo'
                }
            },
            invoices: {
                none: {
                    status: {
                        in: ['PENDING', 'APPROVED', 'PAID']
                    }
                }
            }
        },
        include: {
            unit: {
                include: {
                    building: true
                }
            }
        },
        take: 2,
        orderBy: {
            createdAt: 'desc'
        }
    });

    check('Two completed uninvoiced tickets available',
        tickets.length === 2);

    if (tickets.length < 2) {
        throw new Error('Two eligible tickets required');
    }

    const payload = {
        ticketId: tickets[0].id,
        description: 'Synthetic plumbing repair invoice',
        amount: 150
    };

    check('Unauthenticated submission rejected',
        (await request(PATH, 'POST', null, payload))
            .status === 401);

    check('Tenant submission rejected',
        (await request(PATH, 'POST', tenant, payload))
            .status === 403);

    check('Owner submission rejected',
        (await request(PATH, 'POST', owner, payload))
            .status === 403);

    check('Admin submission rejected',
        (await request(PATH, 'POST', admin, payload))
            .status === 403);

    check('Negative amount rejected',
        (await request(PATH, 'POST', contractor, {
            ...payload,
            amount: -150
        })).status === 400);

    check('Zero amount rejected',
        (await request(PATH, 'POST', contractor, {
            ...payload,
            amount: 0
        })).status === 400);

    check('Invalid ticket rejected',
        (await request(PATH, 'POST', contractor, {
            ...payload,
            ticketId: '00000000-0000-4000-8000-000000000000'
        })).status === 404);

    const invoice = expect(
        await request(PATH, 'POST', contractor, payload),
        201
    );

    check('Contractor invoice submitted', !!invoice.id);
    check('Invoice number generated', !!invoice.invoiceNumber);
    check('Initial PENDING status', invoice.status === 'PENDING');
    check('Correct invoice amount', Number(invoice.amount) === 150);

    console.log('Invoice ID:', invoice.id);

    const endpoint = `${PATH}/${invoice.id}`;

    check('Duplicate invoice rejected',
        (await request(PATH, 'POST', contractor, payload))
            .status === 409);

    check('Contractor invoice access',
        (await request(endpoint, 'GET', contractor))
            .status === 200);

    check('Admin invoice access',
        (await request(endpoint, 'GET', admin))
            .status === 200);

    check('Manager invoice access',
        (await request(endpoint, 'GET', manager))
            .status === 200);

    check('Tenant invoice access denied',
        (await request(endpoint, 'GET', tenant))
            .status === 403);

    check('Owner invoice access denied',
        (await request(endpoint, 'GET', owner))
            .status === 403);

    check('Unapproved payment rejected',
        (await request(`${endpoint}/pay`, 'POST', admin, {
            confirmed: true
        })).status === 409);

    check('Contractor approval denied',
        (await request(`${endpoint}/approve`, 'PATCH', contractor))
            .status === 403);

    const approved = expect(
        await request(`${endpoint}/approve`, 'PATCH', manager),
        200
    );

    check('Manager approved invoice',
        approved.status === 'APPROVED');

    check('Duplicate approval rejected',
        (await request(`${endpoint}/approve`, 'PATCH', manager))
            .status === 409);

    check('Contractor payment denied',
        (await request(`${endpoint}/pay`, 'POST', contractor, {
            confirmed: true
        })).status === 403);

    check('Unconfirmed payment rejected',
        (await request(`${endpoint}/pay`, 'POST', admin, {
            confirmed: false
        })).status === 400);

    const paid = expect(
        await request(`${endpoint}/pay`, 'POST', admin, {
            confirmed: true
        }),
        200
    );

    check('Payment recorded', paid.invoice.status === 'PAID');
    check('Payment timestamp recorded', !!paid.invoice.paidAt);
    check('Property expense created', !!paid.expense.id);
    check('Expense category correct',
        paid.expense.category === 'MAINTENANCE');

    check('Expense amount correct',
        Number(paid.expense.amount) === 150);

    check('Expense linked to invoice',
        paid.expense.maintenanceInvoiceId === invoice.id);

    check('Expense linked to correct property',
        paid.expense.propertyId === tickets[0].unit.building.propertyId);

    const repeated = expect(
        await request(`${endpoint}/pay`, 'POST', admin, {
            confirmed: true
        }),
        200
    );

    check('Repeated payment safely handled',
        repeated.alreadyPaid === true);

    check('Existing expense reused',
        repeated.expense.id === paid.expense.id);

    const expenseCount = await prisma.expense.count({
        where: {
            maintenanceInvoiceId: invoice.id
        }
    });

    check('Exactly one expense recorded', expenseCount === 1);

    const secondPayload = {
        ticketId: tickets[1].id,
        description: 'Synthetic second repair invoice',
        amount: 120
    };

    const second = expect(
        await request(PATH, 'POST', contractor, secondPayload),
        201
    );

    check('Second invoice submitted', !!second.id);

    const rejected = expect(
        await request(
            `${PATH}/${second.id}/reject`,
            'PATCH',
            manager,
            {
                reason: 'Please correct the repair cost'
            }
        ),
        200
    );

    check('Manager rejected invoice',
        rejected.status === 'REJECTED');

    check('Rejected invoice cannot be paid',
        (await request(
            `${PATH}/${second.id}/pay`,
            'POST',
            admin,
            { confirmed: true }
        )).status === 409);

    const resubmitted = expect(
        await request(PATH, 'POST', contractor, {
            ...secondPayload,
            amount: 100
        }),
        201
    );

    check('Rejected invoice can be resubmitted',
        resubmitted.status === 'PENDING');

    check('Resubmitted invoice has new ID',
        resubmitted.id !== second.id);

    check('Corrected amount recorded',
        Number(resubmitted.amount) === 100);

    const filtered = expect(
        await request(`${PATH}?status=PAID`, 'GET', admin),
        200
    );

    check('Paid invoice filtering successful',
        filtered.invoices.some(item => item.id === invoice.id));

    check('Invalid status filter rejected',
        (await request(`${PATH}?status=INVALID`, 'GET', admin))
            .status === 400);

    const auditCount = await prisma.auditLog.count({
        where: {
            entity: 'MaintenanceInvoice',
            entityId: invoice.id,
            action: 'MAINTENANCE_INVOICE_PAID'
        }
    });

    check('Payment audit recorded exactly once',
        auditCount === 1);

    console.log('Paid Invoice ID:', invoice.id);
    console.log('Expense ID:', paid.expense.id);
    console.log('Resubmitted Invoice ID:', resubmitted.id);

} catch (error) {
    failed++;
    console.error('TEST ERROR:', error.message);

} finally {
    rl.close();
    await prisma.$disconnect();

    console.log('\n===== INVOICE TEST RESULTS =====');

    console.table({
        passed,
        failed,
        total: passed + failed
    });

    if (failed > 0) {
        process.exitCode = 1;
    } else {
        console.log('MAINTENANCE INVOICE API VERIFIED');
    }
}
