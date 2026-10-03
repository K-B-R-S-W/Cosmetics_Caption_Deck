import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf-8");
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1);
    else if (val.startsWith("'") && val.endsWith("'")) val = val.slice(1, -1);
    if (!process.env[key]) process.env[key] = val;
  }
}

function redactSecrets(text, secret) {
  if (!text) return "";
  let sanitized = text.replace(
    /(postgres(?:\.[a-z0-9_-]+)?:)([^@/\s"']+)(@)/gi,
    "$1********$3"
  );
  if (secret && secret.length > 3) {
    sanitized = sanitized.replaceAll(secret, "********");
    sanitized = sanitized.replaceAll(encodeURIComponent(secret), "********");
  }
  return sanitized;
}

function extractPassword(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.password || "";
  } catch {
    return "";
  }
}

function getCandidateUrls(rawUrl) {
  const urls = [rawUrl];
  try {
    const parsed = new URL(rawUrl);
    const hostParts = parsed.hostname.split(".");
    // If user provided direct db.<ref>.supabase.co, also provide the project's confirmed pooler as IPv4 fallback
    if (hostParts.length === 4 && hostParts[0] === "db" && hostParts[2] === "supabase" && hostParts[3] === "co") {
      const projectRef = hostParts[1];
      const poolerUrl = new URL(rawUrl);
      poolerUrl.hostname = "aws-0-ap-south-1.pooler.supabase.com";
      poolerUrl.port = "6543";
      if (poolerUrl.username === "postgres") {
        poolerUrl.username = `postgres.${projectRef}`;
      }
      urls.push(poolerUrl.toString());
    }
  } catch {
    // Ignore parse error
  }
  return urls;
}

loadEnvLocal();

const rawDbUrl = process.env.DATABASE_URL;

if (!rawDbUrl) {
  console.error("DATABASE_URL is not set in .env.local.");
  process.exit(1);
}

const dbPassword = extractPassword(rawDbUrl);
const candidateUrls = getCandidateUrls(rawDbUrl);
const supabaseJs = path.resolve(process.cwd(), "node_modules", "supabase", "dist", "supabase.js");

if (!fs.existsSync(supabaseJs)) {
  console.error("Pinned Supabase CLI not found in node_modules. Please run npm install.");
  process.exit(1);
}

let succeeded = false;

for (let i = 0; i < candidateUrls.length; i++) {
  const currentUrl = candidateUrls[i];
  const safeUrl = redactSecrets(currentUrl, dbPassword);

  try {
    console.log(`Applying migrations via pinned Supabase CLI (${i + 1}/${candidateUrls.length}): ${safeUrl}...`);
    execFileSync(
      process.execPath,
      [supabaseJs, "db", "push", "--db-url", currentUrl],
      {
        stdio: ["pipe", "pipe", "pipe"],
      }
    );
    console.log("Migration applied successfully!");
    succeeded = true;
    break;
  } catch (err) {
    const rawStderr = err.stderr ? err.stderr.toString() : "";
    const rawStdout = err.stdout ? err.stdout.toString() : "";
    const sanitizedStderr = redactSecrets(rawStderr, dbPassword);
    const sanitizedStdout = redactSecrets(rawStdout, dbPassword);

    if (rawStderr.includes("ENOTFOUND") || rawStdout.includes("ENOTFOUND")) {
      console.log(`Endpoint ${safeUrl} not reachable via IPv4, trying pooler connection...`);
      continue;
    }

    console.error("Migration failed:");
    if (sanitizedStderr) console.error("STDERR:", sanitizedStderr);
    if (sanitizedStdout) console.error("STDOUT:", sanitizedStdout);
    process.exit(1);
  }
}

if (!succeeded) {
  console.error("Failed to connect to database endpoint.");
  process.exit(1);
}
