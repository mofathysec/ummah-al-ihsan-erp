import { chmod, lstat, mkdir, rename, unlink, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { db, financialTransaction } from "./db.js";
import { demoUsers, seedDemo } from "./demo-fixture.js";
import { hashPassword, token } from "./modules/identity/security.js";

async function verifyLocalTarget() {
  const marker = process.env.IHSAN_LOCAL_MARKER;
  const path = process.env.IHSAN_LOCAL_DIR;
  const database = new URL(process.env.DATABASE_URL ?? "invalid:");
  if (process.env.NODE_ENV !== "development" || process.env.DEMO_MODE !== "true" ||
    database.protocol !== "postgresql:" || database.hostname !== "127.0.0.1" || database.pathname !== "/ihsan_development" ||
    database.username !== "ihsan_local" || !marker || !/^[a-f0-9]{64}$/.test(marker) || !path || !isAbsolute(path)) {
    throw new Error("Demo initialization requires the verified local development database.");
  }
  const result = await db.$queryRaw<{ verified: boolean }[]>`
    SELECT marker = ${marker} AND current_database() = 'ihsan_development' AND current_user = 'ihsan_local' AS verified
    FROM local_identity.local_demo_identity WHERE singleton
  `;
  if (!result[0]?.verified) throw new Error("Local database marker does not match.");
  await mkdir(path, { mode: 0o700, recursive: true });
  const stat = await lstat(path);
  if (!stat.isDirectory() || stat.uid !== process.getuid?.()) throw new Error("Local directory must be owned by the current user.");
  await chmod(path, 0o700);
  return path;
}

async function generateCredentials() {
  const hashes = new Map<string, string>();
  const lines = ["أمة الإحسان | حسابات التطوير المحلية"];
  for (const user of demoUsers) {
    const password = token();
    hashes.set(user.username, await hashPassword(password));
    lines.push([user.label, user.username, password].join("\t"));
  }
  return { hashes, reminder: lines.join("\n") + "\n" };
}

async function run() {
  const directory = await verifyLocalTarget();
  const operation = process.argv[2];
  if (operation === "verify") return;
  if (operation !== "init" && operation !== "rotate") throw new Error("Choose verify, init, or rotate.");
  const target = join(directory, "dev-accounts.txt");

  // Use a separate advisory lock to serialize initialization, rotation, and publishing the reminder.
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1::int FROM pg_advisory_xact_lock(20261208, 3)`;
    const current = await tx.user.findMany({ where: { username: { in: demoUsers.map(user => user.username) } } });
    if (operation === "init" && current.length === demoUsers.length && current.every(user => user.demo)) return;
    if (operation === "init" && (current.length || await tx.user.count())) throw new Error("Demo initialization requires an empty database or existing verified demo users.");
    if (operation === "rotate" && (current.length !== demoUsers.length || !current.every(user => user.demo && demoUsers.some(known => known.username === user.username && known.role === user.role)))) {
      throw new Error("Rotation requires all ten verified demo accounts.");
    }
    const credentials = await generateCredentials();
    const temp = join(directory, ".credentials-" + token());
    await writeFile(temp, credentials.reminder, { flag: "wx", mode: 0o600 });
    try {
      // Commit the hashes before publishing the reminder. A failed publish can be repaired by explicit rotation.
      await financialTransaction(async writer => {
        if (operation === "init") await seedDemo(writer, credentials.hashes);
        else for (const user of current) {
          await writer.user.update({ where: { id: user.id }, data: { passwordHash: credentials.hashes.get(user.username)! } });
          await writer.session.deleteMany({ where: { userId: user.id } });
        }
      });
      await rename(temp, target);
      console.log(target);
    } finally {
      await unlink(temp).catch(() => undefined);
    }
  }, { timeout: 45_000, maxWait: 15_000 });
}

try {
  await run();
} catch (error) {
  console.error(error instanceof Error && error.name === "Error" ? error.message : "Demo initialization failed. Verify the local database and configuration.");
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
