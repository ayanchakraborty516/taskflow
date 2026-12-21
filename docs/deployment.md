# TaskFlow 2.0 — Deployment Guide (Vercel + Render + Neon)

Low-cost, HTTPS-first public deployment architecture for TaskFlow 2.0:

- **Frontend:** Vercel (`client/`) — static React 18 / Vite 6 SPA
- **Backend:** Render (`server/` via root workspace) — Express 5 API + Socket.IO WebSockets
- **Database:** Neon — Serverless PostgreSQL 18 (with TLS)
- **Email (Free Tier):** Resend HTTP API (`3,000` emails/month free, zero extra backend dependency)
- **Attachments (Optional Free Tier):** Cloudflare R2 / Backblaze B2 / Supabase S3 via the built-in zero-dependency AWS SigV4 adapter

---

## 1. Provision Neon PostgreSQL

1. Create a Neon project running **PostgreSQL 17/18**.
2. Copy the **pooled** connection string (or direct connection string) with `?sslmode=require`.
   - For `prisma migrate deploy` in production, copy the **direct** (non-pooler) URL and set it as `DIRECT_DATABASE_URL` on Render (`prisma.config.ts` automatically prefers `DIRECT_DATABASE_URL` for migrations while runtime keeps pooled `DATABASE_URL`).
3. No manual SQL is needed for baseline deployment; `prisma migrate deploy` applies all migrations cleanly on Render startup.
4. Keep `server/prisma/rls.sql` and `scripts/db/*.sql` for least-privilege `taskflow_app` / `taskflow_migrator` provisioning when hardening beyond the default owner role.

---

## 2. Deploy Backend on Render

1. Connect the GitHub repository to Render and choose **Blueprint** (`render.yaml` is at the repo root).
2. Populate all `sync: false` environment variables:
   - `DATABASE_URL`: Neon pooled PostgreSQL URL with `?sslmode=require`
   - `DIRECT_DATABASE_URL`: Neon direct (non-pooler) PostgreSQL URL with `?sslmode=require` for Prisma migrations
   - `CLIENT_ORIGIN`: Exact Vercel HTTPS origin (e.g. `https://taskflow.vercel.app`; comma-separated if adding a custom domain)
   - `APP_BASE_URL`: Canonical Vercel HTTPS URL for password-reset and invitation links
   - `JWT_ACCESS_SECRET`: 64 random hex chars (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`)
   - `RATE_LIMIT_SECRET`: **Distinct** 64 random hex chars
   - `RESEND_API_KEY` & `EMAIL_FROM`: From Resend dashboard (required for production password resets and workspace invites)
   - Persistent file attachments across Render restarts (`STORAGE_PROVIDER=s3` is enabled in `render.yaml`): `S3_BUCKET`, `S3_REGION=auto`, `S3_ENDPOINT` (`https://...`), `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`
3. Render automatically builds with `npm ci --include=dev && npm run prisma:generate --workspace=server` (ensuring `prisma` CLI is available even with `NODE_ENV=production`), runs `npm exec --workspace=server -- prisma migrate deploy`, starts Express + Socket.IO, and probes `/api/v1/ready`.

> **Cross-Site Cookie Note:** Because `*.vercel.app` and `*.onrender.com` are different sites, `COOKIE_TOPOLOGY=cross-site` is pre-set in `render.yaml` (`HttpOnly`, `Secure`, `SameSite=None`, `Partitioned`). Both frontend and backend **must** be served over HTTPS.

> **Rate Limiting Note:** Single-instance Render deployments use `express-rate-limit`'s built-in store. If scaling to multiple backend instances, attach a shared Redis store.

---

## 3. Deploy Frontend on Vercel

1. Import the GitHub repository into Vercel.
2. Set **Root Directory** to `client`.
3. Vercel detects Vite (`npm run build`, output `dist`) and applies `client/vercel.json` (SPA rewrites + security headers including HSTS and CSP allowing Google Fonts and `https://*.onrender.com` / `wss://*.onrender.com`). Tighten `connect-src` in `client/vercel.json` to your exact Render service origin or custom API domain once provisioned.
4. Set environment variables:
   - `VITE_API_BASE_URL`: `https://<your-render-service>.onrender.com/api/v1`
   - `VITE_SOCKET_URL`: `https://<your-render-service>.onrender.com`
5. Redeploy if `CLIENT_ORIGIN` on Render changes.

---

## 4. Post-Deployment Smoke Checks

1. `GET https://<render-url>/api/v1/health` → `200 OK`
2. `GET https://<render-url>/api/v1/ready` → `200 OK` (`database.status: "connected"`)
3. Register account → sign in → reload page (verify silent HttpOnly cookie refresh)
4. Create workspace → invite second email → accept invitation → create project & task
5. Open project in two browser tabs → move a task → confirm live Socket.IO update
6. Check Dashboard KPIs, My Tasks queue, Notifications bell, and attachment upload/download
