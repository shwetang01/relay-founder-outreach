# Proofr Founding Full-Stack Internship — Submission Summary

## Links
- **Live Application:** *(Deployment in progress — will be updated immediately after Render deploy)*
- **GitHub Repository:** https://github.com/shwetang01/relay-founder-outreach

---

## 1. What I Built
I built **Relay**, a founder discovery, match-ranking, and safe cold-outreach workspace tailored to Indian startups. Inspired by Mapped's core flow, Relay lets a student import a PDF résumé (or start from a pre-loaded demo profile), ranks 33 founders across 30 Indian startups by transparent overlap signals, checks domain MX routing and published contact evidence, drafts personalized outreach emails with optional open-source AI or deterministic templates, and manages test deliveries, UTC-backed scheduled sends, follow-up sequences, a Kanban pipeline, and outreach analytics inside an isolated workspace.

## 2. How the Application Works
1. **Isolated Entry (`Try Demo` or Account Auth):** Evaluators can click **Try Demo** to receive an instant, isolated 24-hour workspace (`HttpOnly` session cookie + MongoDB TTL isolation) pre-populated with a sanitized résumé-based profile, or register an email/password account.
2. **Background Ingestion:** Users upload a PDF résumé (parsed client-side via `PDF.js`, with concurrency-guarded server-side `Tesseract.js` OCR fallback for scanned pages) or edit profile fields directly.
3. **Deterministic Ranking:** Every founder is scored out of 100 (`School` = 35, `Employer` = 20, `Skills/Interests` = 15 per distinct match up to 45, including curated synonym normalization).
4. **Email Evidence & Drafting:** Users inspect whether a contact address is a published founder email, a shared `founders@` inbox, or an unverified first-name pattern, run live DNS MX routing checks, and draft emails with tone/length controls and explicit AI vs. template attribution.
5. **Safe Delivery & Tracking:** Test sends, scheduled sends, and Day-3/Day-7 follow-up sequences never email real founders; they generate RFC-2822 MIME payloads stored in a persistent **Simulated Inbox (`inbox@relay.test`)** and update outreach status and reply-rate analytics.

## 3. How I Sourced the Startup Database
I manually curated **30 India-focused companies** and **33 founders** from the public **Y Combinator India directory** and individual YC company pages across Fintech, Commerce, AI, SaaS, Healthcare, Education, Operations, and Developer Tools. Every record links directly to its YC source URL. Stage bands (`Emerging`, `Growth`, `Established`, `Public`) are derived transparently from YC cohort years and public status rather than unverified funding rumors.

## 4. How Founder Email Discovery Works
Relay separates verified facts from guesses:
- **Published contacts (5 of 33):** 1 published founder address (`rishi@waybill.to`) and 4 published shared team addresses (`founders@lab0.ai`, `founders@frekil.com`, `founders@optifye.ai`, `founders@infinityapp.in`) taken directly from linked YC company pages.
- **Unverified patterns (28 of 33):** Labeled explicitly as `Guess · low` (`firstname@domain`).
- **Research Mode:** Lets users enter two distinct public work-email examples for a company (`First Last email`) to infer common corporate patterns (`first`, `first.last`, `flast`, `first_last`) without automated scraping or mailbox probing.

## 5. Verification Methodology
- **Domain MX routing (`node:dns/promises`):** Resolves MX records across the fixed allowlist of 30 curated startup domains (cached 5 minutes) to confirm whether each domain routes email.
- **Zero SMTP probing:** Relay deliberately avoids `VRFY`/`RCPT TO` mailbox probing and catch-all brute-forcing, reporting `Verified mailboxes: 0` honestly until direct human confirmation or public corroboration exists.

## 6. Cost per 1,000 Founders
- **Infrastructure & Lookup APIs:** **₹0** incremental API fees (built-in Node.js DNS MX lookups, open-source PDF.js/Tesseract, MongoDB Atlas M0 free tier, and Render free web service).
- **Manual Review Labor:** At ~3 minutes per record for human verification of public sources and an assumed ₹300/hour operator cost (₹5/minute), reviewing 1,000 records costs **₹15,000** (or **₹75,000 / ₹75 per confirmed contact** if 20% require manual corroboration and yield confirmed addresses — modeled interactively inside Relay's built-in **Costs** calculator).

## 7. AI Tools Used
- **Local Server Inference:** `Qwen2.5 0.5B Instruct` (Q4_K_M GGUF, ~491 MB, Apache-2.0) running locally via `node-llama-cpp` on CPU when downloaded via `npm run model`.
- **Optional Browser Inference:** `SmolLM2-135M-Instruct` (quantized ONNX) via `@huggingface/transformers` running on-demand in WebGPU/WASM in the user's browser with zero server RAM and zero API keys.
- **Honest Deterministic Fallback:** When no AI model is loaded (such as on 512 MB free-tier cloud containers), Relay generates structured drafts using profile-grounded templates and explicitly labels them as `Template fallback`.

## 8. Technical Trade-offs
- **Single-origin Render + MongoDB Atlas vs. split Vercel + Render:** Single-origin eliminates cross-origin `SameSite=None` cookie issues and CORS split-brain at the cost of a 30–60s cold start after 15 minutes of free-tier inactivity (mitigated with client cold-start retries and opportunistic overdue-job catch-up on `/api/state`).
- **Disabling server-side GGUF in cloud deployment:** Loading a 491 MB GGUF model exceeds Render's 512 MB free container RAM, so server-side Qwen is reserved for local runs (`DISABLE_LOCAL_LLM=true` in cloud) while optional Browser AI + deterministic templates keep the hosted app fast and reliable.
- **Manual human verification over paid enrichment APIs:** Zero recurring SaaS cost and full compliance with site terms, trading automated coverage for explicit confidence labeling.

## 9. Future Improvements
- OAuth sign-in and user-authorized Gmail/Outlook draft creation (keeping human-in-the-loop send confirmation).
- Dedicated background worker queue (e.g., BullMQ + Redis) for exact-second scheduling when upgrading off free-tier sleeping containers.
- Automated public RSS/changelog monitoring for startup hiring and product-launch signals.
- Multi-resume support with role-specific profile variants.
