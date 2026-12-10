import { createHmac } from "node:crypto";
import { Role } from "@prisma/client";
import type { Request, Response, Router } from "express";
import { z } from "zod";
import { config } from "../../config.js";
import { db } from "../../db.js";
import { demoUsers } from "../../demo-fixture.js";
import { quickDemoConfigured, verifiedDemoEnvironment } from "../../demo-environment.js";
import { check, found } from "../../errors.js";
import { route } from "../../http.js";
import { id, password, short, username } from "../../validation.js";
import { audit } from "../audit/service.js";
import { digest, hashPassword, nativeSessionHash, sessionHash, sessionUser, token, verifyPassword } from "./security.js";

const tags = ["Identity"];
const lifetime = 8 * 60 * 60_000;
function cookieOptions(req: Request) {
  const settings = config();
  return { httpOnly: true, secure: settings.production || (!!settings.tunnelOrigin && req.get("origin") === settings.tunnelOrigin),
    sameSite: "lax" as const, path: "/" };
}
const userInput = z.object({ name: short, username, password, role: z.enum(Role) });
const userOutput = z.object({ id, name: short, username, role: z.enum(Role), active: z.boolean(), demo: z.boolean() });
const sessionOutput = z.object({ user: userOutput, csrf: z.string(), demo: z.boolean(), quickLogin: z.boolean() });
const demoOutput = z.object({ accounts: z.array(z.object({
  id, name: short, role: z.enum(Role), label: short, department: short, description: short,
})) });
const loginSelect = { ...sessionUser, passwordHash: true } as const;
const fixtureFor = (user: { username: string; role: Role }) =>
  demoUsers.find(fixture => fixture.username === user.username && fixture.role === user.role);

function sessionDetails(demo: boolean) {
  return { demo, quickLogin: demo && quickDemoConfigured() };
}

async function signIn(req: Request, res: Response, userId: string, demo: boolean,
  credential: { passwordHash: string } | { quick: true }, native = false) {
  const raw = token();
  const csrf = token();
  const old = native ? nativeSessionHash(req) : sessionHash(req);
  const quickDemo = "quick" in credential;
  const user = await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
    const current = await tx.user.findUnique({ where: { id: userId }, select: loginSelect });
    check(current?.active && (!current.demo || demo) &&
      (quickDemo ? current.demo && fixtureFor(current) : current.passwordHash === credential.passwordHash),
    "LOGIN_CHANGED", "أعد تسجيل الدخول.", 401);
    if (old) {
      const previous = await tx.session.findUnique({ where: { hash: old }, include: { user: { select: { active: true, demo: true } } } });
      if (previous?.user.active && previous.expiresAt > new Date() &&
          (!previous.user.demo || demo) && (!previous.quickDemo || (demo && quickDemoConfigured()))) {
        check(req.get("x-csrf-token") === previous.csrf, "CSRF", "تعذّر التحقق من رمز الجلسة.", 403);
      }
      await tx.session.deleteMany({ where: { hash: old } });
    }
    await tx.session.create({ data: { hash: digest(native ? "native:" + raw : raw), userId, quickDemo, csrf, expiresAt: new Date(Date.now() + lifetime) } });
    await audit(tx, userId, "USER", userId, "SIGNED_IN", undefined, { method: quickDemo ? "DEMO_QUICK" : "PASSWORD" });
    const { id, username, name, role, active, demo: demoAccount } = current;
    return { id, username, name, role, active, demo: demoAccount };
  });
  if (native) return { user, csrf, ...sessionDetails(demo), token: raw };
  res.cookie(config().cookie, raw, { ...cookieOptions(req), maxAge: lifetime });
  return { user, csrf, ...sessionDetails(demo) };
}

async function rateLimit(ip: string, name: string) {
  const cutoff = new Date();
  const until = new Date(cutoff.getTime() + 15 * 60_000);
  const buckets = [{ identifier: "ip:" + ip, limit: 40 }, { identifier: "user:" + name, limit: 10 }];
  const allowed = await db.$transaction(async tx => {
    for (const bucket of buckets) {
      const key = createHmac("sha256", config().secret).update(bucket.identifier).digest("hex");
      const rows = await tx.$queryRaw<{ count: number }[]>`
        INSERT INTO "LoginLimit" (key, count, until) VALUES (${key}, 1, ${until})
        ON CONFLICT (key) DO UPDATE SET
          count = CASE WHEN "LoginLimit".until <= ${cutoff} THEN 1 ELSE LEAST("LoginLimit".count, 1000) + 1 END,
          until = CASE WHEN "LoginLimit".until <= ${cutoff} THEN ${until} ELSE "LoginLimit".until END
        RETURNING count
      `;
      if ((rows[0]?.count ?? Infinity) > bucket.limit) return false;
    }
    return true;
  });
  check(allowed, "LOGIN_LIMIT", "محاولات دخول كثيرة. حاول بعد ١٥ دقيقة.", 429);
}

