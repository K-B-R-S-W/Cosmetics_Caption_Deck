import { createHash, timingSafeEqual } from "node:crypto";
import { runProjectCleanup } from "@/lib/projects/projectCleanup";

/** Vercel Cron calls this daily with `Authorization: Bearer $CRON_SECRET`. */
export function authorized(header: string | null, secret: string | undefined): boolean {
  if (!secret || secret.length < 16 || !header?.startsWith("Bearer ")) return false;
  const a = createHash("sha256").update(header.slice(7)).digest();
  const b = createHash("sha256").update(secret).digest();
  return timingSafeEqual(a, b);
}

export function createCleanupGet(run = runProjectCleanup, secret = () => process.env.CRON_SECRET) {
  return async (request: Request) => {
    if (!authorized(request.headers.get("authorization"), secret()))
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    try {
      const report = await run();
      console.info("project-cleanup", JSON.stringify({ ...report, expired: report.expired.length }));
      return Response.json(report, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      console.error("project-cleanup failed", error instanceof Error ? error.message : "unknown");
      return Response.json({ error: "Cleanup failed" }, { status: 500 });
    }
  };
}
export const GET = createCleanupGet();
export const dynamic = "force-dynamic";
