import express, { type NextFunction, type Request, type Response } from "express";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import nodemailer from "nodemailer";
import {
  clearSessionCookie,
  createDemoSession,
  hashPassword,
  hashToken,
  issueSession,
  resolveRequestSession,
  toSessionInfo,
  USER_TTL_MS,
  validateDisplayName,
  validateEmail,
  validatePassword,
  verifyPassword,
} from "./auth";
import {
  people,
  rank,
  rewrite,
  sample,
  tones,
  type State,
  type StudioCard,
  type StudioData,
} from "./data";
import { RelayStore, type SessionDoc } from "./db";
import {
  checkDomains,
  coachFallback,
  generate,
  ready,
} from "./intelligence";
import {
  deliverSimulatedEmail,
  processDueJobs,
  scheduleSequenceJobs,
  scheduleTestJob,
} from "./scheduler";

const testing = process.argv.includes("--smoke");
const serveStatic =
  process.argv.includes("--production") ||
  process.env.NODE_ENV === "production";
const isProduction = !testing && serveStatic;
const publicMode = isProduction && process.env.PUBLIC_MODE !== "false";

function validateEnv() {
  const rawPort = testing ? "0" : process.env.PORT || "4173";
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid PORT environment variable: ${rawPort}`);
  }
  const mongoUri = testing
    ? process.env.RELAY_TEST_URI
    : process.env.MONGODB_URI;
  if (
    mongoUri &&
    !/^mongodb(\+srv)?:\/\//i.test(mongoUri.trim())
  ) {
    throw new Error("Invalid MONGODB_URI scheme. Expected mongodb:// or mongodb+srv://");
  }
  if (isProduction && !mongoUri) {
    console.warn(
      "[relay] WARNING: MONGODB_URI is not set in production. Falling back to ephemeral local JSON storage.",
    );
  }
  const allowedOrigins = new Set(
    (process.env.ALLOWED_ORIGINS || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );
  return {
    port,
    bindHost:
      process.env.HOST ||
      (testing ? "127.0.0.1" : isProduction ? "0.0.0.0" : "127.0.0.1"),
    mongoUri: mongoUri?.trim() || undefined,
    allowedOrigins,
  };
}

const env = validateEnv();
await mkdir(".local", { recursive: true });
const folder = testing ? await mkdtemp(".local/qa-") : ".local";
const dbName = testing
  ? "relay_" + folder.split("/").pop()
  : process.env.MONGODB_DB || "relay";

const store = new RelayStore();
await store.init({
  mongoUri: env.mongoUri,
  dbName,
  folder,
});

const localEmlFolder = !store.isMongo() || testing ? folder : undefined;

const app = express();
app.disable("x-powered-by");
if (isProduction || process.env.TRUST_PROXY === "true") {
  app.set("trust proxy", 1);
}

// Security headers
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=()",
  );
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  if (isProduction) {
    res.setHeader(
      "Content-Security-Policy",
      [
        "default-src 'self'",
        "script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval'",
        "worker-src 'self' blob:",
        "connect-src 'self' https://huggingface.co https://*.huggingface.co https://cdn.jsdelivr.net https://*.hf.co",
        "img-src 'self' data: blob:",
        "style-src 'self' 'unsafe-inline'",
        "object-src 'none'",
        "base-uri 'self'",
        "frame-ancestors 'none'",
      ].join("; "),
    );
  }
  next();
});

// Simple sliding-window rate limiter
function createRateLimiter(options: {
  windowMs: number;
  max: number;
  message?: string;
}) {
  const hits = new Map<string, number[]>();
  const cleanup = setInterval(() => {
    const cutoff = Date.now() - options.windowMs;
    for (const [key, timestamps] of hits.entries()) {
      const valid = timestamps.filter((t) => t > cutoff);
      if (valid.length) hits.set(key, valid);
      else hits.delete(key);
    }
  }, Math.max(30_000, options.windowMs));
  cleanup.unref();

  return (req: Request, res: Response, next: NextFunction) => {
    if (testing) return next();
    const ip = req.ip || req.socket.remoteAddress || "unknown";
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const recent = (hits.get(ip) ?? []).filter((t) => t > cutoff);
    if (recent.length >= options.max) {
      res.setHeader(
        "Retry-After",
        String(Math.ceil((recent[0] + options.windowMs - now) / 1000)),
      );
      return res.status(429).json({
        error: options.message || "Too many requests. Please try again shortly.",
      });
    }
    recent.push(now);
    hits.set(ip, recent);
    next();
  };
}

const generalLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 300,
});
const authLimiter = createRateLimiter({
  windowMs: 15 * 60_000,
  max: 60,
  message: "Too many authentication attempts. Please wait a few minutes.",
});
const computeLimiter = createRateLimiter({
  windowMs: 5 * 60_000,
  max: 60,
  message: "Too many AI/OCR requests. Please wait a moment.",
});
const ocrLimiter = createRateLimiter({
  windowMs: 5 * 60_000,
  max: 20,
  message: "OCR rate limit reached. Please wait a few minutes.",
});

// Origin & content-type validation on /api
function isAllowedOrigin(req: Request, origin: string): boolean {
  if (env.allowedOrigins.has(origin)) return true;
  const hostHeader = req.get("host");
  if (!hostHeader) return false;
  return origin === `http://${hostHeader}` || origin === `https://${hostHeader}`;
}

