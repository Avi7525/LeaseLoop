# LeaseLoop â€” submission checklist

This is an educational multi-unit property management SaaS. Do not represent simulated credit checks, electronic signatures or manual payout records as real external services.

## Functional scope

| Requirement | Where to demonstrate | Evidence required |
| --- | --- | --- |
| Property, buildings, units and linked participants | Admin workspace | Create and inspect demo records |
| Rental applications and simulated credit checks | Tenant and manager application pages | Submit, consent, simulate result and review |
| Lease signing, activation, renewal and move-out | Lease workspace | Both parties sign, activate, renewal handover, inspection and deposit settlement |
| Prorated recurring rent and late fees | Rent invoices | Billing calculations plus scheduler and invoice records |
| Online rent payment | Tenant checkout | Stripe test-mode checkout, webhook reconciliation, receipt |
| Maintenance prioritization and contractor management | Maintenance workspace | Ticket, priority, assignment, progress, resolution, closure |
| Contractor invoicing and expense integration | Contractor and manager workspaces | Submit, approve, manually settle, one expense |
| Owner reports, expenses, distributions | Owner and admin workspaces | Scoped data, monthly statement PDF, manual distribution record |
| Dedicated role portals | Sign in as each demo role | Five role-specific screens and authorization checks |
| In-app reminders | Notifications | Fixture deduplication, unread status, scheduled reminders |
| Quality assurance | Backend tests and frontend build | Latest local output and authenticated smoke tests |

Do not check an item as verified until the current build demonstrates the complete workflow. Latest historical evidence: 173 unit tests passed; previous frontend build succeeded; 65/66 integration assertions passed before the owner property fix, and the next authenticated run encountered rate limiting. Re-run once the configured authentication window resets.

## Final acceptance

- [ ] Run backend unit tests, Prisma validation and production frontend build.
- [ ] Verify all five demo accounts and the authenticated integration suite.
- [ ] Complete the main mutation workflows from the browser (including signatures and Stripe test mode).
- [ ] Record local test counts, latency observations and any failing checks.
- [ ] Verify public HTTPS frontend and backend URLs and the Stripe test webhook.
- [ ] Add screenshots and a screen-recorded demo, avoiding passwords and secrets.
- [ ] Review staged Git changes, publish a clean repository and record its URL.
- [ ] Prepare the 10-minute presentation and a genuine individual reflection.

## Local startup

Open two PowerShell terminals from the repository root.

Backend: `cd backend; npm install; npx prisma generate; npm run dev`

Frontend: `cd frontend; npm install; npm run dev -- --port 5174 --strictPort`

Frontend: http://localhost:5174
Backend health: http://localhost:5001/api/health

Use your existing local PostgreSQL database and configured backend environment. Do not reset your database. For a fresh, empty demo database, configure the example environment, apply committed migrations, then use the repository's reviewed seed command if present.

## Architecture

React/Vite browser -> authenticated Express REST API -> Prisma -> PostgreSQL.
JWT/session authorization is enforced by the backend, not by the frontend navigation. Organization scoping and role-specific filters restrict ownership and assignment. Rent generation and in-app notifications run on background timers. Stripe test checkout and verified webhooks reconcile successful rent payments. PDFs are generated on demand by the server. Manual contractor-payment and owner-payout routes record settlement rather than initiating a bank transfer.

See API-REFERENCE.md for discovered routes and DEMO-SCRIPT.md for the presentation sequence.

## Deployment preparation

Use a new hosted demo database containing synthetic data only. Do not export the local development database wholesale. The frontend requires the public API base URL in `VITE_API_URL` (include /api), and the backend requires the deployed frontend origin in its configured CORS environment setting. Load secret keys from the hosting platform, never from client-side Vite variables. Rotate demo passwords and local secret keys before publishing. Keep Stripe in test mode, verify the webhook signing secret, and point the webhook at the public backend's actual payment webhook route.

Before startup, use `npx prisma migrate deploy` against the intended hosted database. Never run migrate reset or dev against a hosted production/demo database. Check that the configured database URL is the new demo database before using any seed script.

A free host that sleeps cannot guarantee periodic background jobs while idle. Explain that limitation; for an always-on production scheduler, use an appropriate persistent worker. Record the actual publicly reachable URLs after provisioning. Container and hosting configuration are deployment preparation, not evidence of a live deployment.
