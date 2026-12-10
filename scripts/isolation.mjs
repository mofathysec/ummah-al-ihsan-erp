import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { resolve } from "node:path";

async function port() {
  const probe = createServer();
  return new Promise((resolvePort, reject) => {
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() => resolvePort(String(address.port)));
    });
  });
}

export async function isolated() {
  const tag = randomBytes(5).toString("hex");
  Object.assign(process.env, {
    IHSAN_LOCAL_DIR: ".local/t-" + tag, IHSAN_COMPOSE_PROJECT: "ihsan-test-" + tag,
    IHSAN_NEXT_DIST_DIR: ".local/next-test-" + tag, IHSAN_NEXT_TSCONFIG: ".local/tsconfig-" + tag + ".json", NODE_ENV: "development",
  });
  const ports = new Set();
  while (ports.size < 3) ports.add(await port());
  [process.env.PG_LOCAL_PORT, process.env.API_PORT, process.env.WEB_PORT] = ports;
  const local = await import("./local.mjs");
  local.prerequisites();
  const env = await local.settings(true);
  const children = [];
  const nextDist = resolve(local.root, "apps/web", env.IHSAN_NEXT_DIST_DIR);
  const nextConfig = resolve(local.root, "apps/web", env.IHSAN_NEXT_TSCONFIG);
  await mkdir(resolve(local.root, "apps/web/.local"), { recursive: true, mode: 0o700 });
  await writeFile(nextConfig, JSON.stringify({
    extends: "../tsconfig.json",
    include: ["../next-env.d.ts", "../app/**/*.ts", "../app/**/*.tsx",
      "../" + env.IHSAN_NEXT_DIST_DIR + "/types/**/*.ts",
      "../" + env.IHSAN_NEXT_DIST_DIR + "/dev/types/**/*.ts"],
  }) + "\n");


  function spawnService(program, args, options = {}) {
    const child = spawn(program, args, { cwd: local.root, env, stdio: "inherit", detached: true, ...options });
    child.once("error", error => console.error(error.message));
    children.push(child);
    return child;
  }

  async function stop(child, signal = "SIGTERM") {
    if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
    await new Promise(resolveExit => {
      const timer = setTimeout(() => { try { process.kill(-child.pid, "SIGKILL"); } catch { /* Exited. */ } }, 7000);
      child.once("exit", () => { clearTimeout(timer); resolveExit(); });
      try { process.kill(-child.pid, signal); } catch { clearTimeout(timer); resolveExit(); }
    });
  }

  async function clean() {
    for (const child of children.reverse()) await stop(child);
    await local.command("docker", local.composeArgs(["down", "-v"]), { env });
    await rm(local.local, { force: true, recursive: true });
    await rm(nextDist, { force: true, recursive: true });
    await rm(nextConfig, { force: true });
  }
  return { ...local, env, spawnService, stop, clean };
}
