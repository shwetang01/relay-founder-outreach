# Security & Privacy Overview

## Threat Model & Controls

### 1. Authentication & Session Isolation
- **Password storage**: Uses Node.js `crypto.scrypt` with a unique 16-byte random salt per user and `crypto.timingSafeEqual` during verification. Passwords require 8–128 characters.
- **Session cookies**: 256-bit random tokens are generated per login/demo session; only the SHA-256 hash (`tokenHash`) is stored in MongoDB. Cookies are issued with `HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` on HTTPS requests.
- **Tenant & Demo isolation**: Every protected API endpoint (`/api/state`, `/api/inbox`, `/api/studio`, `/api/:action`, `/api/generate`, `/api/coach`, `/api/ocr`, `/api/domains`) requires a valid `relay_session` cookie and scopes all database reads/writes strictly to `session.ownerId`.
- **Automatic demo expiry**: Temporary demo sessions (`demo_<uuid>`) carry a 24-hour `expiresAt` timestamp enforced by MongoDB TTL indexes across `sessions`, `workspaces`, and `inbox`.

### 2. Email Safety
- **Zero real-founder emails**: No external SMTP delivery to founders exists anywhere in the codebase. All test sends, scheduled sends, and follow-up sequences generate RFC-2822 MIME payloads via Nodemailer `streamTransport` and store them in the user's isolated Simulated Inbox (`inbox` collection).
- **Public SMTP lock**: The optional local-only Gmail self-test route (`POST /api/self`) is strictly disabled (`403`) whenever `PUBLIC_MODE=true`, `ALLOW_LOCAL_SELF_EMAIL !== "true"`, or for any demo session.

### 3. Input Validation & Injection Protection
- **Strict field validation**: Profile fields (`<= 350` chars, no `\r\n`), subjects (`<= 200` chars, no `\r\n` header injection), bodies (`<= 5000` chars), ISO dates, and valid founder names are validated server-side before persistence.
- **Request size caps**: JSON payloads are capped at `64kb`; OCR PNG uploads are capped at `6mb` and verified against the 8-byte PNG magic header (`89 50 4E 47 0D 0A 1A 0A`).
- **CSV formula injection defense**: Exports use `Papa.unparse(..., { escapeFormulae: true })`, and CSV imports sanitize leading `=`, `+`, `-`, `@`, `\t`, and `\r` characters while capping import size (`512 KB`, `200` rows).
- **SSRF prevention**: `POST /api/domains` only resolves MX records for the hardcoded allowlist of 30 curated startup domains (`ALLOWED_DOMAINS`). Arbitrary hostnames/URLs are never fetched or resolved by the server.

### 4. Transport, Headers & Rate Limiting
- **HTTP security headers**: Sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin`, and a production `Content-Security-Policy`.
- **CSRF defense**: Mutating `/api/*` requests require `Content-Type: application/json` (or `image/png` for `/api/ocr`), validate the `Origin` header against same-origin / `ALLOWED_ORIGINS`, and use `SameSite=Lax` cookies.
- **Rate limiting**: Sliding-window per-IP rate limits protect general API routes (`300/min`), authentication routes (`60/15min`), AI/domain checks (`60/5min`), and OCR (`20/5min` plus 1-at-a-time concurrency lock).

### 5. Repository Hygiene
- `.gitignore` excludes `.env`, `.env.*` (except `.env.example`), `.local/`, `*.gguf`, `*.eml`, `*.pdf`, `*.docx`, `*.zip`, `dist/`, and `node_modules/`.
- CI runs automated secret and sensitive-file checks on every push and pull request.
