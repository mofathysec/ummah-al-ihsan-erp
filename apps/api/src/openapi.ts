import { writeFile } from "node:fs/promises";
import { Router } from "express";
import { openApi, registerRoutes } from "./app.js";

registerRoutes(Router());
await writeFile(new URL("../../../docs/openapi.json", import.meta.url), JSON.stringify(openApi(), null, 2) + "\n");
