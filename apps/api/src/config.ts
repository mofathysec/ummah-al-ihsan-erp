export function config() {
  const production = process.env.NODE_ENV === "production";
  const demo = !production && process.env.DEMO_MODE === "true";
  const origin = process.env.APP_ORIGIN ?? "http://127.0.0.1:3000";
  const tunnelOrigin = demo ? process.env.DEMO_TUNNEL_ORIGIN : undefined;
  const secret = process.env.APP_SECRET;
  if (!secret || secret.length < 32 || new URL(origin).origin !== origin || (production && !origin.startsWith("https://"))) {
    throw new Error("Configure APP_SECRET (32+ characters) and a valid APP_ORIGIN. Production requires HTTPS.");
  }
  if (tunnelOrigin) {
    const parsedTunnel = URL.parse(tunnelOrigin);
    if (parsedTunnel?.protocol !== "https:" || parsedTunnel.origin !== tunnelOrigin ||
        !/^[a-z0-9-]+\.trycloudflare\.com$/.test(parsedTunnel.hostname)) {
      throw new Error("DEMO_TUNNEL_ORIGIN must be an exact HTTPS Cloudflare Quick Tunnel origin.");
    }
  }
  return {
    production,
    origin,
    tunnelOrigin,
    localhostOrigin: demo && new URL(origin).hostname === "127.0.0.1" ? origin.replace("127.0.0.1", "localhost") : undefined,
    secret,
    cookie: production ? "__Host-ihsan" : "ihsan-session",
    uploads: process.env.UPLOAD_DIR ?? ".local/uploads",
    port: Number(process.env.API_PORT ?? 4000),
    host: process.env.API_HOST ?? "127.0.0.1",
    trustProxy: process.env.TRUST_PROXY || false,
    demo,
  };
}
