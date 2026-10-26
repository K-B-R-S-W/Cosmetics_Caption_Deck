// The development spike bypassed the authenticated lifecycle and its accounting.
// Keep the URL closed so it cannot bypass cancellation or global capacity.
export const maxDuration = 300;
export const dynamic = "force-dynamic";
export async function POST(request?: Request) {
  void request;
  return Response.json({ errorCode: "SPIKE_EXECUTOR_DISABLED", error: "Use the authenticated transcription flow." }, { status: process.env.VERCEL_ENV === "production" ? 403 : 410, headers: { "Cache-Control": "no-store" } });
}
