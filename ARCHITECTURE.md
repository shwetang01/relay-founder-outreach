# Relay Architecture

## Overview

Relay is a single-origin full-stack web application for discovering Indian startup founders, ranking profile overlap, verifying domain MX routing, drafting personalized outreach emails, and managing simulated outreach schedules and analytics.

## System Topology

```mermaid
flowchart LR
  User["Browser (React + Vite + PDF.js + Optional Transformers.js)"]
  Express["Express.js Server (Node 22)"]
  Auth["Session & Auth (scrypt + HttpOnly Cookie)"]
  Scheduler["DB-Backed Job Scheduler (Atomic Claim + Catch-Up)"]
  DNS["DNS MX Resolver (30 Approved Domains)"]
  OCR["Tesseract.js OCR (PNG Only, Concurrency-Guarded)"]
  LLM["Optional Local Qwen2.5 0.5B (node-llama-cpp)"]
  Mongo["MongoDB Atlas (users, sessions, workspaces, jobs, inbox, founders)"]

  User <-->|"Same-Origin HTTPS + HttpOnly Cookie"| Express
  Express --> Auth
  Express --> Scheduler
  Express --> DNS
  Express --> OCR
  Express --> LLM
  Auth --> Mongo
  Scheduler --> Mongo
  Express --> Mongo
```

## Components

### 1. Frontend (React 19 + TypeScript + Vite)
- **`main.tsx`**: Session bootstrap with cold-start retry handling, navigation across Discover, Outreach, My Profile, and Email Checks, and state synchronization.
- **`features.tsx`**: Welcome/landing page with one-click **Try Demo** and email/password authentication, PDF résumé importer, search/filter controls, domain MX verification view, email composer, and **Simulated Inbox (`inbox@relay.test`)** viewer.
- **`studio.tsx`**: `Ctrl+K` Workspace Tools modal (Find, Compare, Drag-and-Drop Pipeline Kanban, Calendar, Cost Calculator, AI/Template Career Coach, CSV Import/Export) and founder research notes, synced per user via `/api/studio`.
- **`resume.ts`**: Client-side PDF parsing with `pdfjs-dist` (up to 5 MB, 10 pages); renders image-only pages to PNG and sends them to `/api/ocr` only when selectable text is absent.
- **`browserAi.ts`**: Optional, on-demand client-side inference via `@huggingface/transformers` (`HuggingFaceTB/SmolLM2-135M-Instruct` quantized in WebGPU/WASM) loaded only if explicitly enabled by the user.

### 2. Backend (Node.js 22 + Express 5)
- **`server.ts`**: Serves the built `dist/` SPA and `/api/*` endpoints from a single origin, enforces security headers, CORS/origin checks, per-route rate limiting, input validation, and graceful shutdown (`SIGTERM`/`SIGINT`).
- **`auth.ts`**: `crypto.scrypt` password hashing with random 16-byte salts and `timingSafeEqual`, SHA-256 hashed session tokens, `HttpOnly; SameSite=Lax` cookies (`Secure` on HTTPS), and isolated 24-hour temporary demo sessions (`demo_<uuid>`).
- **`db.ts`**: `RelayStore` managing MongoDB Atlas connection pooling, automatic index and TTL creation, idempotent startup seeding of the 33 founders / 30 startups directory, per-workspace mutex serialization, and local JSON fallback when `MONGODB_URI` is unset in local development/testing.
- **`scheduler.ts`**: Persistent DB-backed scheduler (`jobs` collection) with UTC timestamps, atomic `findOneAndUpdate` claiming, 60-second stale-lock recovery, retry with backoff, duplicate-delivery prevention (`jobId` unique index in `inbox`), and overdue job catch-up on server startup and `/api/state` requests.
- **`intelligence.ts`**: Local `node-llama-cpp` Qwen2.5 0.5B inference (disabled when `DISABLE_LOCAL_LLM=true` or weights are absent), deterministic template fallback, and cached 5-minute DNS MX lookups restricted to the 30 curated startup domains.

## Data Model (MongoDB)

- `founders`: 33 curated founder records across 30 Indian startups (unique index on `name`, index on `domain`).
- `users`: Registered accounts (`userId`, `email`, `name`, `passwordHash`).
- `sessions`: Active sessions (`tokenHash`, `ownerId`, `isDemo`, `expiresAt` with TTL index).
- `workspaces`: Per-user isolated workspace (`ownerId`, `profile`, `mail`, `saved`, `studio`, optional `expiresAt` TTL for demo workspaces).
- `jobs`: Persistent scheduled test and follow-up sequence jobs (`jobId`, `ownerId`, `kind`, `scheduledAt`, `status`, `attempts`, `lockedAt`).
- `inbox`: Simulated email deliveries (`id`, `ownerId`, `jobId` unique sparse index, `mime`, `subject`, `body`, `sentAt`, optional `expiresAt` TTL for demo workspaces).
