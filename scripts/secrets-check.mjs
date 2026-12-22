// Fails if staged changes contain anything that looks like a credential.
// Run before committing: `pnpm secrets:check` (also wired as a git pre-commit hook by `pnpm hooks:install`).
// `pnpm secrets:check --all` checks every file in the repository instead, as CI does.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const patterns = [
  [/sb_secret_[A-Za-z0-9_-]{10,}/, "Supabase secret key"],
  [/sb_publishable_[A-Za-z0-9_-]{10,}/, "Supabase publishable key (keep in env files)"],
  [/sk-or-v1-[A-Za-z0-9]{20,}/, "OpenRouter API key"],
  [/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/, "JWT"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "private key"],
  [/(APP_MASTER_KEY|APP_BLIND_INDEX_KEY|CRON_SECRET|SUPABASE_DB_PASSWORD|TURNSTILE_SECRET_KEY)=(?!1x0{4})[^\s]{8,}/, "secret env value"],
];

const all = process.argv.includes("--all");
const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
const skipped = "pnpm-lock.yaml";

/** Lines to check, each with where it is. */
function* lines() {
  if (!all) {
    const diff = git("diff", "--cached", "-U0", "--no-color", "--", ".", `:(exclude)${skipped}`);
    for (const line of diff.split("\n")) if (line.startsWith("+") && !line.startsWith("+++")) yield ["staged", line];
    return;
  }
  for (const file of git("ls-files", "-z").split("\0").filter((f) => f && f !== skipped)) {
    const text = readFileSync(file);
    if (text.includes(0)) continue; // an image or other binary file
    for (const [i, line] of text.toString("utf8").split("\n").entries()) yield [`${file}:${i + 1}`, line];
  }
}

const hits = [];
for (const [where, line] of lines()) {
  // CI logs are public, so in a full check say where it is, not what it is.
  for (const [re, label] of patterns) if (re.test(line)) hits.push(all ? `${label}: ${where}` : `${label}: ${line.slice(0, 80)}…`);
}

if (hits.length) {
  console.error(`Possible secrets in ${all ? "the repository" : "staged changes"}:\n` + hits.map((h) => `  • ${h}`).join("\n"));
  process.exit(1);
}
console.log("secrets:check passed");
