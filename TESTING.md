# Testing & Verification Guide

## Automated Test Suites

### 1. TypeScript & Production Bundle Check
```bash
npm run build
```
Runs `tsc --noEmit` across all TypeScript/TSX sources and builds the Vite production bundle into `dist/`.

### 2. Unit Tests (`checks.ts`)
```bash
npm test
```
Uses Node's built-in test runner (`tsx --test checks.ts`) to verify:
- Match scoring breakdown (`School` 35, `Employer` 20, `Topics` up to 45, max 100) and deduplication.
- Personalized draft generation and `rewrite` tone/length formatting.
- Startup directory integrity (33 unique founders, 30 unique domains, 5 published contacts).
- PDF text field extraction boundaries.
- Password hashing (`scrypt` + `timingSafeEqual`), auth input validators, and cookie parsing.
- Workspace isolation, atomic job claiming, and duplicate inbox delivery prevention.

### 3. API & Isolation Integration Tests (`integration-test.mjs`)
```bash
npm run test:integration
```
Boots `server.ts --production --smoke` against an isolated temporary store and verifies:
- `/api/health` and `/api/auth/me` public responses.
- `401` enforcement on unauthenticated `/api/state` and mutation requests.
- Cross-visitor workspace isolation across two concurrent demo sessions.
- Account registration, duplicate email `409`, login persistence, and logout session invalidation.
- `403` rejections for disallowed `Origin` headers, non-JSON payloads, and disabled `/api/self`.
- DB-backed scheduling, simulated inbox delivery, and `.eml` MIME generation.

### 4. Scheduler Lifecycle Test (`schedule-test.mjs`)
```bash
node schedule-test.mjs
```
Tests past-date rejection (`400`), scheduling, cancelling back to `Draft`, rescheduling, automated background execution, simulated inbox capture, and `.eml` MIME output.

### 5. End-to-End Browser QA (`smoke.mjs`)
```bash
npm run test:e2e
```
Launches headless Microsoft Edge / Chromium via `playwright-core` against a fresh isolated server and verifies:
- Network error recovery on bootstrap.
- Landing page, **Try Demo**, **Build my profile**, and two-context isolation.
- Client-side PDF résumé upload and field extraction.
- All 33 founder profiles, YC source links, keyboard navigation, and focus restoration.
- Filters (industry, city, stage, shortlist, search) and domain MX check across all 30 domains.
- `Ctrl+K` Workspace Tools (Find, Pipeline, Compare, Calendar, Costs, CSV, Coach, Dark/Light mode).
- Responsive layout with zero horizontal overflow at `320px`, `375px`, `390px`, `430px`, `680px`, `768px`, `900px`, `1024px`, `1280px`, `1366px`, and `1920px`.
- Draft editing, unsaved-change confirmation, error recovery, test send, Simulated Inbox viewer, reminders, and outcome updates.

### 6. MongoDB Integration Testing
To run the E2E suite against a dedicated MongoDB test instance:
```powershell
$env:RELAY_TEST_URI="mongodb://127.0.0.1:27017"
npm run test:e2e
```
*Note: `RELAY_TEST_URI` uses a fresh `relay_qa-*` database and never touches production data.*
