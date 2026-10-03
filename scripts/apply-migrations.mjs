import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) {
    return;
  }
  const content = fs.readFileSync(envPath, "utf-8");
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (val.startsWith('"') && val.endsWith('"')) {
      val = val.slice(1, -1);
    } else if (val.startsWith("'") && val.endsWith("'")) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

function redactDbUrl(url) {
  if (!url) return "";
  try {
    const parsed = new URL(url);
    if (parsed.password) {
      parsed.password = "********";
    }
    return parsed.toString();
  } catch {
    return url.replace(/(:)([^@/]+)(@)/, "$1********$3");
  }
}

function getCandidateUrls(rawUrl) {
  const urls = [rawUrl];
  try {
    const parsed = new URL(rawUrl);
    const hostParts = parsed.hostname.split(".");
    if (hostParts.length === 4 && hostParts[0] === "db" && hostParts[2] === "supabase" && hostParts[3] === "co") {
      const projectRef = hostParts[1];
      const poolerHosts = [
        "aws-0-ap-south-1.pooler.supabase.com",
        "aws-0-ap-southeast-1.pooler.supabase.com"
      ];
      for (const poolerHost of poolerHosts) {
        for (const port of ["6543", "5432"]) {
          const poolerUrl = new URL(rawUrl);
          poolerUrl.hostname = poolerHost;
          poolerUrl.port = port;
          if (poolerUrl.username === "postgres") {
            poolerUrl.username = `postgres.${projectRef}`;
          }
          urls.push(poolerUrl.toString());
        }
      }
    }
  } catch {
    // Ignore URL parse error
  }
  return urls;
}

loadEnvLocal();

const rawDbUrl = process.env.DATABASE_URL;

if (!rawDbUrl) {
  console.error("DATABASE_URL is not set in .env.local.");
  process.exit(1);
}

const candidateUrls = getCandidateUrls(rawDbUrl);
let succeeded = false;

for (let i = 0; i < candidateUrls.length; i++) {
  const currentUrl = candidateUrls[i];
  const safeUrl = redactDbUrl(currentUrl);

  try {
    console.log(`Applying migrations via pinned Supabase CLI (${i + 1}/${candidateUrls.length}): ${safeUrl}...`);
    execSync(`npx --no-install supabase db push --db-url "${currentUrl}"`, {
      stdio: ["pipe", "pipe", "pipe"],
      shell: true,
    });
    console.log("Migration applied successfully!");
    succeeded = true;
    break;
  } catch (err) {
    const sanitizedStderr = err.stderr ? err.stderr.toString().replaceAll(currentUrl, safeUrl) : "";
    const sanitizedStdout = err.stdout ? err.stdout.toString().replaceAll(currentUrl, safeUrl) : "";
    if (sanitizedStdout.includes("ENOTFOUND") || sanitizedStderr.includes("ENOTFOUND")) {
      console.log(`Endpoint ${safeUrl} not reachable via IPv4, trying next candidate...`);
      continue;
    }
    console.error("Migration failed:");
    if (sanitizedStderr) console.error("STDERR:", sanitizedStderr);
    if (sanitizedStdout) console.error("STDOUT:", sanitizedStdout);
    process.exit(1);
  }
}

if (!succeeded) {
  console.error("Failed to connect to any candidate database endpoint.");
  process.exit(1);
}
