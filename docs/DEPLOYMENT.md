# Public demo deployment

Use a new hosted PostgreSQL database and synthetic demo records. The web server, database and static frontend may be hosted independently.

## Backend

- Working directory: backend.
- Runtime: Node.js 24 compatible with the committed package versions.
- Build: npm ci, then npx prisma generate.
- Apply committed migrations to the new hosted PostgreSQL database with npx prisma migrate deploy.
- Start: npm start.
- Health URL: /api/health.
- Configure actual environment variable names from backend/.env.example and source code. Do not copy passwords, local connection URLs or Stripe signing secrets into a public repository.
- Set the client origin to the exact deployed frontend HTTPS origin. Use fresh JWT secrets and Stripe test-mode credentials.
- Inspect the actual Stripe webhook route and register its public URL in the Stripe test dashboard.

## Frontend

- Working directory: frontend.
- Build: npm ci, then npm run build.
- Output: dist.
- Environment: VITE_API_URL=https://YOUR-BACKEND-HOST/api.
- The frontend contains client-side authentication but authorization must remain enforced on every backend route.

## Public demonstration checks

- Confirm the health endpoint, HTTPS and CORS.
- Sign in separately as each demo role.
- Test payment checkout and webhook reconciliation only with Stripe test mode.
- Demonstrate background jobs locally if the chosen free host suspends idle services.
- Verify the public link in a private browser window, and ensure the database has only fictional demo records.
- Do not expose real property, applicant, owner or payment information.
