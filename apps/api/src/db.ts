import { Prisma, PrismaClient } from "@prisma/client";

export const db = new PrismaClient();
export type Tx = Prisma.TransactionClient;

// Shared by financial posting, funding decisions, and edits that can release funding.
export async function financialTransaction<T>(work: (tx: Tx) => Promise<T>, timeout = 20_000): Promise<T> {
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1::int FROM pg_advisory_xact_lock(20261208, 1)`;
    return work(tx);
  }, { maxWait: 10_000, timeout });
}

export const decimal = (value: Prisma.Decimal.Value) => new Prisma.Decimal(value);
export type Money = Prisma.Decimal;
export function total<T>(items: T[], value: (item: T) => Money): Money {
  return items.reduce((sum, item) => sum.plus(value(item)), decimal(0));
}

export function json(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value, function (key, item: unknown) {
    const original: unknown = this[key];
    if (Prisma.Decimal.isDecimal(original)) return original.toFixed(2);
    return typeof item === "bigint" ? item.toString() : item;
  })) as Prisma.InputJsonValue;
}
