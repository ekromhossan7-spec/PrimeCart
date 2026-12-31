# Prime Cart – Cloudflare Workers & Next.js Deployment Blueprint

This folder holds the ready-to-apply Cloudflare Workers + OpenNext configuration paired with the zero-Node edge runtime modules already built and verified in `src/edge/`:

- `src/edge/config.ts` — Typed Cloudflare Worker `Env` bindings (`TURSO_*`, `CREDENTIAL_ENCRYPTION_KEY`, `UPLOADS_BUCKET`, email/SMS/courier keys).
- `src/edge/db.ts` — Remote Turso HTTPS client using `@libsql/client/web` (no local `file:` SQLite fallback, no `node:fs`/`node:path`).
- `src/edge/crypto.ts` — Pure Web Crypto API (`crypto.subtle`) AES-256-GCM encryption **byte-for-byte compatible** with the existing `v1:iv:tag:ciphertext` secrets stored in Turso, plus SHA-256, unbiased 6-digit OTP generation, and SSRF validation.
- `src/edge/auth.ts` — Web Crypto PBKDF2-SHA256 (`pbkdf2_v1`) password hashing, timing-safe verification with legacy `scrypt` verifier hook, session rotation/revocation, `HttpOnly; Secure; SameSite=None; Partitioned` cookie helpers, and RBAC permission guards.
- `src/edge/r2.ts` — Cloudflare R2 upload/serve/delete adapter matching the app's JPG/PNG/WebP/GIF/AVIF allowlist and 10 MB limit.
- `src/edge/chat.ts` — Stateless Turso-backed Live Chat helpers for polling/SSE without `ws` (paired with the automatic polling fallback already active in the storefront and admin Live Chat UI).

## Why the live app here still runs Vite + Express

AI Studio's managed preview container runs a Vite + Express server (`tsx server.ts`) on port 3000 without Cloudflare R2 buckets, Durable Objects, or `wrangler` authentication. Keeping the active runtime intact preserves your live storefront, admin panel, and Change Password feature while giving you verified edge-ready modules for Cloudflare deployment.

## Cutover Checklist (When Deploying to Cloudflare)

1. **Create the R2 bucket** and upload the 6 existing images from `data/uploads/`:
   - `0271600d-4999-48ad-ad2b-f3a0c7c234c0.png`
   - `0ab8e7bd-422b-4cc7-bf0d-ccea15e0a36c.png`
   - `41327c2d-779d-4520-9436-6d4429d4e9f0.png`
   - `564c8059-347a-484b-9588-bb81d0a3ef7.png`
   - `5f67d17f-492c-45f9-8fb5-8cb848f76bbd.png`
   - `eaf4a7ad-606a-4786-9250-0e3ee669d66c.png`
   ```bash
   npx wrangler r2 bucket create prime-cart-uploads
   ```
2. **Set Worker secrets** (must match the exact `CREDENTIAL_ENCRYPTION_KEY` used today so existing encrypted delivery/CAPI credentials decrypt cleanly):
   ```bash
   npx wrangler secret put TURSO_DATABASE_URL
   npx wrangler secret put TURSO_AUTH_TOKEN
   npx wrangler secret put CREDENTIAL_ENCRYPTION_KEY
   npx wrangler secret put ADMIN_EMAIL
   npx wrangler secret put RESEND_API_KEY
   npx wrangler secret put EMAIL_FROM
   npx wrangler secret put STEADFAST_API_KEY
   npx wrangler secret put STEADFAST_SECRET_KEY
   npx wrangler secret put TWILIO_ACCOUNT_SID
   npx wrangler secret put TWILIO_AUTH_TOKEN
   npx wrangler secret put TWILIO_FROM_NUMBER
   ```
3. **Scaffold Next.js App Router + `@opennextjs/cloudflare`:**
   - Copy `wrangler.jsonc`, `open-next.config.ts`, and `next.config.ts` to the project root of your Next.js deployment repo.
   - Wrap each of the 102 `/api/*` handlers into `app/api/.../route.ts` calling `src/edge/{db,auth,crypto,r2,chat}.ts`.
   - Map `GET /uploads/[filename]/route.ts` to `serveImageFromR2(env.UPLOADS_BUCKET, filename)`.
   - Port the 45 routes from `react-router-dom` to `app/` pages with `generateMetadata()` for storefront and `/landing/[slug]`.
4. **Build & deploy:**
   ```bash
   npx @opennextjs/cloudflare build
   npx wrangler deploy
   ```
