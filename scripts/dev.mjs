import { spawn } from "node:child_process";
import { lstat, unlink } from "node:fs/promises";
import { connect, createServer } from "node:net";
import { resolve } from "node:path";
import { checkPort, command, composeArgs, controlPath, dependencies, local, output, prerequisites, privateDirectory, ready, root, settings, settingsFile } from "./local.mjs";

const mode = process.argv[2];
const children = [];
let supervisor;
let ownsSocket = false;
let stopping = false;
let stopPromise;
let cancelStartup = false;

function stopChildren() {
  stopPromise ??= (async () => {
    stopping = true;
    cancelStartup = true;
    for (const child of children) {
      if (child.pid) try { process.kill(-child.pid, "SIGTERM"); } catch { /* Already stopped. */ }
    }
    await Promise.all(children.map(child => {
      if (child.exitCode !== null || child.signalCode !== null || !child.pid) return Promise.resolve();
      return new Promise(resolveExit => {
        const timeout = setTimeout(() => {
          try { process.kill(-child.pid, "SIGKILL"); } catch { /* Already stopped. */ }
        }, 5000);
        child.once("exit", () => { clearTimeout(timeout); resolveExit(); });
      });
    }));
    supervisor?.close();
    if (ownsSocket) await unlink(controlPath).catch(() => undefined);
  })();
  return stopPromise;
}

function signalSupervisor(action) {
  return new Promise((resolveSignal, reject) => {
    const client = connect(controlPath);
    client.setTimeout(12_000, () => { client.destroy(); reject(new Error("The workspace supervisor did not respond.")); });
    client.once("connect", () => client.write(action));
    client.once("data", () => { client.end(); resolveSignal(true); });
    client.once("error", error => {
      if (["ENOENT", "ECONNREFUSED"].includes(error.code)) resolveSignal(false);
      else reject(error);
    });
  });
}

async function openSupervisor() {
  if (await signalSupervisor("ping")) throw new Error("This workspace is already running. Use npm run dev:down first.");
  const old = await lstat(controlPath).catch(() => null);
  if (old && !old.isSocket()) throw new Error("Unexpected file at the local supervisor socket path.");
  if (old && await signalSupervisor("ping")) throw new Error("This workspace is already running.");
  if (old) await unlink(controlPath);
  supervisor = createServer(socket => {
    socket.on("error", () => undefined);
    socket.once("data", async data => {
      if (data.toString() === "stop") await stopChildren();
      socket.end("ok");
    });
  });
  await new Promise((resolveStart, reject) => {
    supervisor.once("error", reject);
    supervisor.listen(controlPath, resolveStart);
  });
  ownsSocket = true;
}

function application(program, args, cwd, env) {
  const child = spawn(program, args, { cwd, env, stdio: "inherit", detached: true });
  children.push(child);
  child.once("error", error => {
    if (!stopping) { console.error(error.message); process.exitCode = 1; void stopChildren(); }
  });
  child.once("exit", (code, signal) => {
    if (!stopping) {
      console.error("A project service stopped:", code ?? signal);
      process.exitCode = 1;
      void stopChildren();
    }
  });
  return child;
}

async function start(env) {
  await openSupervisor();
  for (const port of [env.API_PORT, env.WEB_PORT]) await checkPort(port);
  const running = output("docker", composeArgs(["ps", "--status", "running", "-q", "postgres"]), { env });
  if (!running.stdout?.trim()) await checkPort(env.PG_LOCAL_PORT);
  await dependencies();
  if (cancelStartup) return;
  await command("docker", composeArgs(["up", "-d", "--wait", "--wait-timeout", "90", "postgres"]), { env });
  if (cancelStartup) return;
  await command("npm", ["run", "generate", "-w", "@ihsan/api"], { env });
  await command("npm", ["run", "--silent", "demo", "-w", "@ihsan/api", "--", "verify"], { env });
  await command("npm", ["run", "migrate", "-w", "@ihsan/api"], { env });
  if (cancelStartup) return;
  await command("npm", ["run", "demo", "-w", "@ihsan/api", "--", "init"], { env });
  if (cancelStartup) return;
  const bin = resolve(root, "node_modules/.bin");
  const web = resolve(root, "apps/web");
  const next = resolve(bin, "next");
  application(resolve(bin, "tsx"), ["watch", "src/server.ts"], resolve(root, "apps/api"), env);
  await ready(env.API_INTERNAL_ORIGIN + "/api/v1/health", children);
  if (cancelStartup) return;
  application(next, ["dev", "--hostname", "127.0.0.1"], web, env);
  await ready(env.APP_ORIGIN, children);
  await ready(env.APP_ORIGIN + "/api/v1/health", children);
  console.log("Web " + env.APP_ORIGIN);
  console.log("API " + env.API_INTERNAL_ORIGIN + "/api/v1");
  const reminder = resolve(local, "dev-accounts.txt");
  if ((await lstat(reminder).catch(() => null))?.isFile()) console.log(reminder);
}

try {
  if (mode === "status") {
    process.exitCode = await signalSupervisor("ping") ? 0 : 1;
  } else if (mode === "stop") {
    await signalSupervisor("stop");
  } else {
    if (process.env.NODE_ENV === "production") throw new Error("Local development commands cannot run with NODE_ENV=production.");
    prerequisites();
    await privateDirectory();
    if (mode === "down") {
      await signalSupervisor("stop");
      if (await lstat(settingsFile).catch(() => null)) {
        const env = await settings();
        await command("docker", composeArgs(["stop"]), { env });
      }
    } else if (mode === "prepare" || mode === "seed") {
      const env = await settings();
      const running = output("docker", composeArgs(["ps", "--status", "running", "-q", "postgres"]), { env });
      if (!running.stdout?.trim() && mode === "prepare") {
        const existing = output("docker", composeArgs(["ps", "-a", "-q", "postgres"]), { env });
        if (!existing.stdout?.trim()) throw new Error("Initialize the local demo with npm run dev:up first.");
        await checkPort(env.PG_LOCAL_PORT);
        await command("docker", composeArgs(["up", "-d", "--wait", "--wait-timeout", "90", "postgres"]), { env });
      } else if (!running.stdout?.trim()) throw new Error("Start the local database with npm run dev:up first.");
      await dependencies();
      await command("npm", ["run", "generate", "-w", "@ihsan/api"], { env });
      await command("npm", ["run", "--silent", "demo", "-w", "@ihsan/api", "--", "verify"], { env });
      await command("npm", ["run", "migrate", "-w", "@ihsan/api"], { env });
      await command("npm", ["run", "demo", "-w", "@ihsan/api", "--", mode], { env });
    } else if (mode === "up") {
      for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => { void stopChildren(); });
      await start(await settings(true));
    } else throw new Error("Choose up, down, stop, status, prepare, or seed.");
  }
} catch (error) {
  if (!cancelStartup) { console.error(error.message); process.exitCode = 1; }
  await stopChildren();
}
