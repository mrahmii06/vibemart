import type { Request, Response, NextFunction } from "express";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { z } from "zod";

export type UserRole = "admin" | "seller" | "customer";

export interface AuthSessionPayload {
  userId: number;
  role: UserRole;
  name: string;
  exp: number;
}

export const SESSION_COOKIE_NAME = "vm_session";

const AUTH_SECRET = String(
  process.env.AUTH_SECRET ||
    crypto
      .createHash("sha256")
      .update(String(process.env.ADMIN_PASSWORD || "Ahmad@123") + ":vm-auth")
      .digest("hex")
);

export const registerSchema = z.object({
  full_name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(120),
  password: z.string().min(6).max(128),
  phone: z.string().trim().min(7).max(20).optional(),
  role: z.enum(["customer", "seller"]).default("customer"),
});

export const loginSchema = z.object({
  email: z.string().trim().email().max(120),
  password: z.string().min(1).max(128),
});

export const otpRequestSchema = z.object({
  phone: z.string().trim().min(7).max(20),
  purpose: z.enum(["login", "verify"]).default("login"),
});

export const otpVerifySchema = z.object({
  phone: z.string().trim().min(7).max(20),
  code: z.string().trim().regex(/^\d{6}$/, "OTP must be 6 digits"),
  full_name: z.string().trim().max(80).optional(),
});

export const sellerProductSchema = z.object({
  name: z.string().trim().min(2).max(140),
  category: z.string().trim().min(2).max(60),
  price: z.coerce.number().int().min(1).max(10000000),
  old_price: z.coerce.number().int().min(0).max(10000000).optional(),
  stock: z.coerce.number().int().min(0).max(100000).default(10),
  description: z.string().trim().max(1000).default(""),
  img: z.string().trim().url().max(600),
});

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 10);
}

export async function verifyPassword(plain: string, hash: string | null | undefined): Promise<boolean> {
  if (!hash) return false;
  return bcrypt.compare(plain, hash);
}

export function signSessionToken(payload: Omit<AuthSessionPayload, "exp">, ttlSeconds = 60 * 60 * 24 * 7): string {
  const fullPayload: AuthSessionPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString("base64url");
  const sig = crypto.createHmac("sha256", AUTH_SECRET).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): AuthSessionPayload | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const encoded = parts[0];
  const sig = parts[1];
  if (!encoded || !sig) return null;

  const expectedSig = crypto.createHmac("sha256", AUTH_SECRET).update(encoded).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as AuthSessionPayload;
    if (!parsed || typeof parsed.userId !== "number" || typeof parsed.exp !== "number") return null;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookieMap(req: Request): Record<string, string> {
  const raw = String(req.headers.cookie || "");
  const out: Record<string, string> = {};
  for (const segment of raw.split(";")) {
    const idx = segment.indexOf("=");
    if (idx > 0) {
      const k = segment.slice(0, idx).trim();
      const v = segment.slice(idx + 1).trim();
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  }
  return out;
}

export function extractSession(req: Request): AuthSessionPayload | null {
  const authHeader = String(req.headers.authorization || "");
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const xToken = String(req.headers["x-session-token"] || "").trim();
  const cookies = parseCookieMap(req);
  const cookieToken = cookies[SESSION_COOKIE_NAME] || "";

  for (const candidate of [bearer, xToken, cookieToken]) {
    const session = verifySessionToken(candidate);
    if (session) return session;
  }
  return null;
}

export function attachSession(req: Request, _res: Response, next: NextFunction): void {
  req.authUser = extractSession(req);
  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const session = req.authUser || extractSession(req);
  if (!session) {
    res.status(401).json({ ok: false, error: "Login required" });
    return;
  }
  req.authUser = session;
  next();
}

export function requireRole(roles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const session = req.authUser || extractSession(req);
    if (!session) {
      res.status(401).json({ ok: false, error: "Login required" });
      return;
    }
    if (!roles.includes(session.role)) {
      res.status(403).json({ ok: false, error: "Access denied for your role" });
      return;
    }
    req.authUser = session;
    next();
  };
}

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 1000 * 60 * 60 * 24 * 7,
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, { path: "/" });
}