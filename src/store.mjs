import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";

export function createJsonStore(filePath) {
  let queue = Promise.resolve();

  async function read() {
    try {
      const value = JSON.parse(await readFile(filePath, "utf8"));
      if (!Array.isArray(value)) throw new TypeError(`store at ${filePath} must contain a JSON array`);
      return value;
    } catch (error) {
      if (error.code === "ENOENT") return [];
      throw error;
    }
  }

  async function write(records) {
    await mkdir(path.dirname(filePath), { recursive: true });
    const temporaryPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
    await writeFile(temporaryPath, JSON.stringify(records, null, 2), "utf8");
    await rename(temporaryPath, filePath);
  }

  return {
    async load() {
      await queue;
      return read();
    },
    transact(operation) {
      const task = queue.then(async () => {
        const records = await read();
        const result = await operation(records);
        await write(records);
        return result;
      });
      queue = task.then(() => undefined, () => undefined);
      return task;
    }
  };
}
