import { Prisma } from "@prisma/client";
import { db, type Money, type Tx } from "../../db.js";

export function assignedApprovers(tx: Tx, projectId: string, departmentId: string, amount: Money, requester: string) {
  return tx.approvalRule.findMany({
    where: {
      active: true, limit: { gte: amount }, userId: { not: requester },
      user: { active: true, role: { in: ["PROJECT_LEAD", "FINANCE_LEAD"] } },
      OR: [{ projectId }, { departmentId }],
    },
    select: { user: { select: { id: true, name: true, role: true } } },
    orderBy: { limit: "asc" },
  });
}

export async function approverScope(userId: string): Promise<Prisma.ExpenseWhereInput[]> {
  const rules = await db.approvalRule.findMany({ where: { userId, active: true } });
  return rules.map(rule => ({
    creatorId: { not: userId },
    amount: { lte: rule.limit },
    project: rule.projectId ? { id: rule.projectId } : { departmentId: rule.departmentId! },
  }));
}
