import dotenv from 'dotenv';
import app from './app.js';

dotenv.config();

const PORT = process.env.PORT || 5001;

const server = app.listen(PORT, () => {
    console.log('========================================');
    console.log('       LEASELOOP BACKEND STARTED        ');
    console.log('========================================');
    console.log(`Environment: ${process.env.NODE_ENV}`);
    console.log(`Server: http://localhost:${PORT}`);
    console.log(`Health: http://localhost:${PORT}/api/health`);
    console.log('========================================');
});

const shutdown = () => {
    console.log('Shutting down LeaseLoop server...');
    server.close(() => process.exit(0));
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
