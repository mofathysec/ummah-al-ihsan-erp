import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type { Request } from "express";
import { Prisma, Role } from "@prisma/client";
import { db } from "../../db.js";
import { config } from "../../config.js";
import { quickDemoConfigured, verifiedDemoEnvironment } from "../../demo-environment.js";
import { check } from "../../errors.js";

export const sessionUser = { id: true, username: true, name: true, role: true, active: true, demo: true } satisfies Prisma.UserSelect;
export type Actor = Prisma.UserGetPayload<{ select: typeof sessionUser }>;
export const financeRoles: Role[] = ["ACCOUNTANT", "FINANCE_LEAD"];
export const financeReaders: Role[] = [...financeRoles, "AUDITOR"];

export function permits(actor: Actor, roles: Role[]) {
  check(roles.includes(actor.role), "FORBIDDEN", "لا توجد صلاحية لهذا الإجراء.", 403);
}

export const token = () => randomBytes(32).toString("base64url");
export const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const cost = { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024 };
const derive = (password: string, salt: string) => new Promise<Buffer>((resolve, reject) => {
  scrypt(password, salt, 64, cost, (error, key) => error ? reject(error) : resolve(key));
});
export async function hashPassword(password: string) {
  const salt = token();
  return `scrypt-v1:${salt}:${(await derive(password, salt)).toString("hex")}`;
}
export async function verifyPassword(password: string, hash?: string) {
  const [algorithm, salt, key] = hash?.split(":") ?? [];
  const actual = await derive(password, salt ?? "missing-account-dummy-salt");
  return algorithm === "scrypt-v1" && !!key && /^[0-9a-f]{128}$/.test(key) && timingSafeEqual(actual, Buffer.from(key, "hex"));
}

export function sessionHash(req: Request) {
  const name = config().cookie;
  const selected = req.headers.cookie?.split(";").map(part => part.trim()).find(part => part.startsWith(name + "="));
  const value = selected?.slice(name.length + 1);
  return value && /^[a-zA-Z0-9_-]{43}$/.test(value) ? digest(value) : undefined;
}
export function nativeSessionHash(req: Request) {
  const raw = /^Bearer ([a-zA-Z0-9_-]{43})$/.exec(req.get("authorization") ?? "")?.[1];
  return raw && !req.get("origin") && !req.get("cookie") ? digest("native:" + raw) : undefined;
}

export async function authenticate(req: Request, transport: "read" | "web" | "native" = "web") {
  const hash = transport === "native" ? nativeSessionHash(req) : sessionHash(req) ?? (transport === "read" ? nativeSessionHash(req) : undefined);
  check(hash, "LOGIN_REQUIRED", "سجّل الدخول للمتابعة.", 401);
  const session = await db.session.findUnique({ where: { hash }, include: { user: { select: sessionUser } } });
  check(session && session.expiresAt > new Date() && session.user.active &&
    (!session.quickDemo || (session.user.demo && quickDemoConfigured())) &&
    (!(session.user.demo || session.quickDemo) || await verifiedDemoEnvironment()),
  "LOGIN_REQUIRED", "انتهت الجلسة. سجّل الدخول للمتابعة.", 401);
  return session;
}
export async function sameOrigin(req: Request) {
  const origin = req.get("origin");
  const settings = config();
  const allowed =
    origin &&
    (origin === settings.origin ||
      ((origin === settings.tunnelOrigin || origin === settings.localhostOrigin) &&
        await verifiedDemoEnvironment()));
  check(allowed, "BAD_ORIGIN", "تعذّر التحقق من مصدر الطلب.", 403);
}