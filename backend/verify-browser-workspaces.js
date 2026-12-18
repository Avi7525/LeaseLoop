import { createRequire } from 'node:module';

const require = createRequire(
    new URL('../frontend/package.json', import.meta.url)
);

const { chromium } = require('playwright');

export async function verifyBrowser(accounts, check) {
    const browser = await chromium.launch({
        headless: true
    });

    const workspaces = {
        ADMIN: [
            'Properties',
            'Applications',
            'Leases',
            'Rent invoices',
            'Financial statements'
        ],

        MANAGER: [
            'Properties',
            'Maintenance',
            'Contractor invoices'
        ],

        OWNER: [
            'Properties',
            'Financial statements',
            'Distributions'
        ],

        TENANT: [
            'Applications',
            'Leases',
            'Rent invoices',
            'Maintenance'
        ],

        CONTRACTOR: [
            'Maintenance',
            'Contractor invoices'
        ]
    };

    try {
        for (const [role, pages] of Object.entries(workspaces)) {
            const account = accounts[role];

            const context = await browser.newContext();

            try {
                await context.addInitScript(session => {
                    if (
                        location.origin ===
                        'http://localhost:5174'
                    ) {
                        sessionStorage.setItem(
                            'leaseloop-session',
                            JSON.stringify(session)
                        );
                    }
                }, {
                    token: account.token,
                    user: {
                        id: account.id,
                        role: account.role,
                        email: account.email
                    }
                });

                const page = await context.newPage();

                await page.goto(
                    'http://localhost:5174',
                    { waitUntil: 'domcontentloaded' }
                );

                await page.locator('.topbar h1').waitFor();

                check(
                    `${role} browser workspace loaded`,
                    await page.locator('.topbar h1')
                        .textContent() === 'Overview'
                );

                for (const name of pages) {
                    const navigation = page.locator(
                        'nav button'
                    ).filter({
                        hasText: name
                    }).first();

                    if (!(await navigation.count())) {
                        check(
                            `${role}: ${name} navigation`,
                            false,
                            'Navigation item missing'
                        );
                        continue;
                    }

                    await navigation.click();

                    await page.waitForFunction(() =>
                        !Array.from(
                            document.querySelectorAll('.empty')
                        ).some(element =>
                            element.textContent.includes(
                                'Loading workspace'
                            )
                        )
                    );

                    const errors = page.locator('.error');
                    const errorCount = await errors.count();

                    check(
                        `${role}: ${name} browser page`,
                        errorCount === 0,
                        errorCount
                            ? await errors.first().textContent()
                            : ''
                    );
                }
            } catch (error) {
                check(
                    `${role} browser verification`,
                    false,
                    error.message
                );
            } finally {
                await context.close();
            }
        }
    } finally {
        await browser.close();
    }
}
