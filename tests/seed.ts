import assert from "node:assert/strict";
import { db } from "../apps/api/src/db.js";
import { demoUsers, seedDemo } from "../apps/api/src/demo-fixture.js";
import { hashPassword } from "../apps/api/src/modules/identity/security.js";

const marker = process.env.IHSAN_LOCAL_MARKER;
assert.match(process.env.IHSAN_COMPOSE_PROJECT ?? "", /^ihsan-test-[a-f0-9]+$/);
const verified = await db.$queryRaw<{ verified: boolean }[]>`
  SELECT marker = ${marker} AS verified FROM local_identity.local_demo_identity WHERE singleton
`;
assert.equal(verified[0]?.verified, true);
assert.equal(await db.user.count(), 0);
const credentials: Record<string, string> = JSON.parse(process.env.IHSAN_TEST_PASSWORDS ?? "{}");
const hashes = new Map<string, string>();
for (const { username } of demoUsers) hashes.set(username, await hashPassword(credentials[username]));
await db.$transaction(async tx => {
  await seedDemo(tx, hashes);
  const handler = await tx.user.findUniqueOrThrow({ where: { username: "cases.dev" } });
  await tx.caseAccess.create({ data: { userId: handler.id, notes: true, attachments: true, exportPersonal: true } });
  await tx.project.update({ where: { name: "دعم التعليم" }, data: { programFieldId: "education-support" } });
});
await db.$disconnect();
