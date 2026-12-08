export function config() {
  const production = process.env.NODE_ENV === "production";
  const origin = process.env.APP_ORIGIN ?? "http://127.0.0.1:3000";
  const secret = process.env.APP_SECRET;
  if (!secret || secret.length < 32 || new URL(origin).origin !== origin || (production && !origin.startsWith("https://"))) {
    throw new Error("Configure APP_SECRET (32+ characters) and a valid APP_ORIGIN. Production requires HTTPS.");
  }
  return {
    production,
    origin,
    secret,
    cookie: production ? "__Host-ihsan" : "ihsan-session",
    uploads: process.env.UPLOAD_DIR ?? ".local/uploads",
    port: Number(process.env.API_PORT ?? 4000),
    host: process.env.API_HOST ?? "127.0.0.1",
    trustProxy: process.env.TRUST_PROXY || false,
    demo: !production && process.env.DEMO_MODE === "true",
  };
}
