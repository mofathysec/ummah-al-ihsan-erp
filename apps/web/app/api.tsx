"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

export type Role = "SYSADMIN" | "FUNDRAISER" | "ACCOUNTANT" | "FINANCE_LEAD" | "OPERATIONS" | "PROJECT_LEAD" | "HR" | "EMPLOYEE" | "DIRECTOR" | "AUDITOR" | "CASE_MANAGER";
export type User = { id: string; name: string; username: string; role: Role; active: boolean };
export type Session = { user: User; csrf: string; demo: boolean; quickLogin: boolean };
export type DemoAccount = { id: string; name: string; role: Role; label: string; department: string; description: string };
export type PageData<T> = { items: T[]; page: number; pageSize: number; count: number };
export type Named = { id: string; name: string; active?: boolean };
export type Evidence = { id: string; filename: string; bytes: number };
export type Event = { number: string; actor: Named; action: string; reason?: string; createdAt: string; happenedOn?: string };
export type Tracked = { id: string; events: Event[]; attachments: Evidence[] };
export type Treasury = Named & { kind: "CASH" | "BANK" };
export type Fund = Named & { restriction?: string; projects: { projectId: string }[] };
export type JournalLink = { id: string; number: number; date: string; reason?: string };
export type Balances = { received: string; reserved: string; paid: string; available: string; remaining: string };

export class ApiError extends Error {
  constructor(message: string, public status: number, public code: string, public fields: { path: string; message: string }[] = []) { super(message); }
}

type Options = { method?: "POST" | "PATCH"; body?: unknown; financial?: boolean; signal?: AbortSignal };
type Request = <T>(path: string, options?: Options) => Promise<T>;
type Context = { session: Session | null; loading: boolean; request: Request; setSession: (value: Session | null) => void; revision: number; refresh: () => void };
const ApiContext = createContext<Context | null>(null);
const loginAttempts = new Map<string, string>();

async function requestJson<T>(path: string, options: Options = {}, session: Session | null = null): Promise<T> {
  const headers: Record<string, string> = {};
  const multipart = options.body instanceof FormData;
  if (options.method && !multipart) headers["Content-Type"] = "application/json";
  if (options.method && session) headers["X-CSRF-Token"] = session.csrf;
  const text = !multipart && options.body !== undefined ? JSON.stringify(options.body) : undefined;
  let fingerprint: string | undefined;
  if (options.financial) {
    const input = new TextEncoder().encode([session?.user.id, path, text].join("|"));
    const hash = await crypto.subtle.digest("SHA-256", input);
    fingerprint = "ihsan.request." + Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
    const key = sessionStorage.getItem(fingerprint) ?? loginAttempts.get(fingerprint) ?? crypto.randomUUID();
    loginAttempts.set(fingerprint, key);
    sessionStorage.setItem(fingerprint, key);
    headers["Idempotency-Key"] = key;
  }
  let response: Response;
  try {
    response = await fetch("/api/v1" + path, {
      method: options.method, headers, body: multipart ? options.body as FormData : text,
      cache: "no-store", signal: options.signal ?? AbortSignal.timeout(35_000),
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new ApiError("تعذّر الاتصال. تحقّق من الشبكة وأعد المحاولة بالبيانات نفسها.", 0, "NETWORK");
  }
  const data = await response.json().catch(() => null);
  if (fingerprint && response.status < 500) {
    loginAttempts.delete(fingerprint);
    sessionStorage.removeItem(fingerprint);
  }
  if (!response.ok) throw new ApiError(data?.error?.message ?? "تعذّر إكمال الطلب.", response.status, data?.error?.code ?? "SERVER", data?.error?.fields);
  return data as T;
}

export function ApiProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(value => value + 1), []);
  useEffect(() => {
    const request = new AbortController();
    void requestJson<Session>("/auth/me", { signal: request.signal }).then(setSession, () => undefined).finally(() => {
      if (!request.signal.aborted) setLoading(false);
    });
    const hide = (event: PageTransitionEvent) => {
      if (event.persisted) document.documentElement.classList.add("restoring-session");
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", restore);
    return () => {
      request.abort();
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", restore);
    };
  }, []);
  const request: Request = useCallback(async (path, options) => {
    try { return await requestJson(path, options, session); }
    catch (error) {
      if (error instanceof ApiError && error.code === "LOGIN_REQUIRED") setSession(current => current === session ? null : current);
      throw error;
    }
  }, [session]);
  return <ApiContext.Provider value={{ session, loading, request, setSession, revision, refresh }}>{children}</ApiContext.Provider>;
}

export function useApi() {
  const value = useContext(ApiContext);
  if (!value) throw new Error("Missing API context");
  return value;
}

export function useData<T>(path: string | null) {
  const { request, revision } = useApi();
  const [result, setResult] = useState<{ source: string; data?: T; error?: Error }>();
  useEffect(() => {
    if (!path) return;
    const abort = new AbortController();
    void request<T>(path, { signal: abort.signal }).then(data => {
      if (!abort.signal.aborted) setResult({ source: path, data });
    }, error => {
      if (!abort.signal.aborted) setResult({ source: path, error });
    });
    return () => abort.abort();
  }, [path, request, revision]);
  return result?.source === path ? result : undefined;
}

export const roles: Record<Role, string> = {
  SYSADMIN: "مسؤول النظام", FUNDRAISER: "مسؤول تنمية الموارد", ACCOUNTANT: "المحاسب", FINANCE_LEAD: "مدير المالية",
  CASE_MANAGER: "مسؤول إدارة الحالات وتسجيل المستفيدين", OPERATIONS: "مسؤول العمليات", PROJECT_LEAD: "مدير المشروع", HR: "مسؤول الموارد البشرية", EMPLOYEE: "الموظف", DIRECTOR: "المدير التنفيذي", AUDITOR: "المراجع المالي",
};
export const isFinance = (role: Role) => ["ACCOUNTANT", "FINANCE_LEAD"].includes(role);
export const readsFinance = (role: Role) => isFinance(role) || role === "AUDITOR";
