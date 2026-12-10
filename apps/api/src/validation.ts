import { z } from "zod";
import { decimal } from "./db.js";

export const id = z.uuid();
export const short = z.string().trim().min(1).max(160);
export const note = z.string().trim().min(1).max(1500);
export const username = z.string().trim().lowercase().regex(/^[a-z0-9][a-z0-9_.-]{2,63}$/);
export const password = z.string().min(14).max(128);
export const amount = z.string().regex(/^\d{1,14}(\.\d{1,2})?$/).refine(value => decimal(value).gt(0));
export const signedAmount = z.string().regex(/^-?\d{1,14}(\.\d{1,2})?$/).refine(value => !decimal(value).isZero());
export const date = z.iso.date();
export function accountingDate(value: string): Date {
  return new Date(value + "T00:00:00.000Z");
}
export function cairoDate(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", dateStyle: "short" }).format(new Date());
}
export const pageQuery = z.object({
  page: z.string().regex(/^[1-9]\d{0,4}$/).optional(),
  search: z.string().trim().max(120).optional(),
  status: z.string().max(40).optional(),
  pending: z.enum(["1"]).optional(),
});
export type Page = z.infer<typeof pageQuery>;
export const pageSize = 20;
export const skip = (query: Page) => (Number(query.page ?? 1) - 1) * pageSize;
export function pageResult<T>(items: T[], count: number, query: Page) {
  return { items, count, page: Number(query.page ?? 1), pageSize };
}

export function recordNumber(search: string | undefined, prefix: string) {
  const value = search?.toUpperCase().replace(/[٠-٩۰-۹]/g, digit =>
    String(digit.charCodeAt(0) - (digit.charCodeAt(0) < 1776 ? 1632 : 1776)));
  const digits = value?.startsWith(prefix + "-") ? value.slice(prefix.length + 1) : value;
  if (!digits || !/^\d+$/.test(digits)) return undefined;
  const number = Number(digits);
  return Number.isInteger(number) && number > 0 && number <= 2147483647 ? number : undefined;
}
