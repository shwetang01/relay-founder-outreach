# Relay

**AI-powered founder discovery and personalized career outreach platform for Indian startups**, built with React, TypeScript, Node.js, Express, MongoDB, and open-source AI.

- **Live Demo:** *(Deployment in progress — URL will be updated here once deployed)*
- **CI Status:** Automated TypeScript check, unit tests, integration tests, production build, and secret scanning via GitHub Actions (`.github/workflows/ci.yml`).

---

## Product Screenshots

> *Sanitized screenshots generated from an isolated demo workspace (sample résumé data and simulated inbox only).*

| Landing & Try Demo | Founder Discovery |
| --- | --- |
| ![Landing Page](docs/screenshots/landing.png) | ![Founder Discovery](docs/screenshots/desktop.png) |

| Founder Profile & Match Breakdown | Outreach & Simulated Inbox | Mobile Responsive View |
| --- | --- | --- |
| ![Founder Profile](docs/screenshots/founder.png) | ![Outreach Tracking](docs/screenshots/outreach.png) | ![Mobile View](docs/screenshots/mobile.png) |

---

## Problem Statement

Students and early-career engineers cold-emailing Indian startup founders face three recurring bottlenecks:
1. **Opaque relevance:** Generic directories do not explain *why* a student matches a founder's background or focus.
2. **Unverified contact guesswork:** Many tools blur published addresses with unverified guesses, risking bounced or spammy outreach.
3. **Unsafe experimentation:** Prototyping cold-email workflows without strict delivery isolation risks sending accidental test emails to real founders.

Relay solves this by pairing transparent, rule-based profile matching with explicit contact-confidence labels, optional open-source AI drafting, and a safe simulated inbox.

---

## Key Features

- **Isolated Public Demo & Account Auth:** One-click **Try Demo** provisions an isolated 24-hour workspace (`HttpOnly` cookie + MongoDB TTL), alongside full email/password registration and login (`scrypt` salted password hashing).
- **Client-Side Résumé Parsing & OCR Fallback:** Parses selectable-text PDFs locally via `PDF.js` (up to 5 MB / 10 pages), falling back to concurrency-guarded `Tesseract.js` PNG OCR only for scanned pages.
- **Transparent Founder Ranking:** Ranks 33 founders across 30 Indian startups (`0–100` score) with an explicit point breakdown.
- **Email Discovery & MX Verification:** Distinguishes published founder/team addresses (`5` of `33`) from first-name guesses (`28` of `33`), runs live DNS MX routing checks across the 30 curated domains (5-minute cache), and includes a pattern-inference Research Lab.
- **AI & Template Email Composer:** Supports local `Qwen2.5 0.5B Instruct` (`node-llama-cpp`), optional on-demand in-browser `SmolLM2-135M-Instruct` (`@huggingface/transformers`), and deterministic templates—always displaying whether AI or template fallback was used.
- **Safe Simulated Inbox & UTC Scheduler:** Captures test sends, scheduled sends, and Day-3 / Day-7 follow-up sequences as RFC-2822 MIME messages inside each user's Simulated Inbox (`inbox@relay.test`). Never emails real founders.
- **Workspace Tools (`Ctrl + K`):** Find, Compare (up to 3 founders), Drag-and-Drop Pipeline Kanban, Calendar, Cost Calculator, Career Coach, CSV Import/Export (formula-escaped), and Light/Dark indigo-and-mint UI.
- **Browser Clipper Extension (`extension/`):** Minimal Manifest V3 extension that captures an active company site into a pipeline-ready CSV.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| Frontend | React 19, TypeScript, Vite 6, Lucide React, PDF.js, PapaParse |
| Backend | Node.js 22, Express 5, Nodemailer (`streamTransport`), Tesseract.js |
| Database | MongoDB Atlas (with local JSON fallback for offline dev/testing) |
| AI / Inference | Qwen2.5 0.5B Instruct (`node-llama-cpp`, local) · SmolLM2-135M (`@huggingface/transformers`, optional browser) · Deterministic Templates |
| Testing & CI | `node:test` + `tsx`, HTTP Integration Suite, Playwright (`msedge`/Chromium), GitHub Actions |

