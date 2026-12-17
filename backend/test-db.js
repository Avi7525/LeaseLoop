import 'dotenv/config';
import pg from 'pg';

const { Client } = pg;

const client = new Client({
    connectionString: process.env.DATABASE_URL
});

try {
    await client.connect();

    const result = await client.query(`
        SELECT current_database() AS database,
               current_user AS username,
               inet_server_port() AS port
    `);

    console.log('DATABASE CONNECTION SUCCESSFUL');
    console.table(result.rows);
} catch (error) {
    console.error('DATABASE CONNECTION FAILED:', error.message);
    process.exitCode = 1;
} finally {
    await client.end();
}
