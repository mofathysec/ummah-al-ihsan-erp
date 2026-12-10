import { lstat, readFile } from "node:fs/promises";
import { resolve } from "node:path";

const origin = process.argv[2];
const expectedOrigin = process.env.DEMO_TUNNEL_ORIGIN;

if (!origin || origin !== expectedOrigin || URL.parse(origin)?.origin !== origin) {
  throw new Error("The smoke-test origin must match the configured demo tunnel origin.");
}

const reminder = resolve(process.env.IHSAN_LOCAL_DIR ?? ".local", "dev-accounts.txt");
const stat = await lstat(reminder);
if (!stat.isFile() || stat.uid !== process.getuid?.() || (stat.mode & 0o077)) {
  throw new Error("Demo credentials must be stored in a private local account file.");
}
const account = (await readFile(reminder, "utf8"))
  .split("\n")
  .map(line => line.split("\t"))
  .find(parts => parts[1] === "accountant.dev");
if (!account?.[2]) throw new Error("The demo accountant credentials are missing.");

const api = origin + "/api/v1";
const login = await fetch(api + "/auth/login", {
  method: "POST",
  headers: { Origin: origin, "Content-Type": "application/json" },
  body: JSON.stringify({ username: account[1], password: account[2] }),
  signal: AbortSignal.timeout(10_000),
});
if (!login.ok) throw new Error("Demo login check failed with HTTP " + login.status + ".");

const session = await login.json();
const setCookie = login.headers.get("set-cookie") ?? "";
const cookie = setCookie.split(";", 1)[0];
if (!session.user?.id || !session.csrf || !cookie) throw new Error("Demo login returned an incomplete session.");
if (!/;\s*Secure/i.test(setCookie) || !/;\s*HttpOnly/i.test(setCookie) || !/;\s*SameSite=Lax/i.test(setCookie)) {
  throw new Error("The demo session cookie is missing its expected security attributes.");
}

const protectedResponse = await fetch(api + "/auth/me", {
  headers: { Cookie: cookie, Origin: origin },
  signal: AbortSignal.timeout(10_000),
});
if (!protectedResponse.ok) throw new Error("Protected session check failed with HTTP " + protectedResponse.status + ".");
const current = await protectedResponse.json();
if (current.user?.id !== session.user.id || !current.csrf) throw new Error("Protected session check returned an unexpected user.");

const logout = await fetch(api + "/auth/logout", {
  method: "POST",
  headers: { Cookie: cookie, Origin: origin, "X-CSRF-Token": current.csrf },
  signal: AbortSignal.timeout(10_000),
});
if (!logout.ok) throw new Error("CSRF-protected logout check failed with HTTP " + logout.status + ".");

console.log("Demo login, protected session, and CSRF-protected request passed.");
