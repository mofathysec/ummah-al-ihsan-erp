import { chmod, lstat, mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { db } from "./db.js";
import { verifiedDemoEnvironment } from "./demo-environment.js";
import { caseDemoUser, demoUsers, seedDemo } from "./demo-fixture.js";
import { seedProgressDemo } from "./demo-progress.js";
import { seedCaseDemo } from "./demo-cases.js";
import { seedFoundation } from "./demo-story.js";
import { hashPassword, token } from "./modules/identity/security.js";

async function verifyLocalTarget() {
  const path = process.env.IHSAN_LOCAL_DIR;
  if (process.env.NODE_ENV !== "development" || !path || !isAbsolute(path) || !await verifiedDemoEnvironment()) {
    throw new Error("Demo initialization requires the verified local development database. Check whether the database marker matches.");
  }
  await mkdir(path, { mode: 0o700, recursive: true });
  const stat = await lstat(path);
  if (!stat.isDirectory() || stat.uid !== process.getuid?.()) throw new Error("Local directory must be owned by the current user.");
  await chmod(path, 0o700);
  return path;
}

async function verifyDemoData() {
  const users = await db.user.findMany({ select: { username: true, role: true, demo: true } });
  const valid = users.every(user =>
    user.demo && demoUsers.some(known => known.username === user.username && known.role === user.role));
  if (!valid) throw new Error("The verified local demo database contains accounts that are not demo accounts.");
}

const password = "Demo2026!";
const reminderLine = (user: typeof demoUsers[number]) => [user.label, user.username, password, user.alias].join("\t");

async function generateCredentials() {
  const hashes = new Map<string, string>();
  const lines = ["أمة الإحسان | حسابات التطوير المحلية (الدور، الاسم الأصلي، كلمة المرور، الاسم المختصر)"];
  for (const user of demoUsers) {
    hashes.set(user.username, await hashPassword(password));
    lines.push(reminderLine(user));
  }
  return { hashes, reminder: lines.join("\n") + "\n" };
}

async function prepareAccounts(directory: string, initialize: boolean) {
  const target = join(directory, "dev-accounts.txt");
  let temp: string | undefined;
  try {
    await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT 1::int FROM pg_advisory_xact_lock(20261208, 3)`;
      const current = await tx.user.findMany({ where: { username: { in: demoUsers.map(user => user.username) } } });
      const valid = current.every(user =>
        user.demo && demoUsers.some(known => known.username === user.username && known.role === user.role));
      const hasCases = current.some(user => user.username === caseDemoUser.username);
      const complete = valid && current.length === demoUsers.length;
      const upgrading = valid && !hasCases && current.length === demoUsers.length - 1;
      if (initialize && complete) return;
      if (!complete && !upgrading && (!initialize || current.length || await tx.user.count())) {
        throw new Error("Account preparation requires an empty database or existing valid demo accounts.");
      }
      const aliases = initialize && upgrading ? [caseDemoUser.alias] : demoUsers.map(user => user.alias);
      const collision = await tx.user.findFirst({ where: { username: { in: aliases } }, select: { username: true } });
      if (collision) throw new Error("Demo alias already in use: " + collision.username);
      if (upgrading) {
        await tx.user.create({ data: { name: caseDemoUser.name, role: caseDemoUser.role, username: caseDemoUser.username,
          demo: true, passwordHash: await hashPassword(password), organizationUnitId: "cases" } });
        if (initialize) {
          const stat = await lstat(target).catch(() => null);
          if (stat?.isFile() && stat.uid === process.getuid?.() && !(stat.mode & 0o077)) {
            const existing = await readFile(target, "utf8");
            if (!existing.split("\n").some(line => line.split("\t")[1] === caseDemoUser.username)) {
              temp = join(directory, ".credentials-" + token());
              await writeFile(temp, existing.trimEnd() + "\n" + reminderLine(caseDemoUser) + "\n", { flag: "wx", mode: 0o600 });
            }
          }
          return;
        }
      }
      const credentials = await generateCredentials();
      temp = join(directory, ".credentials-" + token());
      await writeFile(temp, credentials.reminder, { flag: "wx", mode: 0o600 });
      if (initialize) await seedDemo(tx, credentials.hashes);
      else for (const user of current) {
        await tx.user.update({ where: { id: user.id }, data: { passwordHash: credentials.hashes.get(user.username)! } });
        await tx.session.deleteMany({ where: { userId: user.id } });
      }
    }, { timeout: 45_000, maxWait: 15_000 });

    if (temp) {
      await rename(temp, target);
      console.log(target);
    }
  } finally {
    if (temp) await unlink(temp).catch(() => undefined);
  }
}

async function run() {
  const directory = await verifyLocalTarget();
  const operation = process.argv[2];
  if (operation === "verify") return;
  if (operation === "check") {
    await verifyDemoData();
    console.log("Verified local demo database and demo-only accounts.");
    return;
  }
  if (operation !== "init" && operation !== "seed" && operation !== "prepare") throw new Error("Choose verify, check, init, seed, or prepare.");
  await prepareAccounts(directory, operation !== "prepare");
  if (operation === "init" || operation === "seed") {
    const added = await seedFoundation();
    await seedCaseDemo();
    await seedProgressDemo();
    console.log(added ? "Foundation demo v1 added " + JSON.stringify(added) : "Foundation demo already installed.");
  }
}

try {
  await run();
} catch (error) {
  console.error(error instanceof Error && error.name === "Error" ? error.message : "Demo initialization failed. Verify the local database and configuration.");
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
