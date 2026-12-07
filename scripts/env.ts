import fs from "node:fs";
import path from "node:path";

/** Load the root .env without overriding variables already set. */
export function loadDotEnv(file = path.resolve(__dirname, "../.env")): void {
  if (fs.existsSync(file)) process.loadEnvFile(file);
}
