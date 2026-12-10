# Deployment and release guide

## Local development without Docker

1. Start the local MongoDB service. The server defaults to `mongodb://127.0.0.1:27017/civic_issue_tracker`.
2. Copy `server\.env.example` to `server\.env` and set distinct random access and refresh JWT secrets of at least 32 characters.
3. From the repository root, run `npm install` and then `npm run dev`.
4. Open the client at `http://localhost:5173`, the API health endpoint at `http://localhost:5000/api/v1/health`, and the API reference at `http://localhost:5000/api/docs`.
5. To load local demo data into an empty database only, run `npm --prefix server run seed`.

## Local Docker stack

1. Copy `.env.docker.example` to `.env` at the repository root. Use two different random values of at least 32 characters for the JWT secrets.
2. Run `docker compose -f docker-compose.yml up --build -d`.
3. Open the client at `http://localhost:8080`, the API health endpoint at `http://localhost:5000/api/v1/health`, and the API reference at `http://localhost:5000/api/docs`.
4. For local demo data only, run `docker compose exec api npm run seed`. The seed script clears and recreates demo users and reference collections; do this only against an empty local database.
5. Run `docker compose down` to stop the services. `docker compose down -v` also deletes the local MongoDB volume.

The compose MongoDB has no authentication and is bound to localhost for local development only. Do not expose it to a network. Production uses MongoDB Atlas.

## API on Render or Railway

Deploy the `server` directory as the service root. Use Node.js 20 or newer. For a native Node service, use `npm ci` as the install command and `npm start` as the start command. The supplied `server/Dockerfile` can be used for a Docker service. Set the health check path to `/api/v1/health`.

Configure the API environment variables in the hosting dashboard. Set `NODE_ENV=production`, `MONGODB_URI` to the Atlas connection string, `CLIENT_URL` to the deployed HTTPS Vercel origin, and `TRUST_PROXY_HOPS=1` when the provider places one trusted reverse proxy in front of the service. Production startup rejects localhost client URLs and identical access/refresh JWT secrets. Set `CORS_ORIGINS` to any additional exact HTTPS browser origins, comma separated. Avoid wildcard origins.

If the service uses a separate API hostname, configure the Razorpay webhook URL as `https://<api-host>/api/v1/payments/webhook`. Use the production webhook secret and production Razorpay keys. Keep provider credentials server-side.

## Client on Vercel

Import the repository and set the project root to `client`. Use `npm run build` and `dist` as the output directory. Set `VITE_API_URL=https://<api-host>/api/v1` for production and configure the same variable in preview environments if needed. `VITE_SOCKET_URL` is optional; when omitted, the client derives the Socket.IO origin from `VITE_API_URL`. Ensure the API allows the deployed client origin for Socket.IO as well as HTTP. Add each allowed preview origin to the API's `CORS_ORIGINS` list. Redeploy the client whenever either Vite variable changes because Vite embeds them at build time.

Local development runs only while the local services and computer are available. For continuous access, deploy the API, client, and database using the hosting steps above; Socket.IO live updates use the deployed API service.

## MongoDB Atlas

Create a production cluster and database user with a long, unique password. Restrict network access to the API provider's static egress IPs where available; avoid `0.0.0.0/0` unless the provider requires it and there is no narrower supported option. Use the TLS connection string in `MONGODB_URI`. Enable backups and alerts, and grant the API user only the permissions it needs for the application database and indexes.

Before the API starts receiving traffic, create the declared indexes once with `cd server` and `npm run db:indexes`. Production disables automatic index creation. The script calls `createIndexes()` for each registered Mongoose model and does not drop existing indexes. Review index changes against a staging copy first, especially the issue geospatial and text indexes.

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `NODE_ENV` | Yes in production | Use `production` to disable dev behavior and automatic index creation. |
| `PORT` | Provider supplied | HTTP listener; defaults to `5000`. |
| `MONGODB_URI` | Yes | Atlas URI in production; local Mongo URI for development. |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Yes | Separate random secrets, each at least 32 characters. Rotate by planning for active sessions to expire. |
| `JWT_ACCESS_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_IN` | No | Token lifetimes; defaults are `15m` and `7d`. |
| `CLIENT_URL` | Yes in production | Main client origin used for HTTP and Socket.IO CORS. |
| `CORS_ORIGINS` | No | Extra exact origins, comma separated; include preview URLs only as needed. |
| `TRUST_PROXY_HOPS` | Provider dependent | Set `1` behind one trusted proxy so Express uses the right client IP for rate limits. |
| `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX` | No | Global request limit; defaults to 15 minutes and 100 requests. Tune against real traffic. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` | Optional integration | Verification and reset email delivery. Without credentials the service uses its development fallback; configure real SMTP before public launch. |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_FOLDER` | Optional integration | Persistent photo upload storage. Configure all three credentials together for production. |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Optional integration | Priority fee order, server-side capture verification, and raw-body webhook signature checks. Configure all three for payments. |
| `PRIORITY_FEE_AMOUNT`, `PRIORITY_SLA_REDUCTION_PERCENT` | No | Fee in paise and SLA reduction percentage; defaults to `10000` and `50`. |
| `LOG_LEVEL` | No | Winston log level; use `info` or `warn` in production. |

Never commit `.env` files or paste production secrets into tickets or logs. `.env.example` documents the API's local configuration; `.env.docker.example` is for a local stack only.

## Security, indexes, and seed data release checklist

- [ ] Use HTTPS for client, API, and Atlas connections; verify production CORS and Socket.IO origins are exact.
- [ ] Set distinct high-entropy JWT secrets and provider credentials in the hosting secret manager. Confirm secrets do not appear in client `VITE_*` variables, logs, or the OpenAPI document.
- [ ] Run `npm audit` for the full server dependency tree and review development/test advisories before release; `npm audit --omit=dev` checks production packages separately.
- [ ] Keep the production API on `NODE_ENV=production`, set the trusted proxy hop count, configure SMTP and photo storage, and confirm global rate limits are appropriate.
- [ ] Confirm admin routes require the admin role, issue/SLA/conversation reads enforce ownership or assignment, and public analytics return aggregate data only.
- [ ] Confirm checkout verification checks the HMAC and provider capture, webhook verification uses the raw body and event ID, and payment/refund operations are audited.
- [ ] Create indexes before launch with `npm run db:indexes`; verify unique user/category/payment indexes plus issue geospatial, text, status, SLA, and ownership indexes in Atlas.
- [ ] Review backup retention, database access grants, Atlas network access, image retention, and production log retention.
- [ ] Do not run `npm run seed` in production. It contains known demo accounts and deliberately refuses to run when `NODE_ENV=production`. Use the admin API to create the first production administrator through a controlled bootstrap process.
- [ ] In a fresh non-production database, run the seed command and confirm demo auth, issue, category, ward, department, and SLA records before acceptance.
- [ ] Run `npm test` and the production client build against the release candidate before deploying.

## Tests and API docs

From `server`, run `npm test`. On its first run, Jest downloads a MongoDB 7.0.14 test binary into the ignored `server/.cache` directory, starts a temporary database, exercises auth, issue creation, SLA breach and ownership, payment order and checkout verification, webhook idempotency, and the OpenAPI routes, then removes the temporary database. The OpenAPI JSON is available at `/api/docs/openapi.json`; the Swagger UI is at `/api/docs`.
