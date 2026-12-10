import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { isolated } from "./isolation.mjs";

const test = await isolated();
const mode = process.argv[2];
try {
  await test.dependencies();
  await test.command("docker", test.composeArgs(["up", "-d", "--wait", "--wait-timeout", "90"]), { env: test.env });
  await test.command("npm", ["run", "generate", "-w", "@ihsan/api"], { env: test.env });
  await test.command("npm", ["run", "migrate", "-w", "@ihsan/api"], { env: test.env });
  const users = ["sysadmin", "fundraiser", "accountant", "financelead", "operations", "projectlead", "hr", "employee", "director", "auditor", "cases"];
  const passwords = Object.fromEntries(users.map(name => [name + ".dev", randomBytes(30).toString("base64url")]));
  const env = { ...test.env, IHSAN_TEST_PASSWORDS: JSON.stringify(passwords) };
  await test.command("node_modules/.bin/tsx", ["tests/seed.ts"], { env });
  const api = test.spawnService(resolve(test.root, "node_modules/.bin/tsx"), ["src/server.ts"], { cwd: resolve(test.root, "apps/api") });
  await test.ready(env.API_INTERNAL_ORIGIN + "/api/v1/health", [api]);
  if (mode === "integration") {
    await test.command("node_modules/.bin/tsx", ["--test", "tests/integration.test.ts", "tests/cases.test.ts"], { env });
  } else if (mode === "browser") {
    const web = test.spawnService(resolve(test.root, "node_modules/.bin/next"), ["dev", "--hostname", "127.0.0.1"], { cwd: resolve(test.root, "apps/web") });
    await test.ready(env.APP_ORIGIN + "/api/v1/health", [api, web]);
    await test.ready(env.APP_ORIGIN, [api, web]);
    await test.command("node_modules/.bin/playwright", ["test", ...process.argv.slice(3)], { env });
  } else throw new Error("Choose integration or browser.");
} finally {
  await test.clean();
}
