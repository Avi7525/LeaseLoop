# LeaseLoop Test Evidence

## Local verification results

| Test | Result |
| --- | --- |
| Backend unit tests | 173 passed, 0 failed |
| Full-stack integration and browser checks | 103 passed, 0 failed |
| Combined passing checks | 276 |
| Discovered application routes | 87 |
| Frontend production build | Passed |
| Prisma schema validation | Passed |
| Database migration status | Up to date |

## API latency

| Measurement | Result |
| --- | --- |
| Successful GET requests measured | 57 |
| Median response time | 21.19 ms |
| 95th percentile response time | 72.72 ms |

Measurements were recorded locally using sequential API requests.
They are not production concurrency or load-test results.

## Verification coverage

- Authentication and role-based access
- Admin, manager, tenant, owner and contractor workspaces
- Lease management and renewal handover
- Billing and payment integration
- Maintenance workflows
- Contractor invoicing
- Financial reporting and distributions
- Notification isolation and deduplication
- Browser navigation and page loading

## Remaining acceptance checks

- Manual browser testing of the principal data-entry workflows
- Public deployment verification
- Stripe test webhook verification on the deployed backend
- Final demonstration recording and presentation
