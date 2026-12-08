import { createHmac } from "node:crypto";
import { Role } from "@prisma/client";
import type { Router } from "express";
import { z } from "zod";
import { config } from "../../config.js";
import { db } from "../../db.js";
import { check, found } from "../../errors.js";
import { route } from "../../http.js";
import { id, password, short, username } from "../../validation.js";
import { audit } from "../audit/service.js";
import { digest, hashPassword, sessionHash, sessionUser, token, verifyPassword } from "./security.js";

const tags = ["Identity"];
const lifetime = 8 * 60 * 60_000;
const cookieOptions = () => ({ httpOnly: true, secure: config().production, sameSite: "lax" as const, path: "/" });
const userInput = z.object({ name: short, username, password, role: z.enum(Role) });
const userOutput = z.object({ id, name: short, username, role: z.enum(Role), active: z.boolean(), demo: z.boolean() });
const sessionOutput = z.object({ user: userOutput, csrf: z.string(), demo: z.boolean() });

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
  route(router, "post", "/auth/login", {
    tags, summary: "Sign in", public: true, body: z.object({ username, password: z.string().min(1).max(128) }), respond: sessionOutput,
  }, async ({ req, res, body }) => {
    await rateLimit(req.ip ?? "unknown", body.username);
    const user = await db.user.findUnique({ where: { username: body.username }, select: { ...sessionUser, passwordHash: true } });
    const verified = await verifyPassword(body.password, user?.passwordHash);
    check(user?.active && verified, "INVALID_LOGIN", "اسم المستخدم أو كلمة المرور غير صحيحة.", 401);
    const { passwordHash, ...safeUser } = user;
    const raw = token();
    const csrf = token();
    const old = sessionHash(req);
    await db.$transaction(async tx => {
      if (old) await tx.session.deleteMany({ where: { hash: old } });
      // An administrative disable or rotation racing a login must revoke the new session as well.
      const rows = await tx.$queryRaw<{ active: boolean; passwordHash: string }[]>`
        SELECT active, "passwordHash" FROM "User" WHERE id = ${user.id} FOR UPDATE
      `;
      check(rows[0]?.active && rows[0].passwordHash === passwordHash, "LOGIN_CHANGED", "أعد تسجيل الدخول.", 401);
      await tx.session.create({ data: { hash: digest(raw), userId: user.id, csrf, expiresAt: new Date(Date.now() + lifetime) } });
    });
    res.cookie(config().cookie, raw, { ...cookieOptions(), maxAge: lifetime });
    return { user: safeUser, csrf, demo: config().demo };
  });
  route(router, "get", "/auth/me", { tags, summary: "Current session", respond: sessionOutput }, ({ actor, csrf }) => ({ user: actor, csrf, demo: config().demo }));
  route(router, "post", "/auth/logout", { tags, summary: "Revoke current session" }, async ({ req, res }) => {
    await db.session.deleteMany({ where: { hash: sessionHash(req) } });
    res.clearCookie(config().cookie, cookieOptions());
    return { ok: true };
  });
  route(router, "get", "/users", { tags, summary: "List user accounts", roles: ["SYSADMIN", "HR"] }, ({ actor }) =>
    db.user.findMany({ where: actor.role === "HR" ? { active: true } : {}, select: sessionUser, orderBy: { username: "asc" } }));
  route(router, "post", "/users", { tags, summary: "Provision a staff account", roles: ["SYSADMIN"], body: userInput }, async ({ actor, body }) => {
    check(!body.username.endsWith(".dev"), "RESERVED_USERNAME", "هذا الاسم مخصص لحسابات التطوير.", 422);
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
