# PrintFlow

An independent QR-based printing platform for staffed counters. Development implementation; not a production-certified release.

## Architecture

Browser (React/Vite) -> Express REST API -> PostgreSQL, private local files or S3, Razorpay subscriptions, SMTP. Nginx terminates HTTPS. Shop staff control physical printing and collect customer payments directly. The UI opens an authorized document; print-dialog settings must be checked manually.

## Local installation (Node 22, PostgreSQL 16)
1. Create a PostgreSQL role and database named printflow with a strong password.
2. Copy .env.example to .env; update DATABASE_URL and PUBLIC_URL.
3. npm ci
4. npm run migrate
5. npm run check && npm test && npm run build
6. npm start
7. Visit http://localhost:3000. Register a shop, open QR code, scan/open its public link, submit a non-sensitive sample PDF, accept the order, review the authorized document, and progress through the queue. Save the private tracking link and check it in a separate browser.

For Vite development run npm start and npm run dev separately; set PUBLIC_URL=http://localhost:5173 for origin checks and links. Rebuild before using the static server.

## Docker development
Copy .env.example to .env. Add DB_PASSWORD and DOCKER_DATABASE_URL=postgresql://printflow:YOUR_URL_ENCODED_PASSWORD@db:5432/printflow. Set NODE_ENV=development and PUBLIC_URL=http://localhost:3000.
Run docker compose up -d --build --wait. Open http://localhost:3000 on the host. Use an SSH tunnel for remote testing; do not expose development mode to the internet.

## Ubuntu / EC2 production checklist
- Provision Node 22 or Docker + Compose, Nginx and PostgreSQL. Restrict SSH, permit HTTPS; do not expose PostgreSQL or app port publicly. Use deploy/nginx.conf, replace domain, enable and run nginx -t, then configure TLS (Certbot or equivalent). Set TRUST_PROXY=1 and PUBLIC_URL=https://your-domain.
- Set NODE_ENV=production, DATABASE_URL (TLS for remote DB), S3_BUCKET, AWS_REGION; give the instance role minimal GetObject/PutObject/DeleteObject privileges for the bucket, enable S3 Block Public Access, encryption, and an independent lifecycle expiry rule to handle orphaned uploads. Ensure S3 versioning and deletion policies meet privacy requirements.
- Install ClamAV and update signatures before accepting documents. Docker runtime includes scanner binary, but database provisioning is required: mount a current ClamAV signatures database at /var/lib/clamav or use a managed refresh process. Uploads fail closed in production if scanner fails. Test scanner availability and resource limits.
- Configure Razorpay test keys and webhook secret first, subscribe to payment.captured and point webhook at /api/payments/webhook. Verify captured payment and retries in sandbox before switching to live keys. Never publish credentials.
- Configure SMTP_URL and MAIL_FROM for password reset. Bootstrap an admin with ADMIN_EMAIL and ADMIN_PASSWORD (16+ characters) using npm run migrate; then remove bootstrap secrets. Never share tracking links.
- Run npm ci, npm run migrate, npm test, npm run build, NODE_ENV=production npm start behind a dedicated systemd service, or Docker Compose with the same env. For systemd use a non-root user, WorkingDirectory, EnvironmentFile, restart policy, and ExecStart=/usr/bin/node server/index.js.
- Review privacy/terms drafts, load test, review security and dependency advisories, add email verification and staff provisioning, finalize billing reconciliation and retention monitoring before public use.

## API
- POST /api/register, /login, /logout, /forgot, /reset; GET /api/me (prefix /api for all).
- GET /api/shop/:slug; POST /api/shop/:slug/orders multipart files + order JSON; POST /api/track with tracking token.
- GET/PATCH /api/business; GET /api/business/qr/:format; POST /api/business/rotate-qr.
- GET /api/orders; PATCH /api/orders/:id; GET/DELETE /api/documents/:id (authenticated tenant scope, no public file paths).
- GET /api/plans; POST /api/payments/order, /api/payments/verify, /api/payments/webhook.
- GET /api/admin; PATCH /api/admin/business/:id and /api/admin/plans/:id.
- GET /health verifies DB connectivity.

Monetary amounts in API are integer paise; selected pages times copies times per-page rate. Duplex changes instructions, not per-page charge. Trial pages are reserved at submission, refunded for cancellation before printing begins. Documents expire after RETENTION_MINUTES (default 60), or ten minutes after completion/cancellation if earlier. Local file downloads are outside platform retention. Polling updates orders every five seconds.

## Jenkins
Install Node 22, Docker, Compose and curl on the Jenkins agent. Give its dedicated account Docker access only if appropriate (Docker group is effectively root). Create a Pipeline job from SCM pointing to this branch and Jenkinsfile. Store a secret file credential named printflow-env for deployment; build with DEPLOY=false first. DEPLOY=true is for a dedicated deployment job, not concurrent development pipelines. The pipeline checks health; it does not automatically roll back.

## Backup and rollback
Use pg_dump --format=custom with secure credentials and pg_restore into a separate staging database before restoration. Restrict and encrypt backups. Do not retain document copies longer than the privacy policy. Tag tested Docker images; record deployed Git SHA and schema; restore the previous compatible image/config if required. Test database restore separately; do not blindly downgrade migrations.

## Repository layout
server/: API, business rules, storage, schema and migration.
src/: React frontend and styles.
test/: Node unit and API integration tests.
deploy/: Nginx configuration.
Dockerfile, compose.yaml, Jenkinsfile: deployment and CI.

## Verification and known limitations
Reference public pages confirm QR upload, document settings, queue, manual printing, shop payments and subscriptions. Private dashboard and checkout not inspected. Tracking, admin, expanded statuses and payment recording are additions. Direct SQL and JavaScript React replace Prisma/TypeScript/Tailwind. A single multi-stage Dockerfile serves compiled UI and API; Nginx is external. The lockfile pins dependencies for local, CI and Docker builds. No production deployment, full browser E2E, external payment, S3, SMTP, or printer verification is asserted. Missing staff enrollment, email verification, subscription reminder delivery, formal receipts, advanced analytics, and automated rollback. Polling rather than WebSockets. A4 is the only configured paper size. PDF preview uses browser/PDF-lib rather than PDF.js. Public contact and legal pages are operator-configurable drafts. A security review is mandatory before uploading sensitive files.

## Queue and testing

Run `npm run migrate` after updating to add the document lookup index. The dashboard searches customer names, contacts, order IDs, statuses and filenames across the shop. Each page shows up to 50 orders, newest first. Statistics cover the entire shop. Live updates may move orders between pages.

For API tests, start the app against a disposable database with local storage and run `npm run test:integration` with PUBLIC_URL set to the running server. This creates shops and sample orders. Never point integration tests at production.
