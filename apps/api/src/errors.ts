export class Fault extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export function check(condition: unknown, code: string, message: string, status = 409): asserts condition {
  if (!condition) throw new Fault(status, code, message);
}

export function found<T>(item: T | null | undefined): T {
  check(item != null, "NOT_FOUND", "السجل غير متاح.", 404);
  return item;
}
