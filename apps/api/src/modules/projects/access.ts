import type { Prisma, Role } from "@prisma/client";
import type { Actor } from "../identity/security.js";
import { financeReaders } from "../identity/security.js";

export const projectDetailRoles: Role[] = ["PROJECT_LEAD", "OPERATIONS", ...financeReaders];
export const projectReaders: Role[] = [...projectDetailRoles, "DIRECTOR", "SYSADMIN", "HR"];

export function directoryScope(actor: Actor): Prisma.ProjectWhereInput {
  if (actor.role === "OPERATIONS") return { memberships: { some: { userId: actor.id } } };
  if (actor.role === "PROJECT_LEAD") return { OR: [
    { leadId: actor.id }, { caseLeadId: actor.id },
    { memberships: { some: { userId: actor.id } } },
    { rules: { some: { active: true, userId: actor.id } } },
    { department: { rules: { some: { active: true, userId: actor.id } } } },
  ] };
  return {};
}

export function executionScope(actor: Actor): Prisma.ProjectWhereInput {
  return actor.role === "OPERATIONS" ? directoryScope(actor) : { OR: [{ leadId: actor.id }, { caseLeadId: actor.id }] };
}

export function executionRole(actor: Actor) {
  return actor.role === "OPERATIONS" || actor.role === "PROJECT_LEAD";
}
