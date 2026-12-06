import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt as scryptCb,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import type { Request, Response } from "express";
import type { SessionInfo } from "./data";
import type { RelayStore, SessionDoc } from "./db";

const scrypt = promisify(scryptCb);

export const SESSION_COOKIE = "relay_session";
export const DEMO_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const USER_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derived = (await scrypt(password, salt, 64)) as Buffer;
  return `${salt}:${derived.toString("hex")}`;
}

export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const parts = stored.split(":");
  if (parts.length !== 2) return false;
  const [salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  try {
    const expected = Buffer.from(hexHash, "hex");
    const actual = (await scrypt(password, salt, 64)) as Buffer;
    return (
      expected.length === actual.length && timingSafeEqual(expected, actual)
    );
  } catch {
    return false;
  }
}

export function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

export function parseCookies(header?: string): Record<string, string> {
  if (!header) return {};
  const result: Record<string, string> = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(value);
      } catch {
        result[key] = value;
      }
    }
  }
  return result;
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = req.headers["x-forwarded-proto"];
  if (typeof proto === "string") {
    return proto.split(",")[0].trim().toLowerCase() === "https";
  }
  return false;
}

export function setSessionCookie(
  req: Request,
  res: Response,
  rawToken: string,
  maxAgeMs: number,
): void {
  const maxAgeSec = Math.max(1, Math.floor(maxAgeMs / 1000));
  const attrs = [
    `${SESSION_COOKIE}=${encodeURIComponent(rawToken)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSec}`,
  ];
  if (isHttpsRequest(req)) attrs.push("Secure");
  res.setHeader("Set-Cookie", attrs.join("; "));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const attrs = [
    `${SESSION_COOKIE}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
  ];
  if (isHttpsRequest(req)) attrs.push("Secure");
  res.setHeader("Set-Cookie", attrs.join("; "));
}

export function validateEmail(email: unknown): string | null {
  if (typeof email !== "string") return null;
  const normalized = email.trim().toLowerCase();
  if (
    !normalized ||
    normalized.length > 200 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized)
  ) {
    return null;
  }
  return normalized;
}

export function validatePassword(password: unknown): string | null {
  if (typeof password !== "string") return null;
  if (password.length < 8 || password.length > 128) return null;
  return password;
}

export function validateDisplayName(name: unknown): string | null {
  if (typeof name !== "string") return null;
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 80 || /[\r\n<>]/.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export function toSessionInfo(doc: SessionDoc): SessionInfo {
  return {
    authenticated: true,
    isDemo: doc.isDemo,
    ownerId: doc.ownerId,
    name: doc.name,
    ...(doc.email ? { email: doc.email } : {}),
    expiresAt: doc.expiresAt.toISOString(),
  };
}

export async function issueSession(
  store: RelayStore,
  req: Request,
  res: Response,
  params: {
    ownerId: string;
    isDemo: boolean;
    name: string;
    email?: string;
    ttlMs: number;
  },
): Promise<SessionDoc> {
  const rawToken = randomBytes(32).toString("hex");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + params.ttlMs);
  const doc: SessionDoc = {
    tokenHash: hashToken(rawToken),
    ownerId: params.ownerId,
    isDemo: params.isDemo,
    name: params.name,
    ...(params.email ? { email: params.email } : {}),
    expiresAt,
    createdAt: now,
  };
  await store.createSession(doc);
  await store.getOrCreateWorkspace(
    params.ownerId,
    params.isDemo,
    params.isDemo ? expiresAt : undefined,
  );
  setSessionCookie(req, res, rawToken, params.ttlMs);
  return doc;
}

export async function createDemoSession(
  store: RelayStore,
  req: Request,
  res: Response,
): Promise<SessionDoc> {
  const ownerId = `demo_${randomUUID()}`;
  return issueSession(store, req, res, {
    ownerId,
    isDemo: true,
    name: "Demo Evaluator",
    ttlMs: DEMO_TTL_MS,
  });
}

export async function resolveRequestSession(
  store: RelayStore,
  req: Request,
): Promise<{ session: SessionDoc; rawToken: string } | null> {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE];
  if (!rawToken || rawToken.length < 32 || rawToken.length > 256) return null;
  const session = await store.findSession(hashToken(rawToken));
  if (!session) return null;
  return { session, rawToken };
}
