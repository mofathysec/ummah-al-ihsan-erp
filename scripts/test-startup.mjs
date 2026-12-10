import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { appendFile, lstat, readFile, unlink } from "node:fs/promises";
import { resolve } from "node:path";
import { createServer } from "node:net";
import { isolated } from "./isolation.mjs";

const test = await isolated();
const env = test.env;
const tunnelOrigin = "https://arthritis-str-vienna-med.trycloudflare.com";
env.DEMO_TUNNEL_ORIGIN = tunnelOrigin;
const reminder = resolve(test.local, "dev-accounts.txt");

function sql(statement) {
  const command = test.output("docker", test.composeArgs([
    "exec", "-T", "postgres", "psql", "-XAt", "-v", "ON_ERROR_STOP=1",
    "-U", "ihsan_local", "-d", "ihsan_development", "-c", statement,
  ]), { env });
  assert.equal(command.status, 0, "isolated SQL probe failed");
  return command.stdout.trim();
}
const credentials = () => sql('SELECT username || \':\' || md5("passwordHash") FROM "User" ORDER BY username').split("\n");
const listedPasswords = async () => (await readFile(reminder, "utf8"))
  .split("\n").slice(1).filter(Boolean).map(line => line.split("\t")[2]);
const demoCaseSnapshot = () => sql('SELECT code || \':\' || id FROM "CaseFile" ORDER BY code');
const records = () => sql('SELECT id || \':\' || name FROM "Donor" ORDER BY id');
const up = () => test.spawnService("npm", ["run", "dev:up"]);
const ready = child => test.ready(env.APP_ORIGIN + "/api/v1/health", [child]);
const demoCounts = () => sql(`SELECT concat_ws(':',
  (SELECT count(*) FROM "Donor"), (SELECT count(*) FROM "Project"),
  (SELECT count(*) FROM "Employee"), (SELECT count(*) FROM "Receipt"), (SELECT count(*) FROM "Expense"),
  (SELECT count(*) FROM "Journal"), (SELECT count(*) FROM "Attachment"))`);

const api = (path, credentials = {}) => fetch(env.APP_ORIGIN + "/api/v1" + path, credentials);

