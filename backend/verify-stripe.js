import { getStripe } from './src/config/stripe.js';

try {
    const stripe = getStripe();

    const balance = await stripe.balance.retrieve();

    if (balance.livemode !== false) {
        throw new Error('Stripe is not in test mode');
    }

    console.log('========================================');
    console.log('STRIPE CONNECTION SUCCESSFUL');
    console.log('========================================');

    console.table({
        connected: true,
        testMode: true,
        sdk: 'Stripe',
        status: 'READY'
    });

} catch (error) {
    console.error(
        'Stripe connection failed:',
        error.code || error.type || 'Unknown error'
    );

    process.exitCode = 1;
}
