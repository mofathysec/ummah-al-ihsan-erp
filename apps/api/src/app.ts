import { readFileSync } from "node:fs";
import express from "express";
import helmet from "helmet";
import { config } from "./config.js";
import { db } from "./db.js";
import { contract, handleError, route } from "./http.js";
import { approvalRoutes } from "./modules/approvals/routes.js";
import { progressRoutes } from "./modules/projects/progress.js";
import { serviceCatalogRoutes } from "./modules/cases/catalog.js";
import { caseRoutes } from "./modules/cases/routes.js";
import { caseReportRoutes } from "./modules/cases/report.js";
import { documentRoutes } from "./modules/documents/routes.js";
import { financeRoutes } from "./modules/finance/routes.js";
import { fundraisingRoutes } from "./modules/fundraising/routes.js";
import { hrRoutes } from "./modules/hr/routes.js";
import { identityRoutes } from "./modules/identity/routes.js";
import { operationsRoutes } from "./modules/operations/routes.js";
import { organizationRoutes } from "./modules/organization/routes.js";
import { projectRoutes } from "./modules/projects/routes.js";
import { reportingRoutes } from "./modules/reporting/routes.js";

const organization: { name: string } = JSON.parse(readFileSync(new URL("../../../organization.json", import.meta.url), "utf8"));

export function openApi() {
  return {
    openapi: "3.1.0", info: { title: organization.name, version: "1.0.0" }, servers: [{ url: "/api/v1" }],
    components: {
      securitySchemes: {
        session: { type: "apiKey", in: "cookie", name: "__Host-ihsan", description: "Development cookie: ihsan-session" },
        mobileSession: { type: "http", scheme: "bearer" },
      },
      schemas: {
        Money: { type: "string", pattern: "^-?[0-9]+\\.[0-9]{2}$", example: "5500.00" },
        Error: { type: "object", required: ["error"], properties: { error: {
          type: "object", required: ["code", "message"], properties: {
            code: { type: "string" }, message: { type: "string" }, fields: { type: "array", items: {
              type: "object", properties: { path: { type: "string" }, message: { type: "string" } },
            } },
          },
        } } },
      },
    },
    paths: contract,
  };
}

export function registerRoutes(router: express.Router) {
  route(router, "get", "/health", { public: true, tags: ["Service"], summary: "Database readiness" }, async () => {
    await db.$queryRaw`SELECT 1`;
    return { status: "ready" };
  });
  route(router, "get", "/openapi.json", { public: true, tags: ["Service"], summary: "OpenAPI contract" }, openApi);
  identityRoutes(router);
  organizationRoutes(router);
  projectRoutes(router);
  approvalRoutes(router);
  fundraisingRoutes(router);
  operationsRoutes(router);
  financeRoutes(router);
  hrRoutes(router);
  caseRoutes(router);
  progressRoutes(router);
  serviceCatalogRoutes(router);
  caseReportRoutes(router);
  documentRoutes(router);
  reportingRoutes(router);
}

export function createApp() {
  const settings = config();
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", settings.trustProxy);
  app.use(helmet({ strictTransportSecurity: settings.production }));
  app.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
  app.use(express.json({ limit: "128kb" }));
  const router = express.Router();
  registerRoutes(router);
  app.use("/api/v1", router);
  app.use((_req, res) => res.status(404).json({ error: { code: "NOT_FOUND", message: "المسار غير متاح." } }));
  app.use(handleError);
  return app;
}