async function session(username) {
  const [, , password] = (await readFile(reminder, "utf8")).split("\n")
    .map(line => line.split("\t")).find(parts => parts[1] === username);
  const response = await api("/auth/login", {
    method: "POST", headers: { Origin: env.APP_ORIGIN, "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  assert.equal(response.status, 200, "demo account login");
  return { headers: { Cookie: response.headers.get("set-cookie").split(";")[0] } };
}

function post(path, body, headers = {}, base = env.APP_ORIGIN) {
  return fetch(base + "/api/v1" + path, {
    method: "POST",
    headers: { Origin: env.APP_ORIGIN, "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

async function verifyAllDemoLogins() {
  const rows = (await readFile(reminder, "utf8")).split("\n").slice(1).filter(Boolean).map(line => line.split("\t"));
  const accounts = (await get("/auth/demo/accounts")).accounts;
  assert.equal(accounts.length, 11);
  for (const [, username] of rows) await session(username);
  const finance = accounts.find(account => account.role === "ACCOUNTANT");
  const employee = accounts.find(account => account.role === "EMPLOYEE");
  assert.deepEqual(Object.keys(finance).sort(), ["department", "description", "id", "label", "name", "role"]);
  const manual = await post("/auth/login", { username: "finance", password: "Demo2026!" });
  assert.equal(manual.status, 200);
  assert.equal((await manual.json()).user.id, finance.id);
  assert.equal((await post("/auth/login", { username: "finance", password: "wrong" })).status, 401);
  assert.equal((await post("/auth/demo/login", { id: finance.id }, { Origin: "https://unapproved.trycloudflare.com" })).status, 403);
  const first = await post("/auth/demo/login", { id: finance.id });
  assert.equal(first.status, 200);
  const old = first.headers.get("set-cookie").split(";")[0];
  const { csrf } = await first.json();
  assert.equal((await post("/auth/demo/login", { id: employee.id }, { Cookie: old })).status, 403);
  const next = await post("/auth/demo/login", { id: employee.id }, { Cookie: old, "X-CSRF-Token": csrf });
  assert.equal(next.status, 200);
  assert.equal((await next.json()).user.id, employee.id);
  const current = next.headers.get("set-cookie").split(";")[0];
  assert.notEqual(current, old);
  await get("/auth/me", { headers: { Cookie: old } }, 401);
  assert.equal((await get("/auth/me", { headers: { Cookie: current } })).user.id, employee.id);
  return employee;
}

async function get(path, auth, status = 200) {
  const result = await api(path, auth);
  assert.equal(result.status, status, path);
  return result.json();
}

async function verifyDemo() {
  const auditor = await session("auditor.dev");
  const manager = await session("projectlead.dev");
  const accountant = await session("accountant.dev");
  const employee = await session("employee.dev");
  const kitchen = await get("/project-directory?search=" + encodeURIComponent("مطبخ الإطعام"), manager);
  assert.equal(kitchen.count, 1);
  const { id, totals } = kitchen.items[0];
  assert.deepEqual(totals, { received: "80000.00", reserved: "12000.00", paid: "30000.00", remaining: "50000.00", available: "38000.00" });
  const overview = await get("/project-directory/" + id, manager);
  const report = await get("/project-directory/" + id + "/movements?kind=AVAILABLE", accountant);
  assert.deepEqual(overview.totals, totals);
  assert.deepEqual(report.totals, totals);
  assert.equal(report.items.reduce((sum, row) => sum + BigInt(row.amount.replace(".", "")), 0n), 3_800_000n);
  const documents = await get("/project-directory/" + id + "/records?documents=1", manager);
  const invoice = documents.items.find(row => row.filename === "فاتورة توريد الأرز.pdf");
  assert(invoice);
  assert((await api("/attachments/" + invoice.id, manager)).ok);
  assert.equal((await api("/attachments/" + invoice.id, employee)).status, 404);

  const wells = await get("/project-directory?search=" + encodeURIComponent("قرية ناليرا"), manager);
  const well = await get("/project-directory/" + wells.items[0].id, manager);
  assert.equal(well.project.code, "WELL-NALIRA-DEMO");
  const execution = await get("/project-progress/" + well.project.id, manager);
  assert.equal(execution.stages.length, 7);
  assert.equal(execution.stages[1].name, "معاينة واختيار الموقع");
  assert.equal(well.project.target, "180000.00");
  assert.equal(well.totals.received, "58000.00");
  assert.equal(well.totals.paid, "9000.00");
  assert.deepEqual(well.pledges, { promised: "60000.00", collected: "20000.00", outstanding: "40000.00" });
  assert(well.pending[0].approvers.some(approver => approver.id === well.project.leadId));

  const splitList = await get("/receipts?search=DEMO-EDUCATION-10000", auditor);
  assert.equal(splitList.count, 1);
  const split = await get("/receipts/" + splitList.items[0].id, auditor);
  assert.deepEqual(split.allocations.map(row => row.amount).sort(), ["3000.00", "7000.00"]);
  const expense = await get("/expenses/" + split.uses[0].expense.id, auditor);
  assert.deepEqual(expense.payments.map(row => row.amount), ["2000.00", "3500.00"]);
  assert.equal(expense.reserves[0].receipt.id, split.id);
  const pooledList = await get("/expenses?search=" + encodeURIComponent("نقل مساعدات عاجلة"), auditor);
  const pooled = await get("/expenses/" + pooledList.items[0].id, auditor);
  assert.equal(pooled.reserves[0].fund.name, "الصندوق العام");
  assert.equal(pooled.reserves[0].specificallyAssigned, false);
  assert.equal(pooled.reserves[0].receipt, undefined);
  const unrelated = await get("/project-directory?search=" + encodeURIComponent("عيادة وقوافل"), auditor);
  assert.equal(unrelated.count, 1);
  await get("/project-directory/" + unrelated.items[0].id, manager, 404);
  await get("/project-directory/" + unrelated.items[0].id + "/movements", manager, 404);
  assert.equal((await get("/project-directory?search=" + encodeURIComponent("عيادة وقوافل"), manager)).count, 0);
  await get("/project-directory", employee, 403);
  const staff = await get("/employees", employee);
  assert.equal(staff.count, 1);
  assert((await get("/leave?mine=1", employee)).count >= 4);
  const anonymous = await get("/receipts?anonymous=1", accountant);
  assert(anonymous.count > 0);
  assert(anonymous.items.every(row => !row.donorId && !row.donor));
  return totals;
}

try {
  const unrelated = createServer(socket => socket.end("unrelated service"));
  await new Promise(resolveListen => unrelated.listen(Number(env.WEB_PORT), "127.0.0.1", resolveListen));
  try {
    const conflict = test.output("node", ["scripts/dev.mjs", "up"], { env });
    assert.equal(conflict.status, 1);
    assert.match(conflict.stderr, new RegExp("Port " + env.WEB_PORT + " is in use"));
    assert.equal(unrelated.listening, true);
  } finally {
    await new Promise(resolveClose => unrelated.close(resolveClose));
  }
  let child = up();
  await ready(child);
  await test.ready(env.APP_ORIGIN, [child]);
  const demoAccount = (await (await api("/auth/demo/accounts")).json()).accounts
    .find(account => account.role === "ACCOUNTANT");
  assert(demoAccount);
  const tunnelLogin = await post("/auth/demo/login", { id: demoAccount.id }, {
    Origin: tunnelOrigin,
  }, env.API_INTERNAL_ORIGIN);
  assert.equal(tunnelLogin.status, 200);
  assert.match(tunnelLogin.headers.get("set-cookie"), /;\s*Secure/i);
  assert.match(tunnelLogin.headers.get("set-cookie"), /;\s*HttpOnly/i);
  assert.match(tunnelLogin.headers.get("set-cookie"), /;\s*SameSite=Lax/i);
  const proxiedTunnelLogin = await post("/auth/demo/login", { id: demoAccount.id }, {
    Origin: tunnelOrigin,
  });
  assert.equal(proxiedTunnelLogin.status, 200);
  assert.equal((await post("/auth/demo/login", { id: demoAccount.id }, {
    Origin: "https://unapproved.trycloudflare.com",
  }, env.API_INTERNAL_ORIGIN)).status, 403);
  sql('UPDATE "User" SET demo = false WHERE username = \'accountant.dev\'');
  const nonDemoAccount = test.output(resolve(test.root, "node_modules/.bin/tsx"), ["src/demo.ts", "check"], {
    cwd: resolve(test.root, "apps/api"), env,
  });
  assert.equal(nonDemoAccount.status, 1);
  assert.match(nonDemoAccount.stderr, /not demo accounts/);
  sql('UPDATE "User" SET demo = true WHERE username = \'accountant.dev\'');
  let reminderStat = await lstat(reminder);
  assert.equal(reminderStat.mode & 0o777, 0o600);
  assert.equal((await lstat(test.local)).mode & 0o777, 0o700);
  assert.equal(reminderStat.uid, process.getuid());
  assert.equal(sql('SELECT count(DISTINCT role) || \':\' || count(DISTINCT "passwordHash") FROM "User" WHERE demo'), "11:11");
  assert.equal(sql("SELECT name FROM \"User\" WHERE username = 'sysadmin.dev'"), "عمارة محمد");
  const employee = await verifyAllDemoLogins();
  const originalUserIds = sql('SELECT id FROM "User" ORDER BY username');
  const admin = await session("sysadmin.dev");
  const { csrf: adminCsrf } = await get("/auth/me", admin);
  const reserved = await post("/users", { username: "finance", name: "حساب آخر", password: randomBytes(20).toString("hex"), role: "EMPLOYEE" },
    { ...admin.headers, "X-CSRF-Token": adminCsrf });
  assert.equal(reserved.status, 422);
  assert.equal((await reserved.json()).error.code, "RESERVED_USERNAME");

  sql(`UPDATE "User" SET active = false WHERE id = '${employee.id}'`);
  assert.equal((await get("/auth/demo/accounts")).accounts.length, 10);
  assert.equal((await post("/auth/demo/login", { id: employee.id })).status, 401);
  sql(`UPDATE "User" SET active = true, demo = false WHERE id = '${employee.id}'`);
  assert.equal((await get("/auth/demo/accounts")).accounts.length, 10);
  assert.equal((await post("/auth/demo/login", { id: employee.id })).status, 401);
  sql(`UPDATE "User" SET demo = true WHERE id = '${employee.id}'`);

  const seededCase = demoCaseSnapshot();
  assert.match(seededCase, /^CASE-2026-000001:/);
  const caseWorker = await session("cases.dev");
  const task = (await get("/case-work-queue", caseWorker)).items.find(row => row.code === "CASE-2026-000001");
  assert.equal(task.action, "UPCOMING");
  assert.equal((await get("/cases/" + task.caseId, caseWorker)).assignee.name, "ريم حمدي");
  await get("/case-work-queue", await session("accountant.dev"), 403);
  const startPeriod = new Date(Date.now() - 20 * 86_400_000).toISOString().slice(0, 10);
  const indicators = await get("/case-reports?search=CASE-2026-000001&from=" + startPeriod, caseWorker);
  assert.equal(indicators.indicators.empowermentServed, 0);
  assert.equal(indicators.indicators.deliveries, 3);
  const firstAmounts = await verifyDemo();
  const counts = demoCounts();
  assert.deepEqual(counts.split(":").slice(0, 5), ["149", "20", "45", "350", "100"]);
  const initial = credentials();
  assert.equal(initial.length, 11);
  assert.deepEqual(await listedPasswords(), Array(11).fill("Demo2026!"));
  const original = records();
  assert(original.includes("أحمد منصور"));
  sql('INSERT INTO "Donor" (id, name) VALUES (gen_random_uuid()::text, \'دليل بقاء البيانات\')');
  const retained = records();
  const retainedCounts = demoCounts();
  await test.stop(child, "SIGINT");
  child = up();
  await ready(child);
  assert.deepEqual(credentials(), initial);
  assert.equal(records(), retained);
  assert.equal((await lstat(reminder)).mtimeMs, reminderStat.mtimeMs);
  await test.command("npm", ["run", "demo:seed"], { env });
  assert.equal(demoCounts(), retainedCounts);
  assert.equal(demoCaseSnapshot(), seededCase);
  assert.deepEqual(await verifyDemo(), firstAmounts);
  await test.stop(child, "SIGINT");

  await unlink(reminder);
  child = up();
  await ready(child);
  await assert.rejects(lstat(reminder), { code: "ENOENT" });
  assert.deepEqual(credentials(), initial);
  assert.equal(records(), retained);

  const production = test.output(resolve(test.root, "node_modules/.bin/tsx"), ["src/demo.ts", "init"], {
    cwd: resolve(test.root, "apps/api"), env: { ...env, NODE_ENV: "production" },
  });
  assert.equal(production.status, 1);
  assert.match(production.stderr, /requires the verified local development database/);
  const wrongTarget = test.output(resolve(test.root, "node_modules/.bin/tsx"), ["src/demo.ts", "prepare"], {
    cwd: resolve(test.root, "apps/api"), env: { ...env, IHSAN_LOCAL_MARKER: "0".repeat(64) },
  });
  assert.equal(wrongTarget.status, 1);
  assert.match(wrongTarget.stderr, /database marker matches/);
  assert.deepEqual(credentials(), initial);

  await test.command("npm", ["run", "demo:accounts:prepare"], { env });
  const rotated = credentials();
  assert.equal(rotated.length, 11);
  assert(rotated.every((entry, index) => entry !== initial[index]));
  assert.deepEqual(await listedPasswords(), Array(11).fill("Demo2026!"));
  assert.equal(sql('SELECT id FROM "User" ORDER BY username'), originalUserIds);
  assert.equal(demoCounts(), retainedCounts);
  assert.equal(demoCaseSnapshot(), seededCase);
  assert.equal(records(), retained);
  reminderStat = await lstat(reminder);
  assert.equal(reminderStat.mode & 0o777, 0o600);
  assert.equal(test.output("git", ["check-ignore", "-q", reminder]).status, 0);

  const quick = await post("/auth/demo/login", { id: employee.id });
  assert.equal(quick.status, 200);
  const quickCookie = quick.headers.get("set-cookie").split(";")[0];
  const manual = await session("employee.dev");
  await test.stop(child, "SIGINT");
  await appendFile(test.settingsFile, "DEMO_QUICK_LOGIN=false\n");
  child = up();
  await ready(child);
  assert.deepEqual(await get("/auth/demo/accounts"), { accounts: [] });
  assert.equal((await post("/auth/demo/login", { id: employee.id })).status, 403);
  await get("/auth/me", { headers: { Cookie: quickCookie } }, 401);
  await get("/auth/me", manual);
  await session("employee.dev");

  await test.command("npm", ["run", "dev:down"], { env });
  await test.stop(child);
  assert.equal(test.output("docker", test.composeArgs(["ps", "-q", "--status", "running"]), { env }).stdout.trim(), "");
  assert.match(test.output("docker", ["volume", "ls", "--format", "{{.Name}}"]).stdout, new RegExp(test.project + "_postgres-data"));
  await test.command("docker", test.composeArgs(["up", "-d", "--wait", "postgres"]), { env });
  // Retain the demo database and credentials to verify the production server itself blocks them.
  const productionEnv = { ...env, NODE_ENV: "production", APP_ORIGIN: "https://erp.example.org", APP_SECRET: randomBytes(32).toString("hex") };
  const service = test.spawnService(resolve(test.root, "node_modules/.bin/tsx"), ["src/server.ts"], {
    cwd: resolve(test.root, "apps/api"), env: productionEnv,
  });
  await test.ready(env.API_INTERNAL_ORIGIN + "/api/v1/health", [service]);
  const headers = { Origin: productionEnv.APP_ORIGIN };
  assert.equal((await post("/auth/login", { username: "employee.dev", password: "Demo2026!" }, headers, env.API_INTERNAL_ORIGIN)).status, 401);
  assert.equal((await post("/auth/demo/login", { id: employee.id }, headers, env.API_INTERNAL_ORIGIN)).status, 403);
  const regular = sql(`INSERT INTO "User" (id, username, name, role, "passwordHash")
    SELECT gen_random_uuid()::text, 'normal-user', 'حساب عمل', 'EMPLOYEE', "passwordHash"
    FROM "User" WHERE username = 'employee.dev' RETURNING id`).split("\n")[0];
  const normal = await post("/auth/login", { username: "normal-user", password: "Demo2026!" }, headers, env.API_INTERNAL_ORIGIN);
  assert.equal(normal.status, 200);
  assert.match(normal.headers.get("set-cookie"), /__Host-ihsan=.*;.*Secure/i);
  assert.equal((await normal.json()).user.id, regular);
  console.log("Fresh startup, restart, account preparation, session and origin checks, disabled demo, production isolation, and data preservation passed.");
} finally {
  await test.clean();
}
