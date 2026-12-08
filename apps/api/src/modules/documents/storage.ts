import { createReadStream } from "node:fs";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";

export interface PrivateStorage {
  put(data: Buffer): Promise<string>;
  remove(id: string): Promise<void>;
  open(id: string): NodeJS.ReadableStream;
}

export function localStorage(directory: string): PrivateStorage {
  const root = resolve(directory);
  if (!isAbsolute(directory) || root.split("/").includes("public")) {
    throw new Error("UPLOAD_DIR must be an absolute private directory outside the web root.");
  }
  return {
    async put(data) {
      await mkdir(root, { mode: 0o700, recursive: true });
      const id = randomUUID();
      await writeFile(join(root, id), data, { mode: 0o600, flag: "wx" });
      return id;
    },
    remove: id => unlink(join(root, id)),
    open: id => createReadStream(join(root, id)),
  };
}
