import { promises as fs } from "fs";
import os from "os";
import path from "path";

/**
 * Survey answers live outside both repositories: a redeploy replaces the app
 * directory, and anything inside the repo could get committed by the admin
 * panel. admin/server/src/anketaStore.js must resolve the same folder.
 */
export function anketaDataDir(): string {
  return path.resolve(process.env.ANKETA_DATA_DIR || path.join(os.homedir(), "albatros-data"));
}

// Append only: the site is the single writer, the admin panel never rewrites it.
export async function appendAnswer(line: string): Promise<void> {
  const dir = anketaDataDir();
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  await fs.appendFile(path.join(dir, "anketa-answers.jsonl"), line + "\n", { flag: "a", mode: 0o600 });
}
