import { db } from "./db.js";

export async function verifiedDemoEnvironment() {
  if (process.env.NODE_ENV === "production" || process.env.DEMO_MODE !== "true") return false;
  const database = URL.parse(process.env.DATABASE_URL ?? "");
  const marker = process.env.IHSAN_LOCAL_MARKER;
  if (database?.protocol !== "postgresql:" || database.hostname !== "127.0.0.1" ||
      database.pathname !== "/ihsan_development" || database.username !== "ihsan_local" ||
      !marker || !/^[a-f0-9]{64}$/.test(marker)) return false;
  try {
    const rows = await db.$queryRaw<{ verified: boolean }[]>`
      SELECT marker = ${marker} AND current_database() = 'ihsan_development' AND current_user = 'ihsan_local' AS verified
      FROM local_identity.local_demo_identity WHERE singleton
    `;
    return rows[0]?.verified === true;
  } catch {
    return false;
  }
}

export const quickDemoConfigured = () => process.env.DEMO_QUICK_LOGIN === "true";
