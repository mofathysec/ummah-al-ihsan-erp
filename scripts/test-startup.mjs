import assert from "node:assert/strict";
import { lstat, unlink } from "node:fs/promises";
import { resolve } from "node:path";
import { createServer } from "node:net";
import { isolated } from "./isolation.mjs";

const test = await isolated();
const env = test.env;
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
const records = () => sql('SELECT id || \':\' || name FROM "Donor" ORDER BY id');
const up = () => test.spawnService("npm", ["run", "dev:up"]);
const ready = child => test.ready(env.APP_ORIGIN + "/api/v1/health", [child]);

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
  let reminderStat = await lstat(reminder);
  assert.equal(reminderStat.mode & 0o777, 0o600);
  assert.equal((await lstat(test.local)).mode & 0o777, 0o700);
  assert.equal(reminderStat.uid, process.getuid());
  assert.equal(sql('SELECT count(DISTINCT role) || \':\' || count(DISTINCT "passwordHash") FROM "User" WHERE demo'), "10:10");
  const initial = credentials();
  assert.equal(initial.length, 10);
  const original = records();
  assert(original.includes("أحمد منصور"));
  sql('INSERT INTO "Donor" (id, name) VALUES (gen_random_uuid()::text, \'دليل بقاء البيانات\')');
  const retained = records();
  await test.stop(child, "SIGINT");
  child = up();
  await ready(child);
  assert.deepEqual(credentials(), initial);
  assert.equal(records(), retained);
  assert.equal((await lstat(reminder)).mtimeMs, reminderStat.mtimeMs);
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
  const wrongTarget = test.output(resolve(test.root, "node_modules/.bin/tsx"), ["src/demo.ts", "rotate"], {
    cwd: resolve(test.root, "apps/api"), env: { ...env, IHSAN_LOCAL_MARKER: "0".repeat(64) },
  });
  assert.equal(wrongTarget.status, 1);
  assert.match(wrongTarget.stderr, /marker does not match/);
  assert.deepEqual(credentials(), initial);

  await test.command("npm", ["run", "dev:accounts:rotate"], { env });
  const rotated = credentials();
  assert.equal(rotated.length, 10);
  assert(rotated.every((entry, index) => entry !== initial[index]));
  assert.equal(records(), retained);
  reminderStat = await lstat(reminder);
  assert.equal(reminderStat.mode & 0o777, 0o600);
  assert.equal(test.output("git", ["check-ignore", "-q", reminder]).status, 0);

  await test.command("npm", ["run", "dev:down"], { env });
  await test.stop(child);
  assert.equal(test.output("docker", test.composeArgs(["ps", "-q", "--status", "running"]), { env }).stdout.trim(), "");
  assert.match(test.output("docker", ["volume", "ls", "--format", "{{.Name}}"]).stdout, new RegExp(test.project + "_postgres-data"));
  console.log("Fresh startup, restart, missing reminder, rotation, refusal checks, file permissions, and non-destructive shutdown passed.");
} finally {
  await test.clean();
}
