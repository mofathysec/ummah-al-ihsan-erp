const api = process.env.API_INTERNAL_ORIGIN ?? "http://127.0.0.1:4000";
const demoTunnel = process.env.NODE_ENV === "development" && process.env.DEMO_MODE === "true"
  ? process.env.DEMO_TUNNEL_ORIGIN
  : undefined;
const tunnelUrl = demoTunnel ? URL.parse(demoTunnel) : null;
export default {
  agentRules: false,
  ...(tunnelUrl?.protocol === "https:" && tunnelUrl.origin === demoTunnel && !tunnelUrl.hostname.includes("*") && {
    allowedDevOrigins: [tunnelUrl.hostname],
  }),
  experimental: { agentUpgrade: false },
  distDir: process.env.IHSAN_NEXT_DIST_DIR ?? ".next",
  devIndicators: false,
  ...(process.env.IHSAN_NEXT_TSCONFIG && { typescript: { tsconfigPath: process.env.IHSAN_NEXT_TSCONFIG } }),
  poweredByHeader: false,
  async rewrites() {
    return [{ source: "/api/v1/:path*", destination: `${api}/api/v1/:path*` }];
  },
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "same-origin" }
      ]
    }];
  }
};
