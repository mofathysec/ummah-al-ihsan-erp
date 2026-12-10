import { writeFile } from "node:fs/promises";
import { checkPort, command, composeArgs, dependencies, output, prerequisites, settings } from "./local.mjs";

const stateFile = process.argv[2];

try {
  if (!stateFile) throw new Error("A startup state file is required.");
  if (process.env.NODE_ENV === "production") throw new Error("Demo startup cannot run with NODE_ENV=production.");
  prerequisites();
  const env = await settings(true);
  await dependencies();

  const running = output("docker", composeArgs(["ps", "--status", "running", "-q", "postgres"]), { env });
  if (running.status !== 0) throw new Error("Could not inspect the local demo database container.");
  const startedDatabase = !running.stdout?.trim();
  await writeFile(stateFile, "databaseStarted=" + startedDatabase + "\n", { mode: 0o600 });
  if (startedDatabase) await checkPort(env.PG_LOCAL_PORT);

  await command("docker", composeArgs(["up", "-d", "--wait", "--wait-timeout", "90", "postgres"]), { env });
  await command("npm", ["run", "generate", "-w", "@ihsan/api"], { env });
  await command("npm", ["run", "--silent", "demo", "-w", "@ihsan/api", "--", "verify"], { env });
  await command("npm", ["run", "migrate", "-w", "@ihsan/api"], { env });
  await command("npm", ["run", "--silent", "demo", "-w", "@ihsan/api", "--", "check"], { env });
  console.log("The local demo database is verified and contains no non-demo accounts.");
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
