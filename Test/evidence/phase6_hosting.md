# Run 2 hosting handoff (2026-10-30)

Owner decision: Vercel Pro remains the host; no Fly.io, R2 or cloud exports. Current account plan, commercial terms, effective function duration/resources, billing and actual deployed headers are **UNVERIFIED**. `vercel.json` requests bom1; finalize/retry request 300 seconds via executorTiming. The owner must verify those effective settings in Vercel before release. No hosting/account/environment deployment was performed.

## Environment names only

Set separately in **Vercel Production** and **Vercel Preview**, using environment-specific values:

- Public browser configuration: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_SENTRY_DSN`.
- Server-only: `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `GEMINI_MODEL`, optional `GEMINI_FALLBACK_MODEL`, `SENTRY_DSN`, `CSP_MODE` (enforced).
- Build-only: `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT`. The auth token must never be NEXT_PUBLIC or supplied to runtime/browser code. Source-map generation/upload is disabled when the token is absent; uploaded maps are removed from public output. Token-present upload success remains UNVERIFIED.
- Vercel system metadata used for event labels: server `VERCEL_ENV`, `VERCEL_GIT_COMMIT_SHA`; browser `NEXT_PUBLIC_VERCEL_ENV`, `NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA`. Verify system-variable exposure in each environment; the schema drops missing/unknown labels. Configure those public metadata names explicitly if system exposure is disabled.
- **Supabase Edge:** existing `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `CLEANUP_SECRET` remain server-only and unchanged. No Sentry Edge variable is required by the current cleanup worker: it has not been instrumented or redeployed. `SENTRY_DSN` would be needed only with the separately deferred Edge alert implementation; never the source-map auth token.

Preview checklist (owner-run): create/select a separate non-production Supabase project; pair that project's public URL/key and server service key; set its Auth Site URL to the intended Preview origin and restrict redirect allowlists; isolate test accounts/media; verify Preview has no Production service/provider credentials; verify Sentry event environment is preview. Review branch-preview callback origins without loosening production auth rules. No variable values were inspected or recorded.

## Header coverage

`next.config.ts` supplies nosniff, strict-origin-when-cross-origin, DENY framing and disabled camera/microphone/geolocation for `/:path*`: declared coverage includes pages, APIs, errors, assets and prefetch. The nonce CSP proxy covers eligible page requests; APIs, static/image/dotted assets and prefetch bypass it. This is a documented CSP coverage limitation, not a claim that every response has CSP. Eligible error pages depend on the actual proxy/hosting path. Existing recovery-specific referrer behavior must remain stronger where defined. HSTS is not duplicated in the app; owner must inspect the HTTPS hosting-layer policy and subdomain implications first. Actual CDN headers/status-specific coverage remain **UNVERIFIED**.

Owner check after an authorized deployment: inspect response headers on a normal page, 404/error page, authenticated and unauthenticated API, static asset and router prefetch. Confirm enforced Content-Security-Policy on intended HTML responses, the four global headers, no unintended report-only mode, and hosting HSTS. Compare Preview and Production without copying any cookies, private URLs or payloads into evidence.

The production-CSP runner now uses an essential-process-variable allowlist, fixed local Auth stub, enforced CSP, disabled Next telemetry and a preload that disables Next env-file loading. It does not inherit NODE_OPTIONS, live opt-ins or real service/monitoring settings. Child processes use the Node executable directly; failure/signal/exit closes the stub and server. This local runner cannot prove deployed headers, TLS, account isolation or email delivery.

## API inventory and body limits

All paths are below `/api`. Existing response/auth contracts are preserved. Limits count actual streamed bytes, independent of Content-Length. No audio/video proxy is added.

- `projects`: GET no body read; POST small JSON, existing 4 KiB bound.
- `projects/[projectId]`: PATCH rename and DELETE revision JSON, existing 4 KiB bound; Delete behavior unchanged.
- `projects/[projectId]/duplicate`: POST optional empty JSON, existing 4 KiB bound.
- `projects/[projectId]/document`: GET no body read; PUT document JSON retains 2,097,152 + 16,384 bytes envelope bound.
- `projects/[projectId]/deletion`: GET no body read.
- `caption-presets`: GET no body read; POST preset JSON now streamed 16 KiB, invalid/oversize retains 400 PRESET_INVALID.
- `caption-presets/[presetId]`: PATCH name JSON now streamed 16 KiB, invalid/oversize retains 400 PRESET_NAME_INVALID; DELETE ignores body and does not parse/allocate it.
- `caption-presets/[presetId]/duplicate`: POST does not read/allocate a body.
- `transcription/reservations`: POST JSON now streamed 16 KiB; malformed/oversize retains 400 INVALID_JSON; invalid contract remains 422. Authentication occurs before parsing.
- `transcription/jobs/[jobId]`: GET no body read.
- `transcription/jobs/[jobId]/finalize`, `/retry`, `/cancel`: POST expects empty/whitespace body; streamed 16 KiB bound returns existing 422 INVALID_REQUEST on excess/unreadable/nonempty input.
- `transcription/projects/[projectId]/latest-job`: GET no body read.
- `transcribe/executor`: POST remains disabled, 403 production/410 otherwise, never reads or proxies a body.

No request-limit event is emitted per rejected request. Existing five new reservation keys per minute, one-active-job/global gate, nullable daily quotas, retention barriers and media admission are untouched. Hosting ingress/body buffering before application code is outside the local streamed-bound proof. Final 5G origin/session/timeout/concurrency checks remain owner-deferred until after Phase 6 and both add-ons.

## Run 3 own-key add-on: environment names and enablement

Additional **server-only Vercel Production and Preview** names: `PROVIDER_KEY_ENCRYPTION_KEY`, `OWN_KEY_ENABLED`. Set each environment separately. The owner must securely generate a different random 32-byte base64 encryption key for each environment; no value was generated, inspected or recorded here. Never expose either name through NEXT_PUBLIC configuration. The feature defaults off; only the exact flag value `true` enables it. No additional Supabase Edge variable is required. Existing shared-provider and monitoring variable names above remain unchanged.

The migration and rollback are drafts, not applied. Owner order: review the additive migration and rollback; validate them on an isolated database with two accounts and service/client roles; apply only after separate authorization; generate and store the environment-specific encryption secret securely; deploy with the flag off; verify disabled operation against the intended schema; then explicitly enable the flag and perform live own/shared, removal, rejection, no-fallback and monitoring checks. No deployment or flag change was performed here. Preserve the encryption secret: loss prevents decryption. The stored version is preparation for future rotation, not an implemented multi-version rotation facility.

The settings route is `/api/settings/provider-key`: authenticated GET reads status only; PUT reads streamed JSON capped at 16 KiB after the same-origin check and validates before encrypting; DELETE removes the verified account's record. Responses are no-store and never return the credential. Mutations have a best-effort process-local five-per-minute account limit, not a distributed hard guarantee. Disabled requests return unavailable without reading provider-key storage. The UI is hidden while disabled. Account deletion cascade and live RLS denial remain database-runtime checks, not established by static SQL tests.