export function identityRoutes(router: Router) {
  for (const native of [false, true]) {
    const prefix = native ? "/mobile/auth" : "/auth";
    const response = native ? sessionOutput.extend({ token: z.string() }) : sessionOutput;
    route(router, "post", prefix + "/login", { native,
      tags, summary: "Sign in", public: true, body: z.object({ username, password: z.string().min(1).max(128) }), respond: response,
    }, async ({ req, res, body }) => {
      const demo = await verifiedDemoEnvironment();
      const alias = demo ? demoUsers.find(user => user.alias === body.username) : undefined;
      const direct = await db.user.findUnique({ where: { username: body.username }, select: loginSelect });
      const candidate = !direct && alias ? await db.user.findUnique({
        where: { username: alias.username, demo: true, role: alias.role }, select: loginSelect,
      }) : null;
      const user = direct ?? candidate;
      await rateLimit(req.ip ?? "unknown", user?.username ?? alias?.username ?? body.username);
      const verified = await verifyPassword(body.password, user?.passwordHash);
      check(user?.active && verified && (!user.demo || demo), "INVALID_LOGIN", "اسم المستخدم أو كلمة المرور غير صحيحة.", 401);
      return signIn(req, res, user.id, demo, { passwordHash: user.passwordHash }, native);
    });
    route(router, "get", prefix + "/demo/accounts", {
      tags, summary: "Available demo accounts", public: true, respond: demoOutput,
    }, async () => {
      if (!quickDemoConfigured() || !await verifiedDemoEnvironment()) return { accounts: [] };
      const users = await db.user.findMany({
        where: { active: true, demo: true, username: { in: demoUsers.map(user => user.username) } },
        select: { id: true, name: true, username: true, role: true },
      });
      return { accounts: demoUsers.flatMap(({ username, role, label, department, description }) => {
        const user = users.find(user => user.username === username && user.role === role);
        return user ? [{ id: user.id, role: user.role, name: user.name, label, department, description }] : [];
      }) };
    });
    route(router, "post", prefix + "/demo/login", { native,
      tags, summary: "Sign in as a demo account", public: true, body: z.object({ id }), respond: response,
    }, async ({ req, res, body }) => {
      check(quickDemoConfigured() && await verifiedDemoEnvironment(), "DEMO_DISABLED", "الدخول السريع غير متاح.", 403);
      const user = await db.user.findUnique({ where: { id: body.id }, select: sessionUser });
      await rateLimit(req.ip ?? "unknown", user?.username ?? "demo:" + body.id);
      check(user?.active && user.demo && fixtureFor(user), "INVALID_LOGIN", "حساب العرض غير متاح.", 401);
      return signIn(req, res, user.id, true, { quick: true }, native);
    });
    route(router, "get", prefix + "/me", { native, tags, summary: "Current session", respond: sessionOutput }, async ({ actor, csrf }) =>
      ({ user: actor, csrf, ...sessionDetails(await verifiedDemoEnvironment()) }));
    route(router, "post", prefix + "/logout", { native, tags, summary: "Revoke current session" }, async ({ req, res, actor }) => {
      await db.$transaction(async tx => {
        const removed = await tx.session.deleteMany({ where: { hash: (native ? nativeSessionHash(req) : sessionHash(req))! } });
        if (removed.count) await audit(tx, actor.id, "USER", actor.id, "SIGNED_OUT");
      });
      if (!native) res.clearCookie(config().cookie, cookieOptions(req));
      return { ok: true };
    });
  }
  route(router, "get", "/users", { tags, summary: "List user accounts", roles: ["SYSADMIN", "HR"] }, ({ actor }) =>
    db.user.findMany({ where: actor.role === "HR" ? { active: true } : {}, select: sessionUser, orderBy: { username: "asc" } }));
  route(router, "post", "/users", { tags, summary: "Provision a staff account", roles: ["SYSADMIN"], body: userInput }, async ({ actor, body }) => {
    check(!body.username.endsWith(".dev"), "RESERVED_USERNAME", "هذا الاسم مخصص لحسابات التطوير.", 422);
    if (demoUsers.some(user => user.alias === body.username)) {
      check(!await verifiedDemoEnvironment(), "RESERVED_USERNAME", "هذا الاسم مخصص لحسابات العرض.", 422);
    }
    const passwordHash = await hashPassword(body.password);
    return db.$transaction(async tx => {
      const user = await tx.user.create({ data: { username: body.username, name: body.name, role: body.role, passwordHash }, select: sessionUser });
      await audit(tx, actor.id, "USER", user.id, "CREATED");
      return user;
    });
  });
  route(router, "patch", "/users/:id", {
    tags, summary: "Disable, reactivate, or reset a staff account", roles: ["SYSADMIN"],
    body: z.object({ active: z.boolean().optional(), password: password.optional() }).refine(body => body.active !== undefined || body.password !== undefined),
  }, async ({ id: userId, actor, body }) => {
    check(userId !== actor.id || body.active !== false, "SELF_DISABLE", "لا يمكنك تعطيل حسابك الحالي.");
    const passwordHash = body.password && await hashPassword(body.password);
    return db.$transaction(async tx => {
      const user = found(await tx.user.findUnique({ where: { id: userId }, select: sessionUser }));
      check(!user.demo || !passwordHash, "DEMO_PASSWORD", "غيّر كلمات مرور التطوير بالأمر المحلي المخصص.");
      const updated = await tx.user.update({ where: { id: userId }, data: { active: body.active, passwordHash }, select: sessionUser });
      await tx.session.deleteMany({ where: { userId } });
      await audit(tx, actor.id, "USER", userId, "UPDATED");
      return updated;
    });
  });
}
