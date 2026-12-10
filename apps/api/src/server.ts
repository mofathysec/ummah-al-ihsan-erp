import { createApp } from "./app.js";
import { config } from "./config.js";
import { db } from "./db.js";

const settings = config();
const server = createApp().listen(settings.port, settings.host, () => {
  console.log("Express ready on port " + settings.port);
});
server.on("error", error => {
  console.error("API startup failed:", (error as NodeJS.ErrnoException).code ?? error.name);
  process.exitCode = 1;
  void db.$disconnect();
});
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => {
  server.close(() => { void db.$disconnect(); });
});
