import type { Request, Response, Router } from "express";
import { Prisma, Role } from "@prisma/client";
import { z } from "zod";
import { json } from "./db.js";
import { check } from "./errors.js";
import { responseSchema } from "./response-schemas.js";
import { authenticate, permits, sameOrigin, type Actor } from "./modules/identity/security.js";

type Method = "get" | "post" | "patch";
type Shape = z.ZodType | undefined;
type Value<S extends Shape> = S extends z.ZodType ? z.output<S> : undefined;
export const contract: Record<string, Record<string, unknown>> = {};
const uuid = z.object({ id: z.uuid() });

type Options<B extends Shape, Q extends Shape> = {
  body?: B;
  query?: Q;
  roles?: Role[];
  public?: boolean;
  idempotent?: boolean;
  summary: string;
  tags: string[];
  respond?: z.ZodType;
  native?: boolean;
  multipart?: true | "details";
  download?: "application/octet-stream" | "text/csv";
};

export function route<B extends Shape = undefined, Q extends Shape = undefined>(
  router: Router, method: Method, path: string, options: Options<B, Q>,
  run: (context: { req: Request; res: Response; actor: Actor; body: Value<B>; query: Value<Q>; id: string; csrf: string }) => unknown,
) {
  const parameters = [];
  const pathWithParameters = path.replace(":id", "{id}");
  if (path.includes(":id")) parameters.push({ in: "path", name: "id", required: true, schema: { type: "string", format: "uuid" } });
  if (options.query) {
    const schema = z.toJSONSchema(options.query, { io: "input" }) as { properties?: Record<string, unknown> };
    for (const [name, property] of Object.entries(schema.properties ?? {})) parameters.push({ in: "query", name, schema: property });
  }
  if (options.idempotent) parameters.push({ in: "header", name: "Idempotency-Key", required: true, schema: { type: "string", minLength: 8, maxLength: 100 } });
  if (!options.public && method !== "get") parameters.push({ in: "header", name: "X-CSRF-Token", required: true, schema: { type: "string" } });
  const operation = {
    summary: options.summary, tags: options.tags, parameters,
    ...(options.roles && { "x-roles": options.roles }),
    security: options.public ? [] : options.native ? [{ mobileSession: [] }]
      : method === "get" ? [{ session: [] }, { mobileSession: [] }] : [{ session: [] }],
    requestBody: options.multipart
      ? { required: true, content: { "multipart/form-data": { schema: { type: "object",
        required: options.multipart === "details" ? ["file", "details"] : ["file"],
        properties: { file: { type: "string", format: "binary" }, ...(options.multipart === "details" && { details: { type: "string", description: "Follow-up form encoded as JSON" } }) },
      } } } }
      : options.body && { required: true, content: { "application/json": { schema: z.toJSONSchema(options.body, { io: "input" }) } } },
    responses: {
      200: {
        description: options.download ? "Private attachment" : "Success",
        content: options.download
          ? { [options.download]: { schema: { type: "string", format: options.download === "text/csv" ? undefined : "binary" } } }
          : { "application/json": { schema: z.toJSONSchema(options.respond ?? responseSchema(method, path)) } },
      },
      default: { description: "Structured API error", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
    },
  };
  (contract[pathWithParameters] ??= {})[method] = operation;
  router[method](path, async (req, res) => {
    if (options.native) {
      check(!req.get("origin") && !req.get("cookie"), "BAD_ORIGIN", "استخدم تطبيق الهاتف لهذا المسار.", 403);
    } else if (method !== "get") await sameOrigin(req);
    let actor: Actor | undefined;
    let csrf = "";
    if (!options.public) {
      const session = await authenticate(req, options.native ? "native" : method === "get" ? "read" : "web");
      actor = session.user;
      csrf = session.csrf;
      if (method !== "get") check(req.get("x-csrf-token") === csrf, "CSRF", "تعذّر التحقق من رمز الجلسة.", 403);
      if (options.roles) permits(actor, options.roles);
    }
    const id = path.includes(":id") ? uuid.parse(req.params).id : "";
    const body = options.body?.parse(req.body) as Value<B>;
    const query = options.query?.parse(req.query) as Value<Q>;
    // Public handlers do not consume actor; all other handlers follow authenticate above.
    const output = await run({ req, res, actor: actor as Actor, csrf, body, query, id });
    if (!res.headersSent && output !== undefined) res.json(json(output));
  });
}

export function handleError(error: unknown, _req: Request, res: Response, next: (error: unknown) => void) {
  if (res.headersSent) return next(error);
  if (error instanceof z.ZodError) {
    return res.status(422).json({ error: { code: "VALIDATION", message: "راجع القيم المدخلة.", fields: error.issues.map(issue => ({
      path: issue.path.join("."),
      message: issue.code === "too_small" ? "القيمة مطلوبة أو أقل من الحد الأدنى." : "القيمة غير صالحة أو خارج النطاق.",
    })) } });
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") return res.status(409).json({ error: { code: "DUPLICATE", message: "توجد قيمة مطابقة مسجلة بالفعل." } });
    if (error.code === "P2003" || error.code === "P2025") return res.status(409).json({ error: { code: "RELATED_RECORD", message: "راجع السجلات المرتبطة بهذا الإجراء." } });
    if (["P2024", "P2028", "P2034"].includes(error.code)) return res.status(503).json({ error: { code: "RETRY", message: "حاول مرة أخرى بنفس مفتاح الطلب." } });
  }
  if (error && typeof error === "object" && "status" in error && typeof error.status === "number" && error.status < 500 && "code" in error && error instanceof Error) {
    if (error.status === 429) res.set("Retry-After", "900");
    return res.status(error.status).json({ error: { code: error.code, message: error.message } });
  }
  if (error && typeof error === "object" && "status" in error && (error.status === 400 || error.status === 413)) {
    return res.status(error.status).json({ error: { code: "BODY", message: "محتوى الطلب غير صالح أو كبير جداً." } });
  }
  console.error("Request failed", error instanceof Prisma.PrismaClientKnownRequestError ? error.code : error instanceof Error ? error.name : "UnknownError");
  return res.status(500).json({ error: { code: "SERVER", message: "تعذّر إكمال الطلب." } });
}
