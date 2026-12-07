// Fails if tracked files, git history or a built browser bundle contain likely secrets.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const patterns = [
  ["private key block", /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ["Solana keypair array", /\[\s*(?:\d{1,3}\s*,\s*){63}\d{1,3}\s*\]/],
  ["AWS access key", /\bAKIA[0-9A-Z]{16}\b/],
  ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{36,}\b/],
  ["Slack or Discord token", /\bxox[baprs]-[A-Za-z0-9-]{10,}|discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]{30,}/],
  ["RPC credential in URL", /https:\/\/[^\s"'`]*(?:api[-_]?key|apikey|token)=[A-Za-z0-9-]{16,}/i],
  ["Postgres URL with a real host", /postgres(?:ql)?:\/\/[^:\s]+:[^@\s]+@(?!localhost|127\.0\.0\.1)[^\s"'`]+/],
];
// Fixture-only values that look like secrets by construction.
const allowed = [/\.env\.example$/, /pnpm-lock\.yaml$/];

const findings = [];
const check = (label, text) => {
  for (const [name, pattern] of patterns) if (pattern.test(text)) findings.push(`${label}: ${name}`);
};

const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });

for (const file of git("ls-files", "--cached", "--others", "--exclude-standard").split("\n").filter(Boolean)) {
  if (allowed.some((a) => a.test(file))) continue;
  const full = path.join(root, file);
  if (!fs.existsSync(full) || fs.statSync(full).size > 2_000_000) continue;
  if (/\.env(\..*)?$/.test(file) && !file.endsWith(".env.example")) findings.push(`${file}: environment file is not ignored`);
  check(file, fs.readFileSync(full, "utf8"));
}

try {
  check("git history", git("log", "--all", "-p", "--no-color", "--", ".", ":(exclude)pnpm-lock.yaml"));
} catch {
  // A repository without commits has no history to scan.
}

const bundle = path.join(root, "apps/web/.next/static");
if (fs.existsSync(bundle)) {
  for (const file of fs.readdirSync(bundle, { recursive: true })) {
    const full = path.join(bundle, String(file));
    if (fs.statSync(full).isFile() && full.endsWith(".js")) {
      const text = fs.readFileSync(full, "utf8");
      check(`browser bundle ${file}`, text);
      for (const name of ["SESSION_SECRET", "ENCRYPTION_KEY", "KEEPER_KEYPAIR", "DATABASE_URL", "STORAGE_SECRET_KEY"]) {
        if (text.includes(name)) findings.push(`browser bundle ${file}: references ${name}`);
      }
    }
  }
}

if (findings.length) {
  console.error(`Secret scan failed:\n${[...new Set(findings)].join("\n")}`);
  process.exit(1);
}
console.log("Secret scan passed: tracked files, history and browser bundle.");
