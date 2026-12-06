# Deployment Guide

## Recommended Free-Tier Architecture (Single-Origin)

Relay runs as a **single-origin Node.js + Express web service** serving both the compiled Vite React frontend (`dist/`) and the `/api/*` backend from one HTTPS domain, backed by **MongoDB Atlas M0 (Free Tier)**.

- **Why single-origin?** HTTP-only session cookies (`SameSite=Lax; HttpOnly; Secure`) work reliably across all browsers without cross-origin CORS or third-party cookie restrictions.
- **Zero-cost AI strategy:** Local `node-llama-cpp` Qwen2.5 0.5B inference (~491 MB GGUF) is disabled on 512 MB free cloud containers (`DISABLE_LOCAL_LLM=true`). Hosted visitors get instant deterministic personalized templates by default and can optionally enable **Browser AI** (`SmolLM2-135M-Instruct` via `@huggingface/transformers` in WebGPU/WASM) with zero server RAM or API keys.

## 1. MongoDB Atlas Setup (Free M0)

1. Create a free **M0** cluster at [MongoDB Atlas](https://www.mongodb.com/cloud/atlas).
2. Create a database user with `readWrite` access to the `relay` database.
3. Under **Network Access**, add `0.0.0.0/0` (required for dynamic free-tier cloud egress IPs) or your hosting provider's outbound IPs.
4. Copy the SRV connection string (`mongodb+srv://<user>:<password>@<cluster>.mongodb.net/?retryWrites=true&w=majority`).
5. On startup, `db.ts` automatically creates all required indexes, TTL expiration indexes (24h for demo workspaces/sessions/inbox), and idempotently seeds the `founders` collection (33 founders across 30 Indian startups).

## 2. Render Web Service Setup (Free Tier)

The repository includes [`render.yaml`](./render.yaml) for Blueprint or Git-connected deployment:

- **Runtime:** Node.js (22.x)
- **Branch:** `main` (auto-deploy enabled)
- **Build Command:** `NODE_LLAMA_CPP_SKIP_DOWNLOAD=true npm ci --ignore-scripts && npm run build`
- **Start Command:** `npm start`
- **Health Check Path:** `/api/health`

### Required Environment Variables

| Variable | Value | Purpose |
| --- | --- | --- |
| `NODE_ENV` | `production` | Enables static `dist/` serving, proxy trust, and production CSP |
| `PUBLIC_MODE` | `true` | Disables local Gmail self-test endpoint and enforces public demo isolation |
| `TRUST_PROXY` | `true` | Trusts `X-Forwarded-Proto` for `Secure` HTTP-only cookies |
| `DISABLE_LOCAL_LLM` | `true` | Skips loading 491 MB GGUF weights on 512 MB RAM containers |
| `MONGODB_URI` | `mongodb+srv://...` | Persistent MongoDB Atlas connection string |
| `MONGODB_DB` | `relay` | Target MongoDB database name |
| `ALLOWED_ORIGINS` | *(optional)* | Extra comma-separated CORS origins if needed |

## 3. Docker Deployment (Alternative)

A [`Dockerfile`](./Dockerfile) and [`.dockerignore`](./.dockerignore) are provided for any container host (Render Docker, Railway, Fly.io, Cloud Run):

```bash
docker build -t relay .
docker run -p 4173:4173 \
  -e MONGODB_URI="mongodb+srv://..." \
  -e NODE_ENV=production \
  -e PUBLIC_MODE=true \
  -e DISABLE_LOCAL_LLM=true \
  relay
```

## 4. Free-Tier Behavior Notes

- **Cold starts:** Free Render web services spin down after 15 minutes of inactivity and take ~30–60 seconds to wake up. The frontend includes automatic cold-start retry logic and a clear wake-up message.
- **Scheduled jobs:** Scheduled tests and follow-up sequence steps are persisted in MongoDB in UTC. Any jobs whose `scheduledAt` passed while the container was asleep are automatically claimed and processed on startup and when `/api/state` loads.
