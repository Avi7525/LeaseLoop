import 'dotenv/config';
import crypto from 'node:crypto';
import prisma from '../src/config/database.js';
import { hashPassword } from '../src/utils/auth.js';

if (process.env.NODE_ENV !== 'development') {
    throw new Error('Demo seed is development-only');
}

const password = process.env.DEMO_PASSWORD ||
    `Demo!A1${crypto.randomBytes(12).toString('hex')}`;

try {
    const passwordHash = await hashPassword(password);

    const organization = await prisma.organization.upsert({
        where: { slug: 'leaseloop-demo' },
        update: {},
        create: {
            name: 'LeaseLoop Demo Properties',
            slug: 'leaseloop-demo',
            email: 'office@leaseloop.example',
            currency: 'USD',
            settings: { create: {} }
        }
    });

    const roles = [
        ['SUPER_ADMIN', 'Platform', 'Admin', 'superadmin'],
        ['ADMIN', 'Organization', 'Admin', 'admin'],
        ['MANAGER', 'Property', 'Manager', 'manager'],
        ['TENANT', 'Demo', 'Tenant', 'tenant'],
        ['OWNER', 'Property', 'Owner', 'owner'],
        ['CONTRACTOR', 'Demo', 'Contractor', 'contractor']
    ];

    const accounts = [];

    for (const [role, firstName, lastName, prefix] of roles) {
        const email = `${prefix}@leaseloop.example`;

        const user = await prisma.user.upsert({
            where: { email },
            update: { passwordHash },
            create: {
                firstName,
                lastName,
                email,
                passwordHash,
                role,
                organizationId: role === 'SUPER_ADMIN'
                    ? null
                    : organization.id
            }
        });

        if (role === 'TENANT') {
            await prisma.tenant.upsert({
                where: { userId: user.id },
                update: {},
                create: {
                    organizationId: organization.id,
                    userId: user.id,
                    firstName,
                    lastName,
                    email
                }
            });
        }

        if (role === 'OWNER') {
            await prisma.owner.upsert({
                where: { userId: user.id },
                update: {},
                create: {
                    organizationId: organization.id,
                    userId: user.id,
                    name: `${firstName} ${lastName}`,
                    email
                }
            });
        }

        if (role === 'CONTRACTOR') {
            await prisma.contractor.upsert({
                where: { userId: user.id },
                update: {},
                create: {
                    organizationId: organization.id,
                    userId: user.id,
                    name: `${firstName} ${lastName}`,
                    email,
                    specialty: 'General Maintenance'
                }
            });
        }

        accounts.push({ role, email });
    }

    console.log('DEMO ORGANIZATION CREATED');
    console.table(accounts);
    console.log('LOCAL DEMO PASSWORD:', password);
    console.log('Keep this password private');
    console.log('DEMO SEED COMPLETED');
} catch (error) {
    console.error('SEED FAILED:', error.message);
    process.exitCode = 1;
} finally {
    await prisma.$disconnect();
}
