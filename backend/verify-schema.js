import prisma from './src/config/database.js';

try {
    await prisma.$connect();

    const tables = await prisma.$queryRaw`
        SELECT tablename
        FROM pg_tables
        WHERE schemaname = 'public'
        AND tablename <> '_prisma_migrations'
        ORDER BY tablename
    `;

    console.log('====================================');
    console.log('LEASELOOP DATABASE VERIFICATION');
    console.log('====================================');

    console.table(tables);

    console.log('TOTAL APPLICATION TABLES:', tables.length);
    console.log('EXPECTED APPLICATION TABLES: 28');

    if (tables.length === 28) {
        console.log('DATABASE TABLE COUNT CHECK PASSED');
    } else {
        console.log('DATABASE TABLE COUNT MISMATCH');
        process.exitCode = 1;
    }
} catch (error) {
    console.error('VERIFICATION FAILED:', error.message);
    process.exitCode = 1;
} finally {
    await prisma.$disconnect();
}
