import { spawn, spawnSync } from "node:child_process";
import { chmod, lstat, mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

export const root = fileURLToPath(new URL("../", import.meta.url));
export const local = resolve(root, process.env.IHSAN_LOCAL_DIR ?? ".local");
export const project = process.env.IHSAN_COMPOSE_PROJECT ?? "ummah-elihsan";
export const settingsFile = resolve(local, "dev.env");
export const controlPath = resolve(local, "supervisor.sock");

export function command(program, args, options = {}) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(program, args, { stdio: "inherit", cwd: root, ...options });
    child.once("error", reject);
    child.once("exit", (code, signal) => code === 0 ? resolveRun() : reject(new Error(program + " exited with " + (code ?? signal))));
  });
}

export function output(program, args, options = {}) {
  return spawnSync(program, args, { cwd: root, encoding: "utf8", ...options });
}

export function composeArgs(args) {
  return ["compose", "--file", resolve(root, "compose.yaml"), "--project-name", project, "--env-file", settingsFile, ...args];
}

export async function privateDirectory() {
  await mkdir(local, { recursive: true, mode: 0o700 });
  const stat = await lstat(local);
  if (!stat.isDirectory() || stat.uid !== process.getuid?.()) throw new Error("Local directory must be owned by the current user.");
  await chmod(local, 0o700);
}

const secure = () => randomBytes(32).toString("hex");
export async function settings(create = false) {
  await privateDirectory();
  if (create) {
    const generated = {
      PG_LOCAL_PASSWORD: secure(), IHSAN_LOCAL_MARKER: secure(), APP_SECRET: secure(),
      PG_LOCAL_PORT: process.env.PG_LOCAL_PORT ?? "55432",
      API_PORT: process.env.API_PORT ?? "4000", WEB_PORT: process.env.WEB_PORT ?? "3000",
    };
    const contents = Object.entries(generated).map(([key, value]) => key + "=" + value).join("\n") + "\n";
    await writeFile(settingsFile, contents, { mode: 0o600, flag: "wx" }).catch(error => { if (error.code !== "EEXIST") throw error; });
  }
  const stat = await lstat(settingsFile);
  if (!stat.isFile() || stat.uid !== process.getuid?.() || (stat.mode & 0o077)) throw new Error("dev.env must be a regular file owned by you with permissions 0600.");
  const values = parseEnv(await readFile(settingsFile, "utf8"));
  for (const name of ["PG_LOCAL_PASSWORD", "IHSAN_LOCAL_MARKER", "APP_SECRET"]) {
    if (!/^[a-f0-9]{64}$/.test(values[name] ?? "")) throw new Error("Missing or invalid " + name + " in the local configuration.");
  }
  const ports = [values.PG_LOCAL_PORT, values.API_PORT, values.WEB_PORT];
  if (new Set(ports).size !== ports.length) throw new Error("Local ports must be distinct.");
  for (const port of ports) if (!/^\d{4,5}$/.test(port ?? "") || Number(port) > 65535) throw new Error("Invalid local port in dev.env.");
  const origin = "http://127.0.0.1:" + values.WEB_PORT;
  return {
    ...process.env, ...values,
    NODE_ENV: "development", DEMO_MODE: "true", IHSAN_LOCAL_DIR: local,
    APP_ORIGIN: origin, UPLOAD_DIR: resolve(local, "uploads"), API_HOST: "127.0.0.1", TRUST_PROXY: "loopback",
    DEMO_TUNNEL_ORIGIN: process.env.DEMO_TUNNEL_ORIGIN ?? values.DEMO_TUNNEL_ORIGIN ?? "",
    DEMO_QUICK_LOGIN: values.DEMO_QUICK_LOGIN ?? "true",
    API_INTERNAL_ORIGIN: "http://127.0.0.1:" + values.API_PORT,
    PORT: values.WEB_PORT,
    DATABASE_URL: "postgresql://ihsan_local:" + values.PG_LOCAL_PASSWORD + "@127.0.0.1:" + values.PG_LOCAL_PORT + "/ihsan_development",
    NEXT_TELEMETRY_DISABLED: "1",
  };
}

export function prerequisites() {
  const node = Number(process.versions.node.split(".")[0]);
  const npm = output("npm", ["--version"]);
  const docker = output("docker", ["compose", "version"]);
  if (node < 24 || node >= 27 || npm.status !== 0 || Number(npm.stdout.split(".")[0]) < 11) throw new Error("Install Node.js 24 LTS and npm 11 or newer.");
  if (docker.status !== 0) throw new Error("Install Docker Engine and Docker Compose v2 or newer.");
  const context = output("docker", ["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"]);
  const endpoint = process.env.DOCKER_HOST ?? context.stdout?.trim();
  if (!endpoint?.startsWith("unix://")) throw new Error("Use a local Docker Unix socket for the development database.");
  if (output("docker", ["info", "--format", "{{.ServerVersion}}"]).status !== 0) throw new Error("Start Docker and ensure your user can access it.");
}

export async function dependencies() {
  const lock = await readFile(resolve(root, "package-lock.json"));
  const digest = createHash("sha256").update(lock).update(process.version).digest("hex");
  const stamp = resolve(root, "node_modules/.ihsan-lock");
  const packages = ["node_modules/next/package.json", "node_modules/prisma/package.json", "node_modules/tsx/package.json"];
  const present = await Promise.all(packages.map(path => lstat(resolve(root, path)).then(() => true, () => false)));
  if (present.every(Boolean) && await readFile(stamp, "utf8").catch(() => "") === digest) return;
  // npm ci supplies exactly the versions in the committed workspace lockfile.
  await command("npm", ["ci", "--no-audit", "--no-fund"], { env: { ...process.env, NODE_ENV: "development" } });
  await writeFile(stamp, digest);
}

export async function checkPort(port) {
  const check = createServer();
  await new Promise((resolveCheck, reject) => {
    check.once("error", () => reject(new Error("Port " + port + " is in use. Change its value in " + settingsFile + " or stop the service using it.")));
    check.listen(Number(port), "127.0.0.1", () => check.close(resolveCheck));
  });
}

export async function ready(url, children = []) {
  const deadline = Date.now() + 75_000;
  while (Date.now() < deadline) {
    if (children.some(child => child.exitCode !== null || child.signalCode !== null)) throw new Error("A project service exited during startup.");
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2500) });
      if (response.ok) return;
    } catch { /* Explicit startup deadline below. */ }
    await new Promise(resolveWait => setTimeout(resolveWait, 350));
  }
  throw new Error("Readiness timed out for " + url);
}
