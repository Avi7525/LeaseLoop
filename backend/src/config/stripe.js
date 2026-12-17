import 'dotenv/config';
import Stripe from 'stripe';

let stripeClient;

export function getStripe() {
    const secretKey = process.env.STRIPE_SECRET_KEY;

    if (!secretKey) {
        throw new Error('Stripe secret key is not configured');
    }

    if (!secretKey.startsWith('sk_test_')) {
        throw new Error('Only Stripe test mode is supported');
    }

    if (!stripeClient) {
        stripeClient = new Stripe(secretKey, {
            maxNetworkRetries: 2,
            timeout: 20000
        });
    }

    return stripeClient;
}

export function isStripeConfigured() {
    return Boolean(
        process.env.STRIPE_SECRET_KEY?.startsWith('sk_test_')
    );
}