---

## Architecture

```mermaid
flowchart LR
  Browser["Browser SPA (React + Vite + PDF.js + Optional Browser AI)"]
  API["Express 5 Server (Single Origin)"]
  Auth["Auth & Demo Isolation (scrypt + HttpOnly Cookie)"]
  Rank["Ranking & Template Engine"]
  Scheduler["DB-Backed Scheduler (Atomic Claim + Catch-Up)"]
  DNS["DNS MX Resolver (30 Approved Domains)"]
  OCR["Tesseract.js OCR (PNG Only)"]
  LocalLLM["Local Qwen2.5 0.5B (Optional Offline)"]
  DB["MongoDB Atlas (users, sessions, workspaces, jobs, inbox, founders)"]

  Browser <-->|"HTTPS + SameSite=Lax Cookie"| API
  API --> Auth
  API --> Rank
  API --> Scheduler
  API --> DNS
  API --> OCR
  API --> LocalLLM
  Auth --> DB
  Scheduler --> DB
  API --> DB
```

---

## AI and Personalization Approach

1. **Ground-truth assembly:** Subject, greeting, shared school/employer hook, project sentence, career goal, and founder-specific question are assembled deterministically from the user's verified profile fields and curated company metadata (`data.ts`).
2. **Scoped AI opening:** When an AI model is active, it generates only the 1–2 sentence opening paragraph connecting the applicant's interests to the company's focus, filtered by strict regex guardrails (`length`, punctuation, no placeholders/URLs/headers).
3. **Honest attribution:** Every generation explicitly badges its source (`AI · Local Qwen`, `AI · Browser SmolLM2`, or `Template fallback`). Template outputs are never labeled as AI-generated.
4. **Zero mandatory paid APIs:** No API keys are stored in the repository or client bundle.

---

## Founder Database Sourcing Methodology

