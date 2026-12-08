import { z } from "zod";
import { config } from "./config.js";
import { db, financialTransaction } from "./db.js";
import { password, short, username } from "./validation.js";
import { audit } from "./modules/audit/service.js";
import { hashPassword } from "./modules/identity/security.js";

try {
  if (!config().production || process.env.DEMO_MODE === "true") throw new Error("Production provisioning requires production configuration.");
  const manager = z.object({ username, name: short, password }).parse({
    username: process.env.INITIAL_ADMIN_USERNAME,
    name: process.env.INITIAL_ADMIN_NAME,
    password: process.env.INITIAL_ADMIN_PASSWORD,
  });
  if (manager.username.endsWith(".dev")) throw new Error("The username is reserved for development.");
  const labels = z.object({ cash: short, bank: short, donation: short, expense: short }).parse(JSON.parse(process.env.APPROVED_ACCOUNT_LABELS ?? "{}"));
  const passwordHash = await hashPassword(manager.password);
  await financialTransaction(async tx => {
    if (await tx.user.count() || await tx.account.count()) throw new Error("Provisioning expects an empty migrated production database.");
    const user = await tx.user.create({ data: { name: manager.name, username: manager.username, passwordHash, role: "SYSADMIN" } });
    await tx.account.createMany({ data: [
      { code: "1010", name: labels.cash, kind: "ASSET" },
      { code: "1020", name: labels.bank, kind: "ASSET" },
      { code: "4010", name: labels.donation, kind: "INCOME" },
      { code: "5010", name: labels.expense, kind: "EXPENSE" },
    ] });
    await audit(tx, user.id, "USER", user.id, "CREATED");
  });
  console.log("Production administrator and approved chart initialized.");
} catch (error) {
  console.error(error instanceof Error && error.name === "Error" && !error.message.startsWith("Unexpected") ? error.message : "Provisioning failed. Verify the configuration and supply the administrator secret through a private environment.");
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