app.use("/api", generalLimiter, express.json({ limit: "64kb" }), (req, res, next) => {
  const origin = req.headers.origin;
  if (origin) {
    if (!isAllowedOrigin(req, origin)) {
      return res.sendStatus(403);
    }
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    res.setHeader("Vary", "Origin");
  }
  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }
  if (
    req.method !== "GET" &&
    req.method !== "HEAD" &&
    !req.is("application/json") &&
    !(req.path === "/ocr" && req.is("image/png"))
  ) {
    return res.sendStatus(403);
  }
  res.setHeader("Cache-Control", "no-store");
  next();
});

// Health endpoints (public)
async function handleHealth(_req: Request, res: Response) {
  const health = await store.getHealth();
  res.status(health.ok ? 200 : 503).json({
    ok: health.ok,
    status: health.ok ? "healthy" : "degraded",
    storage: health.storage,
    foundersCount: health.foundersCount,
    aiModelReady: ready(),
    publicMode,
    uptimeSec: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
}
app.get("/api/health", handleHealth);
app.get("/healthz", handleHealth);

const gmailUser = process.env.RELAY_GMAIL || "";
const gmailPass = process.env.RELAY_APP_PASSWORD || "";
const selfEnabled = !!(
  !testing &&
  !publicMode &&
  process.env.ALLOW_LOCAL_SELF_EMAIL === "true" &&
  gmailPass &&
  /^[\w.+-]+@gmail\.com$/i.test(gmailUser)
);

app.get("/api/tools", (_req, res) => {
  res.json({
    model: ready(),
    self: selfEnabled ? gmailUser : "",
    publicMode,
    browserAiSupported: true,
  });
});

// Auth endpoints
app.get("/api/auth/me", async (req, res) => {
  const resolved = await resolveRequestSession(store, req);
  if (!resolved) {
    return res.json({ authenticated: false });
  }
  res.json({
    authenticated: true,
    session: toSessionInfo(resolved.session),
  });
});

app.post("/api/auth/demo", authLimiter, async (req, res) => {
  const existing = await resolveRequestSession(store, req);
  if (existing) {
    await store.deleteSession(hashToken(existing.rawToken));
  }
  const session = await createDemoSession(store, req, res);
  res.status(201).json({ session: toSessionInfo(session) });
});

app.post("/api/auth/register", authLimiter, async (req, res) => {
  const email = validateEmail(req.body?.email);
  const password = validatePassword(req.body?.password);
  const name = validateDisplayName(req.body?.name);
  if (!email || !password || !name) {
    return res.status(400).json({
      error:
        "Provide a valid name, email address, and password (8–128 characters).",
    });
  }
  const existingUser = await store.findUserByEmail(email);
  if (existingUser) {
    return res
      .status(409)
      .json({ error: "An account with this email already exists." });
  }
  const passwordHash = await hashPassword(password);
  const userId = `user_${crypto.randomUUID()}`;
  const now = new Date();
  try {
    await store.createUser({
      userId,
      email,
      name,
      passwordHash,
      createdAt: now,
      updatedAt: now,
    });
  } catch (e: any) {
    if (e?.code === 11000) {
      return res
        .status(409)
        .json({ error: "An account with this email already exists." });
    }
    throw e;
  }

  const prev = await resolveRequestSession(store, req);
  if (prev) await store.deleteSession(hashToken(prev.rawToken));

  const session = await issueSession(store, req, res, {
    ownerId: userId,
    isDemo: false,
    name,
    email,
    ttlMs: USER_TTL_MS,
  });
  res.status(201).json({ session: toSessionInfo(session) });
});

app.post("/api/auth/login", authLimiter, async (req, res) => {
  const email = validateEmail(req.body?.email);
  const password =
    typeof req.body?.password === "string" ? req.body.password : "";
  if (!email || !password || password.length > 128) {
    return res.status(400).json({ error: "Enter your email and password." });
  }
  const user = await store.findUserByEmail(email);
  if (!user || !(await verifyPassword(password, user.passwordHash))) {
    return res.status(401).json({ error: "Invalid email or password." });
  }

  const prev = await resolveRequestSession(store, req);
  if (prev) await store.deleteSession(hashToken(prev.rawToken));

  const session = await issueSession(store, req, res, {
    ownerId: user.userId,
    isDemo: false,
    name: user.name,
    email: user.email,
    ttlMs: USER_TTL_MS,
  });
  res.json({ session: toSessionInfo(session) });
});

app.post("/api/auth/logout", async (req, res) => {
  const resolved = await resolveRequestSession(store, req);
  if (resolved) {
    await store.deleteSession(hashToken(resolved.rawToken));
  }
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

// Auth middleware for protected routes
type AuthedRequest = Request & { session: SessionDoc };

async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const resolved = await resolveRequestSession(store, req);
  if (!resolved) {
    return res
      .status(401)
      .json({ error: "Authentication or demo session required." });
  }
  (req as AuthedRequest).session = resolved.session;
  next();
}

async function buildClientState(session: SessionDoc): Promise<State> {
  const ws = await store.getOrCreateWorkspace(
    session.ownerId,
    session.isDemo,
    session.isDemo ? session.expiresAt : undefined,
  );
  const inbox = await store.listInbox(session.ownerId, 100);
  return {
    profile: ws.profile,
    mail: ws.mail,
    saved: ws.saved ?? [],
    studio: ws.studio,
    inbox,
    session: toSessionInfo(session),
  };
}

let ocrBusy = false;
app.post(
  "/api/ocr",
  requireAuth,
  ocrLimiter,
  express.raw({ type: "image/png", limit: "6mb" }),
  async (req, res) => {
    if (!Buffer.isBuffer(req.body) || req.body.length < 8) {
      return res.sendStatus(400);
    }
    // Verify PNG magic signature
    const pngMagic = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    if (!pngMagic.every((b, idx) => req.body[idx] === b)) {
      return res.status(400).json({ error: "Invalid PNG image." });
    }
    if (ocrBusy) {
      return res
        .status(429)
        .json({ error: "OCR engine is busy. Retry in a few seconds." });
    }
    ocrBusy = true;
    try {
      const { createWorker } = await import("tesseract.js");
      const worker = await createWorker("eng", 1, {
        langPath:
          process.cwd() + "/node_modules/@tesseract.js-data/eng/4.0.0_best_int",
        cacheMethod: "none",
      });
      try {
        const result = await worker.recognize(req.body);
        res.json({ text: result.data.text });
      } finally {
        await worker.terminate();
      }
    } catch {
      res.status(500).json({ error: "OCR processing failed." });
    } finally {
      ocrBusy = false;
    }
  },
);

app.post("/api/coach", requireAuth, computeLimiter, async (req, res) => {
  const task = req.body?.task;
  if (typeof task !== "string" || !task.trim()) return res.sendStatus(400);
  const session = (req as AuthedRequest).session;
  const ws = await store.getOrCreateWorkspace(session.ownerId, session.isDemo);
  const answer = await generate(
    ws.profile,
    people[0],
    "Warm",
    false,
    task.slice(0, 2600),
  ).catch(() => null);
  if (answer) {
    return res.json({
      answer,
      usedAI: true,
      aiSource: "local-qwen",
    });
  }
  res.json({
    answer: coachFallback(task, ws.profile),
    usedAI: false,
    aiSource: "template",
  });
});

app.get("/api/state", requireAuth, async (req, res) => {
  const session = (req as AuthedRequest).session;
  await processDueJobs(store, {
    ownerId: session.ownerId,
    localEmlFolder,
  });
  res.json(await buildClientState(session));
});

app.get("/api/inbox", requireAuth, async (req, res) => {
  const session = (req as AuthedRequest).session;
  res.json({ inbox: await store.listInbox(session.ownerId, 100) });
});

app.post("/api/domains", requireAuth, computeLimiter, async (_req, res) => {
  res.json(await checkDomains());
});

app.post("/api/generate", requireAuth, computeLimiter, async (req, res) => {
  const session = (req as AuthedRequest).session;
  const ws = await store.getOrCreateWorkspace(session.ownerId, session.isDemo);
  const { name, tone, short, alternate, ai } = req.body ?? {};
  const f = rank(ws.profile).find((x) => x.name === name);
  if (!f || !tones.includes(tone)) return res.sendStatus(400);
  const opening = ai
    ? await generate(ws.profile, f, tone, !!short).catch(() => null)
    : null;
  res.json({
    ...rewrite(ws.profile, f, tone, !!short, !!alternate, opening || undefined),
    usedAI: !!opening,
    aiSource: opening ? "local-qwen" : "template",
  });
});

let nextSend = 0;
app.post("/api/self", requireAuth, async (req, res) => {
  const session = (req as AuthedRequest).session;
  if (!selfEnabled || session.isDemo) {
    return res.sendStatus(403);
  }
  const { subject, body } = req.body ?? {};
  if (
    typeof subject !== "string" ||
    typeof body !== "string" ||
    !subject.trim() ||
    !body.trim() ||
    subject.length > 200 ||
    body.length > 5000 ||
    /[\r\n]/.test(subject)
  ) {
    return res.sendStatus(400);
  }
  if (Date.now() < nextSend) return res.sendStatus(429);
  nextSend = Date.now() + 60000;
  try {
    await nodemailer
      .createTransport({
        host: "smtp.gmail.com",
        port: 465,
        secure: true,
        auth: { user: gmailUser, pass: gmailPass },
        connectionTimeout: 10000,
      })
      .sendMail({
        from: gmailUser,
        to: gmailUser,
        subject: "[Relay test] " + subject,
        text: body,
      });
    res.sendStatus(204);
  } catch {
    res.sendStatus(502);
  }
});

const ALLOWED_CARD_STAGES = new Set([
  "Research",
  "Applied",
  "Interview",
  "Offer",
  "Rejected",
]);

function sanitizeStudioData(input: unknown): StudioData | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Partial<StudioData>;
  const cards: StudioCard[] = [];
  if (Array.isArray(raw.cards)) {
    for (const item of raw.cards.slice(0, 200)) {
      if (!item || typeof item !== "object") continue;
      const name = String(item.name || "").trim().slice(0, 100);
      if (!name) continue;
      cards.push({
        name,
        company: String(item.company || "").trim().slice(0, 100),
        stage: ALLOWED_CARD_STAGES.has(String(item.stage || ""))
          ? String(item.stage)
          : "Research",
        date: String(item.date || "").slice(0, 20),
        notes: String(item.notes || "").slice(0, 1000),
      });
    }
  }
  const customTemplate =
    typeof raw.customTemplate === "string"
      ? raw.customTemplate.slice(0, 2000)
      : "";
  const evidence: StudioData["evidence"] = {};
  if (raw.evidence && typeof raw.evidence === "object") {
    for (const [key, val] of Object.entries(raw.evidence).slice(0, 50)) {
      if (!val || typeof val !== "object") continue;
      evidence[key.slice(0, 100)] = {
        links: String(val.links || "").slice(0, 500),
        signal: String(val.signal || "").slice(0, 500),
        date: String(val.date || "").slice(0, 20),
        examples: String(val.examples || "").slice(0, 1500),
      };
    }
  }
  return { cards, customTemplate, evidence };
}

app.post("/api/studio", requireAuth, async (req, res) => {
  const session = (req as AuthedRequest).session;
  const sanitized = sanitizeStudioData(req.body?.studio);
  if (!sanitized) return res.sendStatus(400);
  await store.withWorkspaceLock(session.ownerId, async () => {
    const ws = await store.getOrCreateWorkspace(
      session.ownerId,
      session.isDemo,
    );
    ws.studio = sanitized;
    await store.saveWorkspace(ws);
  });
  res.json(await buildClientState(session));
});

app.post("/api/:action", requireAuth, async (req, res) => {
  const session = (req as AuthedRequest).session;
  const action = String(req.params.action || "");
  const { name, subject, body, status, profile } = req.body ?? {};
  const valid = (x: unknown): x is string =>
    typeof x === "string" && !!x.trim() && x.length <= 5000;

  try {
    const result = await store.withWorkspaceLock(session.ownerId, async () => {
      const ws = await store.getOrCreateWorkspace(
        session.ownerId,
        session.isDemo,
        session.isDemo ? session.expiresAt : undefined,
      );

      if (action === "profile") {
        for (const k of Object.keys(sample) as (keyof typeof sample)[]) {
          const value = profile?.[k];
          if (
            typeof value !== "string" ||
            value.length > 350 ||
            /[\r\n]/.test(value) ||
            (!value.trim() && ["Name", "Project", "Goal"].includes(k))
          ) {
            return { code: 400 as const };
          }
          ws.profile[k] = value.trim();
        }
        await store.saveWorkspace(ws);
        return { code: 200 as const };
      }

      if (!people.some((f) => f.name === name)) {
        return { code: 400 as const };
      }

      const m = ws.mail[name];
      if (m?.scheduled && action !== "bookmark") {
        if (!["cancel", "schedule"].includes(action)) {
          return { code: 400 as const };
        }
        if (action === "cancel") {
          await store.cancelFounderJobs(session.ownerId, name, "scheduled");
          delete m.scheduled;
          m.status = "Draft";
          m.date = new Date().toISOString();
          await store.saveWorkspace(ws);
          return { code: 200 as const };
        }
      }

      if (
        action === "sequence" &&
        m &&
        ["Test sent", "Follow up"].includes(m.status)
      ) {
        if (m.sequence) {
          m.sequence.paused = !m.sequence.paused;
          if (m.sequence.paused) {
            await store.cancelFounderJobs(
              session.ownerId,
              name,
              "sequence_step",
            );
          } else {
            await scheduleSequenceJobs(store, {
              ownerId: session.ownerId,
              founderName: name,
              subject: m.subject,
              steps: m.sequence.steps,
            });
          }
        } else {
          const bodies = req.body.bodies;
          if (
            !Array.isArray(bodies) ||
            bodies.length !== 2 ||
            !bodies.every(valid)
          ) {
            return { code: 400 as const };
          }
          const steps = [3, 7].map((days, i) => {
            const d = new Date();
            d.setDate(d.getDate() + days);
            while ([0, 6].includes(d.getDay())) d.setDate(d.getDate() + 1);
            return { date: d.toISOString(), body: bodies[i] };
          });
          m.sequence = {
            paused: false,
            steps,
          };
          await scheduleSequenceJobs(store, {
            ownerId: session.ownerId,
            founderName: name,
            subject: m.subject,
            steps,
          });
        }
      } else if (action === "bookmark") {
        const saved = new Set(ws.saved ?? []);
        if (saved.has(name)) saved.delete(name);
        else saved.add(name);
        ws.saved = [...saved];
      } else if (action === "reminder" && m && m.status !== "Draft") {
        const date = req.body.date;
        if (
          typeof date !== "string" ||
          (date &&
            (!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
              !Number.isFinite(Date.parse(date)) ||
              new Date(date).toISOString().slice(0, 10) !== date))
        ) {
          return { code: 400 as const };
        }
        m.reminder = date;
        m.date = new Date().toISOString();
      } else if (
        action === "status" &&
        m &&
        m.status !== "Draft" &&
        ["Test sent", "Replied", "Follow up", "Closed"].includes(status)
      ) {
        m.status = status;
        if (["Closed", "Replied"].includes(status)) {
          delete m.sequence;
          delete m.reminder;
          await store.cancelFounderJobs(
            session.ownerId,
            name,
            "sequence_step",
          );
        }
        m.date = new Date().toISOString();
      } else if (
        ["draft", "send", "schedule"].includes(action) &&
        valid(subject) &&
        valid(body) &&
        subject.length <= 200 &&
        !/[\r\n]/.test(subject) &&
        (!m || m.status === "Draft" || m.status === "Scheduled")
      ) {
        const scheduled =
          action === "schedule" ? req.body.scheduled : undefined;
        if (
          action === "schedule" &&
          (typeof scheduled !== "string" ||
            !(Date.parse(scheduled) > Date.now()))
        ) {
          return { code: 400 as const };
        }
        const isSend = action === "send";
        if (isSend) {
          await deliverSimulatedEmail({
            store,
            ownerId: session.ownerId,
            isDemo: session.isDemo,
            founderName: name,
            subject,
            body,
            kind: "test",
            localEmlFolder,
          });
        }
        if (action === "schedule") {
          const scheduledDate = new Date(scheduled);
          await scheduleTestJob(store, {
            ownerId: session.ownerId,
            founderName: name,
            subject,
            body,
            scheduledAt: scheduledDate,
          });
          ws.mail[name] = {
            subject,
            body,
            scheduled: scheduledDate.toISOString(),
            status: "Scheduled",
            date: new Date().toISOString(),
          };
        } else {
          if (m?.scheduled) {
            await store.cancelFounderJobs(session.ownerId, name, "scheduled");
          }
          ws.mail[name] = {
            subject,
            body,
            status: isSend ? "Test sent" : "Draft",
            date: new Date().toISOString(),
          };
        }
      } else {
        return { code: 400 as const };
      }

      await store.saveWorkspace(ws);
      return { code: 200 as const };
    });

    if (result.code !== 200) return res.sendStatus(result.code);
    res.json(await buildClientState(session));
  } catch (err) {
    console.error(`[relay] Error handling /api/${action}:`, err);
    res.status(500).json({ error: "Internal server error." });
  }
});

// Background scheduler loop (catches up on restart and processes due jobs every second)
const schedulerTimer = setInterval(() => {
  void processDueJobs(store, { localEmlFolder }).catch((e) =>
    console.error("[relay] Scheduler tick error:", e),
  );
}, 1000);
schedulerTimer.unref();
void processDueJobs(store, { localEmlFolder }).catch((e) =>
  console.error("[relay] Initial overdue job catch-up error:", e),
);

if (serveStatic) {
  app.use(express.static("dist", { index: false }));
  app.get(/^(?!\/api\/).*/, (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.sendFile(resolve("dist", "index.html"));
  });
} else {
  app.use(
    (
      await (
        await import("vite")
      ).createServer({
        server: {
          middlewareMode: true,
          fs: { deny: ["**/.local/**", "**/*.docx", "**/.env*", "**/.git/**"] },
        },
      })
    ).middlewares,
  );
}

const server = app.listen(env.port, env.bindHost, () => {
  const address = server.address();
  const actualPort =
    address && typeof address !== "string" ? address.port : env.port;
  const displayUrl = `http://${env.bindHost === "0.0.0.0" ? "127.0.0.1" : env.bindHost}:${actualPort}`;
  console.log(
    `[relay] Listening on ${env.bindHost}:${actualPort} (mode=${isProduction ? "production" : "development"}, db=${store.isMongo() ? "mongodb" : "json"}, publicMode=${publicMode})`,
  );
  if (testing) process.send?.({ url: displayUrl, folder });
});

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[relay] Received ${signal}. Shutting down gracefully...`);
  clearInterval(schedulerTimer);
  server.close(async () => {
    await store.close().catch(() => {});
    if (testing) {
      await rm(folder, { recursive: true, force: true }).catch(() => {});
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