- **Pool:** **30 Indian startups** and **33 founders** across Fintech, Commerce, AI, SaaS, Healthcare, Education, Operations, and Developer Tools (`data.ts` + `directory.ts`).
- **Source:** Manually reviewed from the public [Y Combinator India directory](https://www.ycombinator.com/companies/location/india) and individual YC company pages. Every founder card links to its YC source URL.
- **Stage bands:** Cohort years are mapped transparently to editorial maturity bands (`Emerging`: 2025+, `Growth`: 2021–2024, `Established`: pre-2021, `Public`: Groww and Meesho per YC).

---

## Email Discovery and Verification Methodology

- **Published contacts (5 / 33):** 1 published founder address (`rishi@waybill.to`) and 4 published shared team addresses (`founders@lab0.ai`, `founders@frekil.com`, `founders@optifye.ai`, `founders@infinityapp.in`) sourced directly from linked YC profiles.
- **Inferred addresses (28 / 33):** Marked explicitly as `Guess · low` (`firstname@domain`).
- **Pattern inference (Research mode):** Requires at least two distinct public work-email examples (`First Last email`) matching a common convention (`first`, `first.last`, `flast`, `first_last`) before suggesting an unverified pattern.
- **MX routing vs. mailbox verification:** `POST /api/domains` performs `resolveMx` via `node:dns/promises` exclusively against the 30 approved domains. Relay performs **zero SMTP mailbox probing** (`VRFY`/`RCPT TO`) and truthfully reports `Verified mailboxes: 0`.

---

## Matching Algorithm

Each founder is scored from `0` to `100` (`rank()` in `data.ts`):
- **School overlap (`+35`):** Exact case-insensitive token match between `Profile.Education` and `founder.school`.
- **Employer overlap (`+20`):** Exact case-insensitive token match between `Profile.Companies` and `founder.company`.
- **Topic overlap (`+15` per distinct match, capped at `45`):** Matches `founder.sector` and `founder.tags` against `Profile.Interests` + `Profile.Skills`, with curated synonym normalization (e.g., `artificial intelligence` -> `ai`, `payment gateways` -> `payments`, `rest api` -> `apis`).

---

## Email Scheduling Architecture

- **UTC persistence:** Scheduled tests and Day-3 / Day-7 follow-up sequence steps (rolling weekend dates to Monday) are stored in MongoDB (`jobs` collection) with UTC timestamps and displayed in the user's local timezone.
- **Atomic claiming & idempotency:** Jobs are claimed atomically via `findOneAndUpdate` with a 60-second stale-lock recovery window, retried up to 3 times on error, and protected against duplicate delivery by a unique sparse `jobId` index on `inbox`.
- **Wake-up catch-up:** On server startup and whenever `/api/state` loads, overdue pending jobs are processed immediately—ensuring reliability even on free-tier hosts that spin down when idle.

---

## Cost Analysis per 1,000 Founders

- **Software & lookup APIs:** **₹0** incremental cost (Node.js DNS MX resolution, open-source PDF.js/Tesseract, MongoDB Atlas M0 free tier, Render free web tier).
- **Manual human verification:** Assuming 3 minutes per record at ₹300/hour (₹5/minute), reviewing 1,000 founder records manually costs **₹15,000** (~₹15/record). The built-in **Costs** calculator lets users model custom review percentages and cost per confirmed contact.

---

## Local Installation & Setup

### Prerequisites
- Node.js 22+ and npm 10+

### Steps
```bash
git clone https://github.com/<your-username>/relay-founder-outreach.git
cd relay-founder-outreach
npm ci
```

### Environment Variables
Copy `.env.example` to `.env` for local configuration:
```bash
cp .env.example .env
```
Key variables (see [`.env.example`](.env.example) for full documentation):
- `MONGODB_URI`: Optional locally (uses `.local/store.json` if omitted); recommended for production.
- `NODE_ENV`: `development` or `production`.
- `PUBLIC_MODE`: `true` in hosted environments (disables local Gmail self-test).
- `DISABLE_LOCAL_LLM`: Set `true` in low-memory containers; keep `false`/unset locally to use Qwen.

### Local AI Model Installation (Optional)
Download the 491 MB Apache-2.0 `Qwen2.5 0.5B Instruct Q4_K_M` GGUF weights with SHA-256 verification:
```bash
npm run model
```

### Run Locally
```bash
# Development server (Vite middleware + Express API)
npm run dev

# Production build & start
npm run build
npm start
```
Open `http://127.0.0.1:4173`.

---

## Production Deployment

See [DEPLOYMENT.md](DEPLOYMENT.md) for step-by-step instructions covering **Render (Free Web Service)** + **MongoDB Atlas (Free M0)** (`render.yaml`) and **Docker** (`Dockerfile`).

---

## Testing

See [TESTING.md](TESTING.md) for details on all suites:
```bash
npm test                  # Unit tests (scoring, auth, DB isolation, scheduler)
npm run test:integration  # HTTP API, auth, isolation, scheduler & inbox tests
node schedule-test.mjs    # End-to-end scheduler lifecycle test
npm run test:e2e          # Full Playwright browser QA suite
```

---

## Security & Privacy

See [SECURITY.md](SECURITY.md) for the full audit, covering `scrypt` password hashing, `HttpOnly` session cookies, demo TTL isolation, SSRF domain allowlisting, PNG magic-byte checks, CSV formula escaping, rate limiting, and `.gitignore` exclusions.

---

## Known Limitations & Future Improvements

- **Free-tier cold starts:** Free cloud web services spin down after 15 minutes of inactivity (~30–60s cold start), so exact-second delivery is not guaranteed while sleeping; overdue jobs execute immediately upon wake-up.
- **No server-side LLM on 512 MB free containers:** Cloud deployments rely on deterministic templates and optional in-browser `SmolLM2` (`@huggingface/transformers`), reserving `Qwen2.5 0.5B` for local runs.
- **Manual mailbox verification:** Relay checks domain MX routing only and does not verify individual mailboxes.
- **Future improvements:** Dedicated Redis/BullMQ worker queue for exact-second scheduling, OAuth-authorized Gmail/Outlook draft creation, and automated public RSS/changelog signal tracking.

---

## Author

**Shwetang Yadav**  
B.Tech Information Technology  
IIIT Bhopal
