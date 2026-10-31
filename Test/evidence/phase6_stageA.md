# Phase 6, Stage 6A, Part 1: production export and deployment audit and plan

2026-10-29, Asia/Colombo. Documentation-only repository audit; proposals below are not implemented or approved. Initial `git status --short`: empty (clean). Write/commit allowlist: **Test/evidence/phase6_stageA.md only**. AGENTS.md and CLAUDE.md were read; CLAUDE.md delegates to AGENTS.md (`AGENTS.md:1-9`; `CLAUDE.md:1`). No application code is authored, so no Next.js API change is proposed in this part.

## Authority and evidence boundaries

- Phase 6 scope is export reliability/verification and production deployment; Definition of done requires production implementation, executed checks, preview/export comparison, Unicode and secret boundaries (`Test/implementation_plan.md:725-735,837-853`). This audit does not close Phase 6.
- Owner-supplied context: Phases 0-5 are built; production is https://cosmetics-caption-deck.vercel.app on Vercel; Gemini currently uses a free plan. Hosted state, deployment revision and account settings are **UNVERIFIED** in this audit. Repository region is bom1 (`vercel.json:1`). No transcription-quota redesign is proposed.
- Owner instruction for this part supersedes older gate scheduling: live concurrency, the 5G race matrix, actual Cron timing and desktop/mobile pre-release smoke are deferred until after Phase 6, the own-key add-on and font import. These are dependencies to preserve, not stages to execute or design here. Earlier gate descriptions remain evidence of obligations, not permission to run them (`Test/evidence/phase5_stageA.md:194-195`; `Test/evidence/phase4_stageA.md:248-263`; `Test/implementation_plan.md:735`).
- Source citations below are repository-relative, with inclusive line ranges. Negative findings describe the cited implementation paths, not a proof of every possible hosted integration. Historical reports are identified as such; no prior test result was rerun. External plan terms, browser-version support, performance, real delivery and deployment configuration are **UNVERIFIED**. No external documentation/browser/account lookup was performed under this repository-only audit.

## 1. Export today

### Pipeline and output

1. Editor export requires an attached ready video, resolved timing outliers and caption-text limits; it supplies the current renderer captions/style, selected options, AbortSignal and progress callback (`components/editor/EditorClient.tsx:683-707`).
2. Export waits for bundled/rendering fonts, creates a Mediabunny Input over the local File via BlobSource, reads primary tracks/duration/display size/rotation and computes target dimensions (`lib/export/mediabunnyExporter.ts:79-113`). It creates three HTML 2D canvases; the variable named offscreenCanvas is an HTML canvas, not an OffscreenCanvas API requirement (`lib/export/mediabunnyExporter.ts:115-134`).
3. Output is MP4, AVC/H.264 at the selected bitrate, with a rotation-bearing video track and encoded source audio packets passed through without audio re-encoding (`lib/export/mediabunnyExporter.ts:136-188`). Exporter itself accepts the detected MP4 audio codec; it does not assert AAC specifically. Normal source admission requires AVC and a decodable audio codec accepted by MP4, rather than an AAC-only predicate (`lib/media/sourceProbe.ts:69-100,155-168`). H.264/AAC is the documented fixture/product path, not a runtime AAC guarantee for every admitted source (`Test/evidence/export_options.md:9-27,31-33`).
4. Audio is copied first. Each decoded video sample is drawn, passed to shared paintFrame at its original timestamp, transformed for rotation and encoded using its original timestamp/duration; samples are closed after adding. The result is finalized in BufferTarget and wrapped in a Blob (`lib/export/mediabunnyExporter.ts:176-245,262-283,286-315`). No full sequence of decoded frames is deliberately retained by this loop; decoder/encoder queues and browser overhead are **UNVERIFIED**.
5. Options are Original/1080p/720p and High/Medium/Low; the shorter side defines resolution, no upscale is applied, dimensions are even, bitrate scales by pixel area, and Original/High is the default (`lib/export/exportOptions.ts:1-35,38-75`). Settings persistence and estimates are implemented; the estimate uses 192 kbps audio, not measured copied-audio size (`lib/export/exportOptions.ts:78-109`; `Test/evidence/export_options.md:17-21`).
6. Editor creates an object URL, clicks an anchor download and immediately revokes the URL. It declares export finished after that request, without a filesystem/save acknowledgement (`components/editor/EditorClient.tsx:708-730`). Download completion on real devices is **UNVERIFIED**.

### Four-minute memory model (estimate, not measurement)

The following is arithmetic derived from the configured bitrates, 192 kbps estimated audio allowance, BufferTarget/Blob output, and three canvas allocations; it is **not observed peak RAM** (`lib/export/exportOptions.ts:30-36,70-87`; `lib/export/mediabunnyExporter.ts:115-147,262-283`). Decimal MB values:

| Output for 240 seconds | High | Medium | Low |
|---|---:|---:|---:|
| 1080 x 1920, estimated encoded file | 365.76 MB | 245.76 MB | 125.76 MB |
| 720 x 1280, estimated encoded file | 165.76 MB | 112.43 MB | 59.09 MB |

Assuming four bytes per pixel solely for a planning model, three 1080 x 1920 canvas surfaces represent about 24.88 MB, or 11.06 MB at 720 x 1280. A 3840 x 2160 Original/High output estimates 1,445.76 MB encoded plus 99.53 MB for those three surfaces. These figures exclude source File backing, decoded samples, codec queues, GPU copies, fonts, preview/waveform allocations, muxing growth/copies and Blob backing. Buffer-to-Blob sharing/copying and actual encoder bitrate are **UNVERIFIED**; do not sum these into a claimed measured peak. Four-minute duration does not bound resolution or output RAM; the exporter sizes surfaces from the source and buffers the entire encoded output (`lib/export/mediabunnyExporter.ts:105-147,262-283`). The prior real integration fixture was only 18.368 seconds on desktop Chromium, and real-device memory/thermal checks remain pending in that evidence (`Test/evidence/export_options.md:29-49,70-77`).

### Lifecycle, failures and controls

| Situation/control | Implemented behavior and gap |
|---|---|
| Progress | Preparing text, then sample-timestamp percent and speed, with frame/fps callback data. No distinct font/audio/finalization/verification/download progress; clock starts after output.start and audio copy yields no percentage (`components/editor/EditorClient.tsx:694-705`; `lib/export/mediabunnyExporter.ts:171-188,233-245`). |
| Cancel | Visible Cancel button aborts the controller; packet and video loops check it. Cancellation closes the current sample and best-effort cancels unfinalized output (`components/editor/TopBar.tsx:292-306`; `components/editor/EditorClient.tsx:762-764`; `lib/export/mediabunnyExporter.ts:180-181,208-212,247-259`). Not checked before/during font load, setup or finalize, nor after export returns before download; prompt cancellation in those windows is absent (`lib/export/mediabunnyExporter.ts:79-171,244-283`; `components/editor/EditorClient.tsx:697-713`). |
| Failure/retry | Missing track, canvas failure, audio preservation failure and empty buffer throw. Editor shows a generic safe error or cancellation warning and restores export controls; another export starts from scratch. No checkpoint/resume, automatic resolution downgrade or structured diagnosis (`lib/export/mediabunnyExporter.ts:47-57,95-98,115-134,197-204,262-265`; `components/editor/EditorClient.tsx:732-764`; `components/editor/TopBar.tsx:308-316`). |
| Cleanup | finally closes CanvasSource and cancels unfinalized output, but setup/output.start precede try/finally; input.dispose and per-sample try/finally are absent in this exporter. An exception between sample draw/add/close can bypass sample.close (`lib/export/mediabunnyExporter.ts:90-171,176-260`). |
| Download retry | MISSING: result Blob is local to one invocation, URL is immediately revoked, no retained artifact/re-download action or download acknowledgement exists (`components/editor/EditorClient.tsx:696-743`). Re-export is possible but recomputes the video. |
| Tab close/navigation | Export runs in the page, with local controller/state and no durable export job/checkpoint. No export-specific unload/lifecycle handler is present in this path. Browser termination loses in-flight export/artifact; any actual unload warning or OS behavior is **UNVERIFIED** (`components/editor/EditorClient.tsx:680-764`; `lib/export/mediabunnyExporter.ts:70-93,208-283`). Project-save protection is not an export continuation guarantee. |
| Background tab | No visibility policy, wake lock, timeout, pause/resume or background execution guarantee in the export path. Throttling, suspension, thermal effects and background completion are **UNVERIFIED**, not established by timestamp-driven progress (`lib/export/mediabunnyExporter.ts:171-245`; `components/editor/EditorClient.tsx:680-764`). |
| Low memory | No memory admission budget or streaming output target here. Catchable errors reach generic notice; a browser/OS kill need not execute catch/finally. Actual failure thresholds are **UNVERIFIED** (`lib/export/mediabunnyExporter.ts:115-147,247-283`; `components/editor/EditorClient.tsx:732-743`). |
| Unsupported codec | Source probe gives conversion/decode messages and rejects HEVC; inspection exceptions become SOURCE_UNREADABLE. Export audio loss fails closed; encoder failures reach generic export error. No app-level output-encoder capability UX is implemented (`lib/media/sourceProbe.ts:43-100,169-173`; `lib/export/mediabunnyExporter.ts:144-167,197-204`; `components/editor/EditorClient.tsx:732-738`). |

## 2. Output verification

Runtime configures AVC, rotation, dimensions and timestamps and counts copied packets, but does not reopen the final Blob to verify its actual tracks/metadata/timing. Returned duration/size/rotation describe input/calculated settings, not measured output (`lib/export/mediabunnyExporter.ts:105-113,144-149,200-204,230-245,270-283`). Audio packet count/warning is a runtime fail-closed check, not decoded audio fidelity verification (`lib/export/mediabunnyExporter.ts:47-57,197-204`).

Existing browser test source reopens downloaded output and asserts AVC, AAC, dimensions, rotation, duration delta <0.1s and average packet-rate delta <0.2; it also checks playability. Average packet rate is not full per-frame/VFR timing proof (`tests/export-options.spec.ts:90-143`). Separate authored proof tests cover cancel/second export, audio, container atoms and rendered frames; prior evidence reports local runs, not current executions (`tests/export-proof.spec.ts:25-62,213-227`; `Test/evidence/export_options.md:51-68`). Nonzero rotation still has pending owner playback evidence (`Test/evidence/export_options.md:74-77`).

**Proposed runtime self-check, not built:** after finalize, demux the same Blob with Mediabunny; require readable MP4, one expected video track, AVC codec, selected coded/display dimensions and expected rotation. Compare actual duration with the source, initially allowing max(0.1s, one source frame duration), with explicit fixture validation before adopting the tolerance. Require expected audio presence/codec and nonzero packets; define the AAC-only admission decision below. Compare first/last timestamps and sampled or fully scanned packet cadence to source timing, handling VFR rather than imposing constant fps. Metadata checks cannot prove correct glyphs, orientation in every player, audible fidelity or absence of decode corruption. Full timing scans have cost; bound memory/time, expose Verifying, permit cancellation, dispose Input and retain only a successfully verified artifact. Existing test tolerance is evidence for an initial proposal, not universal acceptance (`tests/export-options.spec.ts:106-119`; current unverified return path: `lib/export/mediabunnyExporter.ts:262-283`).

## 3. Device/browser/API support

- Core export uses browser File/Blob, object URLs/anchor download, HTML Canvas 2D, local font readiness, AbortController and Mediabunny video decode/encode. The installed library probes VideoDecoder and VideoEncoder support/configuration and throws when no encoder is available; app code does not provide a software export fallback (`lib/export/mediabunnyExporter.ts:79-171,206-240`; `components/editor/EditorClient.tsx:690-713`; `node_modules/mediabunny/src/decode.ts:154-161`; `node_modules/mediabunny/src/media-source.ts:690-750`). WebCodecs video frames/codec support are therefore required for this path; not all devices with API names can encode the requested AVC dimensions.
- Audio is packet passthrough: AudioEncoder is not required by the export loop. Normal editor admission separately asks whether audio can decode, so audio decoding support affects source acceptance (`lib/export/mediabunnyExporter.ts:151-188`; `lib/media/sourceProbe.ts:146-168`).
- File System Access is optional for persistent source reconnection, not needed to produce this Blob/download. Picker returns unsupported when showOpenFilePicker is absent; manual file selection remains a separate recovery path (`lib/media/sourceHandleStore.ts:153-174`; `Test/evidence/phase5_stageE.md:412-416`; `components/editor/EditorClient.tsx:697-713`). No showSaveFilePicker or disk-streaming sink is used in the export path. OffscreenCanvas, SharedArrayBuffer and cross-origin isolation are not requirements in the cited canvas/BufferTarget path (`lib/export/mediabunnyExporter.ts:115-147`).
- Safari desktop: **UNVERIFIED** browser versions, AVC configuration support, downloads and foreground/background reliability. iOS Safari: **UNVERIFIED**, including suspension and memory termination. Android Chrome: **UNVERIFIED**, including AVC hardware support, thermal/memory limits and save behavior. Desktop Chromium has historical short-fixture evidence only; no platform-wide support claim is justified (`Test/evidence/export_options.md:29-49,70-77`). Do not infer iOS support from desktop Safari or Android support from desktop Chromium.
- Where source decoding is missing the user gets probe/conversion or unreadable-source feedback; where output encoding fails the user gets the generic export failure and may try again. A visible compatibility preflight and actionable lower-resolution/device advice are proposed, not implemented (`lib/media/sourceProbe.ts:78-100,169-173`; `components/editor/EditorClient.tsx:732-738`).

## 4. Section 11 item-by-item status

DONE means implemented within the narrow named scope, not hosted acceptance. PARTIAL means code/evidence exists but material reliability, configuration or proof is missing. MISSING means the requested capability/proof is absent from the audited path. Requirements: `Test/implementation_plan.md:727-735`.

| Item | Status | Evidence and qualification |
|---|---|---|
| Client-side Mediabunny first export path | DONE | Existing pipeline; four-minute acceptance remains UNVERIFIED (`lib/export/mediabunnyExporter.ts:70-283`; `Test/evidence/export_options.md:74-77`). |
| Worker migration if acceptance fails | PARTIAL | Conditional plan only; no decision warranted without device evidence (`Test/implementation_plan.md:727-728`; `Test/evidence/export_options.md:74-77`). |
| Export progress | PARTIAL | Percentage/speed shown; setup/audio/finalize lack stage progress (`components/editor/EditorClient.tsx:694-705`; `lib/export/mediabunnyExporter.ts:171-245`). |
| Cancellation | PARTIAL | UI/signal and loop checks; setup/finalize gaps (`components/editor/EditorClient.tsx:690-707,762-764`; `lib/export/mediabunnyExporter.ts:79-171,180-181,208-259`). |
| Failure recovery | PARTIAL | Generic failure, state reset and full manual rerun; no resumable job or typed recovery (`components/editor/EditorClient.tsx:732-759`). |
| Download retry | MISSING | One-shot anchor, immediate URL revoke, no artifact state (`components/editor/EditorClient.tsx:708-743`). |
| Video codec verification | PARTIAL | AVC configured; actual output assertion is in test source, not runtime readback (`lib/export/mediabunnyExporter.ts:144-149,270-283`; `tests/export-options.spec.ts:106-119`). |
| Audio codec verification | PARTIAL | Packet preservation check; no final AAC assertion; tests assert AAC fixture (`lib/export/mediabunnyExporter.ts:151-204`; `tests/export-options.spec.ts:113-119`). |
| Rotation verification | PARTIAL | Preserved/transform helpers, test assertion; no runtime readback; real rotated playback pending (`lib/export/mediabunnyExporter.ts:106-110,149,286-315`; `tests/export-options.spec.ts:107-117`; `Test/evidence/export_options.md:76-77`). |
| Dimensions verification | PARTIAL | Calculated and configured, not read back at runtime (`lib/export/mediabunnyExporter.ts:111-134,279-282`; `tests/export-options.spec.ts:113-119`). |
| Frame-rate verification | PARTIAL | Original sample timestamps/durations; test packet-rate comparison only (`lib/export/mediabunnyExporter.ts:214-240`; `tests/export-options.spec.ts:106-119`). |
| Duration verification | PARTIAL | Input duration returned; output duration assertion only in tests (`lib/export/mediabunnyExporter.ts:105,275`; `tests/export-options.spec.ts:106-119`). |
| Separate Preview/Production | PARTIAL | Documented separate production Supabase/Site URL; actual Vercel projects/deployments UNVERIFIED (`supabase/README.md:164-169`; `vercel.json:1`). |
| Env vars per environment | PARTIAL | Browser/server boundaries and setup docs exist; hosted scopes/values UNVERIFIED and no env file read (`lib/supabase/client.ts:1-10`; `lib/supabase/admin.ts:1-17`; `supabase/README.md:99-103,164-169`). |
| Commercial hosting plan/duration | PARTIAL | bom1 and 300s code ceiling; actual plan/Fluid settings/terms UNVERIFIED (`vercel.json:1`; `lib/transcription/executorTiming.ts:1-14`; `Test/implementation_plan.md:732`). |
| Security headers/CSP | PARTIAL | Baseline headers and nonce policy exist; exclusions, reporting and hosted delivery gaps below (`next.config.ts:9-23`; `proxy.ts:28-73`; `lib/security/csp.ts:78-101`). |
| Error monitoring | PARTIAL | Sanitized server console and cleanup history/flags; no reviewed end-to-end export monitoring or delivered ops alerts (`lib/transcription/safeTranscriptionError.ts:137-162`; `supabase/functions/cleanup-expired-media/index.ts:194-223`; `Test/evidence/phase5_stageF.md:1267`). |
| Request limits | PARTIAL | Bounded document stream and media limits; reservation JSON parse is not bounded in that handler; no demonstrated uniform ingress policy (`lib/projects/projectDocumentHttp.ts:34-54`; `lib/transcription/audioLimits.ts:3-5`; `app/api/transcription/reservations/route.ts:80-102`). |
| Transcription rate limits | PARTIAL | Documented 5 new keys/60s/user, nullable daily limits and active-upload limits; current hosted values and bypass/race proof UNVERIFIED (`supabase/README.md:325-346`; `lib/transcription/reservation.ts:102-126`; `Test/evidence/phase5_stageA.md:195`). |
| Temporary-audio/derived-media retention | PARTIAL | Retryable cleanup, 23h abandoned defaults, retry/upload exceptions; no cloud-export/retained-thumbnail path to expire. Actual timing/alert delivery UNVERIFIED (`supabase/README.md:136-142,338-352`; `Test/evidence/phase5_stageF.md:61-73,1267`). |
| Pre-release mixed-language desktop/mobile smoke | MISSING (deferred) | Required by plan, real-device evidence pending; owner moved execution to final gate after both add-ons (`Test/implementation_plan.md:735`; `Test/evidence/export_options.md:70-77`; owner instruction above). |

## 5. Hosting and environment deployment

`vercel.json` contains only regions/bom1; it does not declare plan, resource ceilings, environment split or function duration (`vercel.json:1`). Authenticated finalize/retry export maxDuration through the shared 300s constant; application deadline is 235s and lease 300s (`app/api/transcription/jobs/[jobId]/finalize/route.ts:55`; `app/api/transcription/jobs/[jobId]/retry/route.ts:55`; `lib/transcription/executorTiming.ts:1-14`). This is requested configuration, not proof Vercel honors it. Client MP4 rendering does not consume that function duration (`components/editor/EditorClient.tsx:697-713`).

The plan explicitly says Hobby must not be treated as commercial production hosting; choose compliant hosting with verified duration or an approved external executor (`Test/implementation_plan.md:732`). **UNVERIFIED:** current Hobby/Pro terms, current plan, Fluid Compute activation, effective max duration/memory/CPU, request/response limits, billing budgets, usage and region availability. No price or current provider limit is asserted. Owner decision: recommend Vercel Pro for this commercial app, conditional on confirming terms/effective 300s coverage and cost controls before release. A plan purchase alone does not prove the executor p95 <=240s requirement (`Test/implementation_plan.md:604`).

Proposed environment manifest (names only, no values): separate Preview/Production Supabase projects and stable Auth Site URLs; each environment's NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY belong together; SUPABASE_SERVICE_ROLE_KEY and GEMINI_API_KEY remain server-only. GEMINI_MODEL/fallback selection is environment-owned; do not change approved model policy or quotas. Cleanup credentials belong in the Edge environment and Vault, not browser bundles or Vercel public settings (`supabase/README.md:11-13,46,78-79,99-103,164-177`; `lib/transcription/supabaseExecutor.ts:31-45`). CSP_MODE is consumed by proxy; prevent unintended report-only release (`proxy.ts:33-43`; `lib/security/csp.ts:19-27`). Actual set/missing state of every variable is **UNVERIFIED**; no env file was opened. DATABASE_URL is mentioned in operations setup, not a browser variable (`supabase/README.md:99-103`). ADMIN_ALERT_EMAILS is a planned server-only setting, not proof of a working sender (`Test/implementation_plan.md:692`; `Test/evidence/phase5_stageF.md:86,1267`).

## 6. Headers and CSP

Existing global Next headers: nosniff, strict-origin-when-cross-origin referrer policy, DENY framing and disabled camera/microphone/geolocation (`next.config.ts:9-23`). Proxy adds a fresh nonce and selects enforced CSP in production unless CSP_MODE is report-only; it does not use VERCEL_ENV to force a different enforcement mode (`proxy.ts:28-54`; `lib/security/csp.ts:19-31`). Policy has nonce/strict-dynamic scripts, no script attributes, local fonts, blob media/workers, derived HTTPS/WSS Supabase connections, frame/object denial, base/form restrictions and upgrade-insecure-requests outside development (`lib/security/csp.ts:34-101`).

Gaps: proxy matcher excludes APIs, assets/dotted paths and prefetch; no universal CSP coverage claim follows. Global headers do not declare HSTS, and CSP builder has no report-to/report-uri endpoint. CDN-added HSTS or other hosted headers are **UNVERIFIED** (`proxy.ts:63-73`; `next.config.ts:9-23`; `lib/security/csp.ts:78-101`). COOP/COEP are not configured there; do not add them casually because the current exporter does not establish a need, and cross-origin media/auth behavior would need review (`lib/export/mediabunnyExporter.ts:90-147`). Recovery routes can require a stricter referrer policy than global defaults; preserve their existing contract (`Test/evidence/phase5_stageB.md:345`; `Test/implementation_plan.md:851-853`).

The production-CSP server script builds/starts a local production server with an Auth stub. It inherits process env, overrides public Supabase settings and deletes VERCEL_ENV; it neither audits hosted Vercel headers nor proves environment isolation, and does not force-remove inherited CSP_MODE=report-only (`scripts/run-csp-production-server.mjs:8-36`; `lib/security/csp.ts:25-27`). Historical evidence reports a local enforced-CSP export, not production acceptance (`Test/evidence/export_options.md:67-68`). Recommend hardening future test-runner env isolation and explicit enforced mode as a separately scoped part of 6C; no runner execution/change here.

## 7. Monitoring and safe data

Existing transcription error path logs a correlation ID, fixed error/stage/type and sanitized numeric diagnostics rather than raw errors; comments explicitly prohibit raw credential/URL/path/provider/SQL payloads (`lib/transcription/safeTranscriptionError.ts:137-162`). Status-read and executor-setup failures also log fixed codes (`app/api/transcription/jobs/[jobId]/route.ts:55-61`; `app/api/transcription/jobs/[jobId]/finalize/route.ts:42-48`; `app/api/transcription/jobs/[jobId]/retry/route.ts:42-48`). Client transcription warnings use step/code (`lib/transcription/client.ts:189`). Cleanup has persistent history and operator flags, but a flag/history row is not delivered notification (`supabase/README.md:136-142`; `supabase/functions/cleanup-expired-media/index.ts:194-223`; `Test/evidence/phase5_stageF.md:1267`). Export catch currently discards diagnostic cause and only shows generic copy (`components/editor/EditorClient.tsx:732-738`). No hosted dashboard, sink, alert delivery or retention was inspected (**UNVERIFIED**).

Proposed monitoring contract: emit allowlisted stage/error codes, release/environment identifier, random export correlation ID, coarse browser family, resolution/quality tier and bucketed elapsed time/output size. Never send API keys, tokens, cookies, request bodies, audio/video bytes, captions, renderer text, titles, source filenames, object paths, signed/private URLs or full browser URL/query strings. Disable session replay, input/body collection and automatic breadcrumbs/network capture unless individually sanitized before transmission. Drop unknown event fields; redact before transport, not only at dashboard display. Test with deliberate secret/text/URL sentinels offline. Recommend 30-day sanitized-event retention, restricted owner access and an explicit cap/sample policy; these are owner decisions, not existing functionality. This extends the current fixed-vocabulary safety pattern and Definition of done (`lib/transcription/safeTranscriptionError.ts:143-162`; `Test/implementation_plan.md:600,853`).

## 8. Earlier deferrals and qualifications

- 5A retains A/B/anon REST/RPC/Storage negative matrix, session/cache/recovery checks, capacity/retention/alert proof and executor concurrency/races. 5C adds hosted Origin/Host behavior and deletion worker/late-upload/exact-once accounting acceptance; these stay at the owner-deferred final gate (`Test/evidence/phase5_stageA.md:158,194-195`; `Test/evidence/phase5_stageC.md:185`). Changes to request limits, origins/envs, duration or monitoring must be noted as affecting those later checks.
- 5B explicitly defers separate production Supabase/Site URL setup to Phase 6; mocks do not establish real mail/session delivery (`Test/evidence/phase5_stageB.md:345`; `supabase/README.md:159-169,283-294`). This is a 6C environment-readiness task, not a new auth redesign.
- 5D offline proof does not establish hosted CAS/grants/session invalidation/lifecycle durability; preserve save/conflict behavior while export retains a Blob or changes lifecycle handling (`Test/evidence/phase5_stageD.md:458,488`).
- 5E leaves native handle permissions, real files, storage/cookie/session races and device acceptance unproven; reconnect remains the dependency before export of reopened projects (`Test/evidence/phase5_stageE.md:412-416`).
- 5F historical audit sections describing disabled Delete are superseded by its final entry: Delete is enabled, visuals owner-approved, purge proof owner-reported for requests 632/636, not independently rerun. Do not copy its initial disabled-Delete state into Phase 6 (`Test/evidence/phase5_stageF.md:1536-1544`). Its F2 record disclosed a mocked transcription-flow failure caused by missing 5E source confirmation; this audit did not rerun it and cannot assert whether it is still failing (`Test/evidence/phase5_stageF.md:1217-1222`).
- 5F still records unproven prolonged Cron/capability/race/throughput conditions, delivered ops-email gate and no retention pruning/sender in that work (`Test/evidence/phase5_stageF.md:826,1267`). Do not turn that earlier proposed 30-day terminal-result/history TTL into implemented policy (`Test/evidence/phase5_stageF.md:154-169`). Alert delivery is outstanding implementation to scope in 6C; elapsed Cron proof stays deferred.
- Actual retention differs from the plan's immediate-terminal deletion wording: failed audio has a retry window, pending signed uploads need a capability barrier, and capacity is released only after confirmed Storage removal (`Test/evidence/phase4_stageA.md:45,53`; `Test/evidence/phase5_stageF.md:63-73,136`; `supabase/README.md:136-142,338-352`). Keep these safety exceptions; document them rather than shortening retention blindly. No cloud source video, retained cloud MP4 or retained-thumbnail feature is introduced here; 72h expiry is conditional on future retained assets (`Test/implementation_plan.md:679-681,698-709`; `Test/evidence/phase5_stageF.md:61,169`).
- Phase 4 owner closure did not pass a measured accuracy gate; alternatives/confidence are deferred, provenance/timing accuracy incomplete. They are outside this Phase 6 proposal; preserve draft-review copy (`Test/evidence/phase4_stageA.md:229-263`).
- Export evidence leaves device memory/thermal behavior and rotated-device playback pending. Its earlier snapshot approval state is historical; this audit neither grants visual approval nor overrides later owner approval (`Test/evidence/export_options.md:70-77`; `Test/evidence/phase5_stageF.md:1538`).

## 9. Proposed stages, order and validation boundaries

These are bounded future implementation proposals. Each requires its own file allowlist and review; no code, SQL, live checks or deployment is authorized by this document. Offline test plans below are not runs in this part. Owner-run checks are descriptions of later acceptance; pre-release mobile/desktop smoke and 5G/Cron/concurrency execution remain after both add-ons by owner decision.

### 6A Part 2: export lifecycle and capability reliability

Scope: explicit Preparing/Encoding/Finalizing states and indeterminate stages; early video decode/AVC encode preflight for selected dimensions; typed safe errors; AbortSignal checks across setup/loops/finalization/download boundary; ensure Input/sample/canvas/output ownership is cleaned on all paths; prevent duplicate/late export completion. Explain keeping the tab open. Preserve options and default choices initially. Do not promise background continuation or resumability.

Offline-testable: injected setup/encode/finalize failures, cancellation at each await, late result fencing, source-audio fail-closed behavior, progress monotonicity/stage labels and repeated exports without leaked references. Authorized local fixtures can check renderer parity/rotation without provider calls. Cannot prove OS memory kills, GPU driver behavior, background suspension or mobile codec support. Later owner check: focused four-minute stress and interruption evidence on the target devices; defer its pre-release device smoke execution to the final gate. Derived from existing gaps (`lib/export/mediabunnyExporter.ts:79-283`; `components/editor/EditorClient.tsx:680-764`; `Test/implementation_plan.md:727-730`).

### 6B Part 1: runtime output verification

Scope: implement the readback contract in section 2, expected audio policy, rotation/coded-versus-display dimensions and VFR-aware timestamp comparison; show Verifying and block success for corrupt/mismatched output. Metadata verification must not replace shared-renderer image/audio fixture checks.

Offline-testable: truncated/unreadable MP4, wrong/missing track, wrong codec/rotation/dimensions, short/long duration, VFR/23.976 timing, silent-source policy and cancelled verification; fixture outputs decoded/read back locally only under later authorization. Cannot prove playback in every social platform/player or audible/render quality from metadata alone. Later owner check: rotated mixed-language sample playback/upload acceptance on chosen target apps/devices, alongside the deferred final smoke. Dependencies: 6A lifecycle and owner audio policy (`tests/export-options.spec.ts:90-143`; `Test/evidence/export_options.md:25-27,74-77`).

### 6B Part 2: retained download and memory recovery

Scope: retain one verified Blob/object URL in memory; Download again without re-encoding; explicit discard/replacement/unmount cleanup; truthful Download requested copy rather than proof of save. Release old artifacts before starting the next export. Offer a user-confirmed 720p/Medium rerun for applicable resource failures; no silent downgrade. Add size-based advisory/admission policy only after agreeing thresholds from measurements. Investigate opt-in file streaming only if buffer stress fails; it complicates verification and browser fallback.

Offline-testable: repeated download uses same artifact, failure/cancel cannot overwrite success, revoke exactly once, new export/unmount clears old output, safe filename handling, no persistence of bytes to cloud/storage. Cannot prove actual download completion or process survival; a page reload loses the in-memory artifact. Later owner check: blocked/dismissed download and Download again, long-clip RAM observations; device smoke remains at final gate. Dependencies: verified-artifact contract in 6B Part 1 (`components/editor/EditorClient.tsx:708-743`; `lib/export/mediabunnyExporter.ts:138-147,262-283`).

### 6C Part 1: hosting, environment and headers readiness

Scope: owner-confirmed compliant hosting plan and effective function configuration; names-only Preview/Production env manifest, separate Supabase/Auth Site URLs, CSP enforcement rules and header coverage matrix for pages/APIs/errors/assets/prefetch; preserve recovery referrer/auth/cache behavior. Review HSTS at hosting layer before adding application duplication; review CSP reporting as a privacy-controlled endpoint. Harden local production-CSP runner isolation separately without real env loading. No speculative worker deployment or data migration.

Offline-testable: static environment/public-key boundary checks, policy/nonce tests, route header/error cases and isolated production-build CSP fixtures under later authorization. Cannot prove dashboard scopes, billing terms, CDN delivery, effective function ceiling or real Auth email. Owner-run check: inspect hosting plan/settings, per-environment variable names/scopes and deployed response headers on the approved release; read no secret values into evidence. Hosting changes affect later 5G origin/session/timeout acceptance; do not run that matrix now (`vercel.json:1`; `proxy.ts:28-73`; `scripts/run-csp-production-server.mjs:8-36`; `supabase/README.md:164-177`).

### 6C Part 2: monitoring, request limits and retention operations

Scope: schema-allowlisted export/server events and an owner-selected sink; delivered/deduplicated ops alerts for existing capacity/cleanup failure/overdue conditions; documented media retry/barrier exceptions and retention ownership; route-by-route body/rate policy without changing existing database quota/concurrency semantics. If implementation needs SQL, return with a separately approved SQL plan; this docs part authorizes none. Do not add cloud-export storage or purge terminal results/history as a side effect.

Offline-testable: secret/caption/URL sentinel redaction, unknown-field rejection, sink failure isolation, alert deduplication/recovery, streamed request limits independent of Content-Length, malformed/unauthenticated requests and preservation of existing response codes. Cannot prove delivered email, provider retention, distributed limit enforcement or real Cron SLO. Owner-run check: synthetic sanitized event/alert receipt in each environment and names-only configuration review; actual elapsed Cron and race proof remain at final gate. Preserve five reservation keys/minute and nullable daily quotas; no free-Gemini-plan capacity planning (`lib/projects/projectDocumentHttp.ts:34-54`; `app/api/transcription/reservations/route.ts:80-102`; `supabase/README.md:338-352`; `Test/evidence/phase5_stageF.md:86,1267`).

Ordering: settle artifact/audio/hosting/privacy decisions, then 6A lifecycle, 6B verification, 6B download recovery; 6C environment and monitoring/limits may be reviewed independently after those contracts settle. Complete Phase 6 implementation/local evidence, then own-key and font-import add-ons, then the already deferred final release gate. Any future worker pivot is a new architecture decision with source-transfer/privacy/cost implications, not a hidden subtask of 6C (`Test/implementation_plan.md:727-735,679-681`; owner ordering above).

## 10. Owner decisions and recommendations

| Decision | Recommended answer | Reason / limit |
|---|---|---|
| Export architecture | Keep client-side Mediabunny first; no worker migration now | Matches plan; device stress is UNVERIFIED. Pivot only on failed memory/compatibility/background acceptance (`Test/implementation_plan.md:727-728`). |
| Extra containers | Keep MP4/H.264/AAC; defer WebM/MOV | Existing product contract/test fixture; no demonstrated alternate-container need (`Test/evidence/export_options.md:9-27,31-33`). |
| AAC output contract | Explicitly require AAC for the normal admitted source path, with clear conversion advice; no audio transcode in this phase | Current probe allows MP4-supported audio codecs while UI/test contract says AAC. This is a proposed admission tightening requiring owner approval; preserve exporter silent-source test behavior unless separately decided (`lib/media/sourceProbe.ts:84-100,167`; `tests/export-options.spec.ts:113-119`; `components/editor/EditorClient.tsx:726-730`). |
| Export options/memory | Keep Original/High default initially; recommend 720p/Medium as an explicit recovery choice, measure before hard caps | Avoid unannounced quality changes; output buffers grow by bitrate/pixel count (`lib/export/exportOptions.ts:18-35,70-87`). |
| Download retention | One in-memory verified artifact until discard, replacement or unmount; Download again | No cloud retention, no page-reload promise, deliberate memory tradeoff (`components/editor/EditorClient.tsx:708-743`). |
| Streaming/file picker | Defer as default; investigate only if buffered acceptance fails | Export currently uses BufferTarget; persistent picker support is optional and unproven on devices (`lib/export/mediabunnyExporter.ts:138-147`; `lib/media/sourceHandleStore.ts:153-174`). |
| Vercel plan | Pro, conditional on owner verifying current commercial terms, duration and budget; retain bom1 if available | Hobby is excluded by the repository plan; current terms/account are UNVERIFIED (`Test/implementation_plan.md:732`; `vercel.json:1`). |
| Environment split | Separate Preview and Production app configuration plus separate Supabase projects and Auth Site URLs | Already required by setup docs; do not reuse production credentials/data in local runners (`supabase/README.md:164-169`; `scripts/run-csp-production-server.mjs:8-16`). |
| Monitoring tool | Sentry as a candidate, minimal sanitized error events only; confirm current SDK/data controls/cost before selection | No vendor capabilities or prices verified here. Turn off replay/body/PII capture and retain events for proposed 30 days; use a simpler approved sink if those controls cannot be established. Current safe logging model is fixed-vocabulary (`lib/transcription/safeTranscriptionError.ts:143-162`). |
| Ops alerts | Implement real deduplicated server-side delivery to owner-controlled recipients, with recovery notifications and safe codes | Existing alert flags are insufficient; do not claim delivered mail from history alone (`Test/implementation_plan.md:692,699-704`; `Test/evidence/phase5_stageF.md:86,1267`). |
| Request limits | Inventory routes; retain document byte cap, propose 16 KiB streamed cap for small JSON control/reservation requests, review each contract before adoption | This is a new candidate bound, not an existing limit. Do not rely on Content-Length or proxy audio/video through APIs (`lib/projects/projectDocumentHttp.ts:34-54`; `app/api/transcription/reservations/route.ts:80-102`; `Test/implementation_plan.md:612,693`). |
| Rate limits/quotas | Preserve 5 new reservation keys/60s/user, one active-job semantics, existing global gate and NULL daily quotas; add bounded control-route abuse policy only after route review | No Gemini free-plan quota/capacity redesign; hosted values and distributed enforcement still UNVERIFIED (`supabase/README.md:338-346`; `Test/evidence/phase4_stageA.md:54,68-69`). |
| Retention | Preserve retry/capability barriers; local downloads user-managed; no cloud exports/thumbnails added; decide results/history TTL separately | Do not accidentally erase recoverable results or release capacity before Storage deletion (`supabase/README.md:136-142,338-352`; `Test/evidence/phase5_stageF.md:154-169`). |
| Final acceptance timing | Keep the owner's settled order; do not reopen it | Phase 6 and both add-ons precede final concurrency/5G/Cron/device smoke. Record impacted dependencies only (owner instruction; earlier obligations at `Test/evidence/phase5_stageA.md:195`). |

## 11. Risks and invariants

Highest implementation risks: output RAM grows with resolution/duration; cancellation/finalization races can still trigger download; premature URL revoke can complicate download recovery; verification adds scanning cost; monitoring can leak private content through SDK defaults; environment mixing can cross auth/data boundaries. These risks follow the current buffer, lifecycle, download, logging and environment paths (`lib/export/mediabunnyExporter.ts:115-147,244-283`; `components/editor/EditorClient.tsx:697-743`; `lib/transcription/safeTranscriptionError.ts:143-162`; `supabase/README.md:164-177`). Actual occurrence/severity on production devices is **UNVERIFIED**.

Must not change: shared preview/export renderer and scaling/rotation parity; Unicode-canonical document/history/storage/SRT with legacy strings only transient; approved font/mapping/loading gates; caption text/timing/style on export failure; local source-video ownership; server-only service/Gemini/cleanup credentials; verified-user/ownership/RLS/capacity/idempotency/revision/deletion barriers; approved draft-review wording; existing tests/guards without weakening (`Test/implementation_plan.md:679-709,843-853`; `lib/export/mediabunnyExporter.ts:15-16,216-230`; `Test/evidence/phase4_stageA.md:235`; `Test/evidence/phase5_stageA.md:270`; `Test/evidence/phase5_stageF.md:136,1538-1544`). No new source-video upload, secret-in-browser own-key design, schema change, worker, quota policy, container or cloud export retention is authorized by this proposal.

## 12. Work performed / NOT RUN

Performed: initial git status, read-only repository/document/dependency-source inspection, this evidence file, documentation diff/allowlist review and an evidence-only Git commit. No test pass or hosted readiness claim is made. Final commit hash and post-commit git status are reported in the chat to avoid a self-referential commit hash inside this file.

NOT RUN: SQL/catalog queries or scripts; migrations/apply/rollback; Supabase/Vercel/provider CLI; app/build/lint/typecheck/test commands; servers; browsers/Playwright; ffprobe or media execution; live APIs/Auth/Gemini/Storage/email/monitoring; deployments; plan/account/environment/header inspection; concurrency/race/Cron/device/smoke checks; git push. No env file was opened, read or printed. No candidate PNG or comparison JSON was changed or staged.


## 13. Run 1 implementation and offline results (2026-10-30, Asia/Colombo)

Status: checkpoints 1, 2, 3 and 3b implemented and committed locally; export functionality has the offline evidence below. The two export-options visual comparisons remain failing with proven pre-existing drift and PENDING owner approval. This is not full Phase 6 completion, hosted acceptance, four-minute device stress acceptance or a waiver of the owner's deferred final gate. Sections 1-12 above remain the historical audit/proposal; this append records what Run 1 changed.

### 13.1 Scope, commits and actual allowlists

Owner decisions preserved: client-side Mediabunny, MP4/H.264, copied source audio, Original/High default, current source admission (no AAC-only tightening), silent-source exporter behavior, shared renderer/scaling/rotation and Unicode contracts. No worker, additional container, cloud export storage, streaming sink, SQL, server route or auth change.

- Checkpoint 1: `55ce2880f9264c2f6dca558aaff59dd02acd8e74` - lifecycle, preflight, safe errors, cleanup, fencing and tests. Exact eight-file allowlist and actual: `components/editor/EditorClient.tsx`, `components/editor/ExportRecovery.test.tsx`, `lib/export/mediabunnyExporter.ts`, `lib/export/exportErrors.ts`, `lib/export/exportErrors.test.ts`, `lib/export/exportSession.ts`, `lib/export/exportSession.test.ts`, `lib/export/exportLifecycle.test.ts`.
- Checkpoint 2: `01fbdbc6fac684c12b477277b389c8e7f94e3cc8` - runtime output verification. Exact five-file allowlist and actual: `lib/export/mediabunnyExporter.ts`, `lib/export/verifyExport.ts`, `lib/export/verifyExport.test.ts`, `lib/export/exportLifecycle.test.ts`, `components/editor/ExportRecovery.test.tsx`. Run-authored lifecycle/UI tests were extended; no pre-Run-1 test was edited or deleted.
- Checkpoint 3: `a26c2242f6568db50655d2427a0d9f6be9474c72` - retained download and confirmed resource retry. Exact five-file allowlist and actual: `components/editor/ExportRecovery.tsx`, `lib/export/exportArtifact.ts`, `lib/export/exportArtifact.test.ts`, `components/editor/EditorClient.tsx`, `components/editor/ExportRecovery.test.tsx`.
- Checkpoint 3b: `4ae02c619e4f17e4a78a6579d409d876e662ea2e` - separately owner-authorized test-only identity fixes. Allowlist and actual: **only `lib/export/verifyExport.test.ts`**. No product code changed in 3b.
- Checkpoint 4: allowlist and actual **only `Test/evidence/phase6_stageA.md`**, append-only. Its commit hash is reported in chat, avoiding a self-referential hash in the file.

Across Run 1 the implementation adds six test files and changes no pre-Run-1 test, guard, test configuration, timeout, retry count, threshold, baseline PNG, renderer, caption model, source admission, export-option calculation/default, auth/server/SQL/worker or real env file. The full final allowlist comprises 14 distinct source/test/evidence paths; only the paths named above are committed. Diagnostic JSON/images and the detached clean worktree are under ignored `scratch/`. Existing `export-proof.spec.ts` writes the tracked generated `scratch/test_exported.mp4`: each run's output was preserved under the diagnostic directory and that tracked output was restored to its original HEAD state; it was never staged.

### 13.2 Implemented behavior

- `lib/export/mediabunnyExporter.ts` emits Preparing, Encoding, Finalizing, Verifying, Done. Percent is monotonic (encoding capped at 98, finalizing 98, verifying 99, done 100); non-encoding stages are presented by name rather than a misleading completion percent. Copy says to keep the tab open. Metadata/decode/selected AVC encoder preflight precedes font loading and canvas allocation; unsupported configurations receive fixed actionable advice, with no silent downgrade.
- `lib/export/exportErrors.ts` provides stable fixed-vocabulary errors for unsupported encoding/decoding, missing video, audio preservation failure, empty output, verification failure, detectable resource exhaustion, cancellation and generic failure. Raw causes, filenames and captions are not attached to these safe errors or shown/logged by this path. No monitoring sink is introduced.
- Setup and `output.start` are inside try/finally. Await boundaries check cancellation; abort disposes the source Input, each decoded sample closes in its own finally, sources close and unfinished outputs cancel on failure, and canvas backing dimensions are cleared. `ExportSession` fences old progress/completions/finalizers and downloads across cancel, supersession and unmount.
- `lib/export/verifyExport.ts` reads the same finalized Blob through a new disposed Input: readable MP4, exactly one AVC video track, expected coded/display dimensions and rotation, duration within max(0.1 seconds, the first source-frame duration), expected audio presence/codec and exact nonzero copied packet count. It compares every numeric video timestamp/duration within 2 ms after presentation-time sorting, without assuming constant fps or decode order. Silent output is required for a silent source; copied non-AAC audio is accepted when that is the admitted source codec.
- Verification reads packet payloads one at a time rather than retaining another whole file buffer, checks packet lengths to detect truncated media, uses a 2 MiB source cache, a 100,000-record/packet count cap per track, a 16 MiB per-packet acceptance cap and a 15-second cooperative timeout. Input disposal and cancellation settle a stalled verification; only successful readback returns `verified: true`. These are configured bounds, not measured peak browser/GPU RAM or an OS termination guarantee.
- `lib/export/exportArtifact.ts` retains one verified Blob and object URL only in page memory. Download again reuses it without rendering; new export, discard and unmount clear/revoke it exactly once. Filenames are sanitized and bounded while retaining Unicode. Copy says Download requested and explains reload loss; it does not acknowledge a completed save.
- `components/editor/ExportRecovery.tsx` offers a user-confirmed 720p/Medium resource retry, clamped by existing no-upscale calculations for a smaller source. The normal default stays Original/High. Existing caption export blocks and legacy warning confirmation remain in the editor's path. No cloud/storage write is added. Recovery UI owner visual acceptance is not established by unit tests.

### 13.3 mountReady diagnosis, setup fix and Blob assertions

Earlier checkpoint stops were disclosed, not silently counted as green: stale `controller.signal` in the editor (fixed to the session attempt's signal); unsupported Testing Library `exact` option (removed); and the subsequent source-readiness race. The remaining controller references were valid waveform/transcription, session implementation or test-fixture controllers, not stale export references.

Requested unmodified diagnostic sequence on 2026-10-30: the named failing test passed all **five isolated runs**; the complete UI file passed **10/10**; the full suite once produced **2,928 passed / 1 failed / 54 skipped**. That full diagnostic failed a different test using the same helper, `Download again reuses a verified artifact without rerendering, and discard revokes its URL once`, before export began. The nine siblings shown filtered in each isolated run were name-filtered, not newly authored skips. Reports: `scratch/phase6-run1-visual-diagnosis/isolated-{1..5}.json`, `diagnostic-file.json`, `diagnostic-full.json`.

Conclusion **(i): test setup missing the committed-source/metadata-ready condition**, observed intermittently under full-suite workload. Every case used the same mountReady setup; their differences begin after mount. No leaking fake timers or changed shared mock implementation was found in this file. `handleLocalFileSelect` queues `sourceProbe`/`videoFile` React state and then imperatively assigns `video.src`. The old helper treated that src assignment as committed readiness and immediately fired synthetic loadedmetadata. Before the state commit, its handler can fall back to jsdom's NaN video duration, set `video-unsupported` and zero duration, preventing `mediaReady` (and valid cue extents). Caption-text limits and retained-artifact state are not the source-ready enable gate; font loading was already complete. The button exposes no title/disabled-reason attribute.

The deterministic regression `reproduces premature synthetic metadata as video-unsupported, then enables only after committed source metadata` forces that ordering at the src setter. Observed safe diagnostic output: stage `video-unsupported`, source file committed, browser duration `NaN`, fonts `loaded`, export not started, reason attribute `null`. A metadata event after commit yields stage `ready` and an enabled button. The fix awaits the attachment inside act and a React-rendered mock VideoStage source-file marker before sending metadata, then still asserts ready and enabled. It does not force the product enabled, suppress an outlier, change a timeout or weaken an assertion.

The first strengthened cancellation assertion then revealed an independent test-oracle error: `toHaveBeenCalledWith` deep-matched opaque Blobs. Checkpoint 3 replaces the positive/negative UI Blob argument assertions and the artifact createURL assertion with identity (`===`/`toBe`) plus exact call counts. Cancelled/replacement fixtures have distinguishable contents. Session/lifecycle assertions contain no Blob/File/URL-object deep matching; other object-URL tests compare URL strings or ordinary metadata, which remain unchanged.

Checkpoint 3b separately replaces both verifier result-wrapper comparisons with `expect(result.blob).toBe(expectedBlob)`, `verified === true` and the exact two-key object shape. This preserves the old marker/shape coverage and adds reference identity. Mutation control substituted a different Blob in each test subject (same contents/size) without changing product code: both selected tests failed specifically at Object.is identity checks. The fixed test file was restored byte-for-byte in finally. The wrapper's final text check mistakenly looked for the word toBe instead of the saved JSON's Object.is wording; read-only inspection confirmed the exact two expected identity failures, with no mutation rerun. These intentionally negative controls are not failing normal gates. Report: `scratch/phase6-run1-visual-diagnosis/checkpoint3b-mutation.json`.

### 13.4 Verification gates, counts and flake checks

All ordinary gate invocations removed case-insensitive RUN_ live opt-ins. Vitest used the Node startVitest API with run:true, watch:false, maxWorkers:2 and Vite envDir:false. Full project `tsc --noEmit` includes tests. The four unchanged guards are authStubBoundary, clientServerBoundary, committedSecrets and textEncoding: **4 files / 14 tests**. Normal gates ran in the required order: typecheck, lint, guards, git diff --check, targeted Vitest, full Vitest, then the existing Playwright export suite. No first-failure bypass/retry was used; earlier red gates stopped the checkpoint until the owner authorized the next fix. The only accepted browser failures are the two independently reproduced visuals below.

| Checkpoint | Typecheck/lint/guards/diff | Targeted Vitest | Full Vitest | Passing delta |
|---|---|---|---|---|
| Original baseline | Existing baseline run, env-safe | n/a | 2,796 passed / 54 skipped | baseline |
| 1, final | PASS; guards 14/14 | 72 passed (guards separately 14) | 2,857 passed / 54 skipped | +61 original |
| 2 | PASS; guards 14/14 | 124 passed | 2,909 passed / 54 skipped | +52 checkpoint 1; +113 original |
| 3, final identity/readiness fix | PASS; guards 14/14 | 145 passed | 2,930 passed / 54 skipped | +21 checkpoint 2; +134 original |
| 3b | PASS; guards 14/14 | 49 passed in verifyExport.test.ts | 2,930 passed / 54 skipped | unchanged from checkpoint 3 |

Final normal full suites have **195 passing files / six skipped files**. Zero pre-existing tests were edited/deleted, zero added skips, unchanged 54 skipped tests; the 134 new passing cases are errors 14, session 2, lifecycle 43, verification 49, UI 11 and artifact 15. Runner-reported grand totals include its pre-existing accounting discrepancy; passing/skipped counts above are the actual emitted status counts rather than an inferred sum.

Requested post-fix stability runs, all serial, no browser server competing for CPU:

- Checkpoint-3 files `ExportRecovery.test.tsx` and `exportArtifact.test.ts`: **10/10 complete runs**, **26 passed / zero failed / zero skipped each**. No failed iteration was retried. Reports: `scratch/phase6-run1-visual-diagnosis/flake-checkpoint3-{1..10}.json`.
- Full Vitest: **3/3 complete repetitions**, **2,930 passed / zero failed / 54 skipped each**, in addition to the normal full gate. Reports: `scratch/phase6-run1-visual-diagnosis/flake-full-{1..3}.json`.
- Checkpoint 3b adds assertions only, not cases; its separately required full run also passed. Normal reports include `checkpoint3-identity-targeted.json`, `checkpoint3-identity-full.json`, `checkpoint3b-targeted.json` and `checkpoint3b-full.json` in that diagnostic directory. No further flake loop was needed for the identity-only follow-up.

Representative strict proofs (exact names):

- `Cancel button aborts the active Preparing export; late completion never downloads and a second export can start`
- `Cancel button aborts the active Encoding export; late completion never downloads and a second export can start`
- `Cancel button aborts the active Finalizing export; late completion never downloads and a second export can start`
- `Cancel button aborts the active Verifying export; late completion never downloads and a second export can start`
- `starting a new export releases the old artifact and cancellation cannot restore it`: old export URL revoked once before and after cancellation; signal aborted; cancelled Blob never supplied to createObjectURL by identity; no additional download or retained artifact.
- `Download again reuses a verified artifact without rerendering, and discard revokes its URL once`: same Blob identity and one object URL; three download requests from one export call; discard/unmount revokes once.
- `resource retry requires confirmation, then uses 720p/Medium without changing the default`
- `returns only the same verified Blob and disposes its bounded-cache Input`
- `reads the authorized local MP4 fixture with the real parser and rejects truncated media`

### 13.5 Complete Playwright export results and visual diagnosis

The existing suites were run with one worker, no max-failures/-x, no retries, no snapshot update flag and unchanged comparison thresholds. Results were the same after checkpoints 1, 2 and 3: **four functional cases passed / two known visual cases failed / zero skipped**. The real nine-combination export case ran in every complete run, not just the keyboard case.

| File and exact case | Checkpoints 1 / 2 / 3 | Reason if failing |
|---|---|---|
| export-options.spec.ts - export choices are keyboard operable, prevent upscaling, and are remembered | PASS / PASS / PASS | n/a |
| export-options.spec.ts - export options visual light | FAIL / FAIL / FAIL | Pre-existing 620x564 baseline versus 620x560 actual; 1,094 differing pixels |
| export-options.spec.ts - export options visual dark | FAIL / FAIL / FAIL | Pre-existing 620x564 baseline versus 620x560 actual; 3,431 differing pixels |
| export-options.spec.ts - golden MP4 fixture exports every resolution and quality with video and audio intact | PASS / PASS / PASS | All nine combinations, actual metadata/audio/playability checks |
| export-proof.spec.ts - canceling mid-export triggers cleanup, leaves no download, and allows a second export | PASS / PASS / PASS | n/a |
| export-proof.spec.ts - exports MP4 with app font verification, container inspection, and comparative frame check | PASS / PASS / PASS | Fonts, AVC/AAC, 399 copied audio packets, dimensions/duration, container and representative caption frames |

Reports: `scratch/phase6-run1-visual-diagnosis/checkpoint{1,2,3}-playwright.json` and corresponding `checkpoint{1,2,3}-suite/` image directories. The final UI notice includes Export finished, Download requested and the existing Audio: 399 packets copied untouched information. Real fixture: `tests/fixtures/sample.mp4`, 18.368 seconds, 23.976 fps, 1080x1920, rotation 0; it is not a four-minute stress or rotated-device proof.

Visual conclusion **(i), pre-existing**: a detached clean worktree at `scratch/phase6-clean-head/` ran the unmodified visual cases at `e58f3b402bc2a6670f85dd809940f1663fd88741`. Both failed with the same dimensions/pixel counts. All checkpoint-1/2/3 actual images were compared with the clean-HEAD actuals and are pixel-identical for each theme. Initial worktree launch attempts hit missing local dependencies and a launcher module-identity mismatch before any tests ran; these were resolved with local dependency hardlinks and the worktree's own Playwright CLI, without install/network access or modifications to the main working copy.

The expected, actual and diff images were viewed. In light mode, the top 484 rows are identical. Expected Cancel bounds (429,499)-(509,539) become (425,495)-(505,535); expected Export bounds (517,499)-(595,539) become (517,495)-(595,535). Shift-aligned button crops are identical. Thus both buttons move 4 px up, Cancel also moves 4 px left, and the dialog is 4 px shorter; text/size/quality/format content above the footer does not change.

Read-only git log -S / blame proof: `a5cb6806bd905b576e7e6819dbec2bcff7dc1114`, `style: space buttons in editor confirm dialogs` (2026-10-28), introduced `.cd-editor-root .cd-dialog-actions` at `app/styles.css:2231-2233`. It overrides the shared actions gap `--sp-2` (8 px) / margin-top `--sp-4` (16 px) with `--sp-3` (12 px) for both; token values are at `lib/design/tokens.css:38`. That commit changed seven source/test paths, **no PNG and no evidence document**, and records no approval of these two baselines. Their file history last changed in `732aaab` (`feat: add MP4 export resolution and quality options`). This is a statement about repository records, not a claim about unrecorded owner conversations.

No new prop, hint or error text was added to ExportOptionsDialog. Its invocation, component, ModalDialog, Button and styles were unchanged at the initial reproduction; stage text is outside the options dialog and begins after it closes. The final run also matches clean HEAD pixel-for-pixel. This run therefore introduces **no new export-options baseline difference**.

PENDING owner approval; **none promoted, deleted or regenerated**:

- `tests/export-options.spec.ts-snapshots/export-options-light-win32.png`. Candidate actual: `scratch/phase6-run1-visual-diagnosis/checkpoint3-suite/export-options-export-options-visual-light/export-options-light-actual.png`; diff: same directory, `export-options-light-diff.png`.
- `tests/export-options.spec.ts-snapshots/export-options-dark-win32.png`. Candidate actual: `scratch/phase6-run1-visual-diagnosis/checkpoint3-suite/export-options-export-options-visual-dark/export-options-dark-actual.png`; diff: same directory, `export-options-dark-diff.png`.
- Original failing light expected/actual/diff copies remain under `scratch/phase6-run1-visual-diagnosis/original-failure/`; clean-HEAD light/dark expected/actual/diff copies remain under `scratch/phase6-run1-visual-diagnosis/clean-head/export-options-export-options-visual-{light,dark}/`. `diagnosis.json` records coordinates and parity. These ignored review artifacts are not baselines and were not staged. No new approved visual baseline exists for recovery controls.

### 13.6 Limits, protected boundaries and NOT RUN

Offline evidence cannot establish OS/browser memory-kill survival, real four-minute peak memory/thermal reliability, background-tab continuation, Safari/iOS/Android encoder behavior, persisted-handle permission behavior, real download completion or playback/upload acceptance in social apps. Verification checks container/tracks/encoded payload readability/timing, not decoded glyph correctness or audible fidelity across every player. The local comparative-frame proof and original shared renderer remain separate evidence. Export still buffers the complete output; an OS termination can bypass JavaScript cleanup and a reload discards the artifact.

No real env file was manually opened/read/printed and no secret value was added to code/evidence. Vitest disables env-file loading. Existing authorized Next Playwright runners still automatically load Next env files, inherit process env and override public Supabase URL/key to the local Auth stub; this pre-existing runner limitation was not changed. No real Auth/provider/Storage call is inferred from local mocks. No deployment plan, headers/CSP, monitoring sink or quota policy was changed here.

NOT RUN: SQL/catalog execution, migrations/apply/rollback, Supabase/Vercel/provider CLI, live Auth/Gemini/Storage/email, hosted/production verification, deployment, push, real-device/mobile acceptance, actual Cron timing, live concurrency/5G races, four-minute stress/peak-RAM measurement, social-app playback/upload and the later own-key/font-import work. The owner-deferred final gate remains after Phase 6 and both add-ons. No snapshot promotion/update, threshold weakening, timeout bump, added skip or retry-until-green was used. The only intentionally failing test execution was the authorized 3b mutation control, reverted immediately; historical diagnostic failures are separately recorded above.

Application/test servers exited after each Playwright run; ports 3000, 3100 and 54329 were verified clear. The clean-HEAD worktree is retained as an ignored local reproduction artifact, not deployed. Final evidence-only gate results and final Git status/commit hash are reported in chat after this append.

Final checkpoint-4 validation: full-project tsc --noEmit PASS; lint PASS; unchanged four guards 14/14 PASS; git diff --check PASS; targeted export/UI Vitest 145/145 PASS; final full Vitest 2,930 passed / zero failed / 54 skipped PASS. Final protected-path comparison confirms original tests, PNGs, renderer, captions, media admission, styles, server/auth/SQL and test configurations unchanged. Ports 3000/3100/54329 clear. Exactly the 14 declared Run 1 paths are in the aggregate diff; no real env file or ignored candidate artifact is staged. Nothing applied, deployed or pushed.


## 14. Run 1 close-out: approved baselines and B+C+D (2026-10-30)

Status: owner-approved footer baselines are now tracked and the complete export Playwright suite is green. The B+C+D close-out is implemented and verified offline. This supersedes the pending status of the two export-options baselines in section 13.5, and the fixed 15-second verification budget in section 13.2. Other historical audit/evidence is preserved. This is not hosted/real-device release acceptance or closure of the owner-deferred final gate.

### 14.1 A - approved footer baseline commit

Commit: `8508704768415e834999b36d4e6de1dfdad20a76`, exact requested message `test: approve export dialog footer spacing baselines`.

Owner explicitly approved margin-top 12 px / gap 12 px. Allowlist and actual were exactly:

- `tests/export-options.spec.ts-snapshots/export-options-light-win32.png`
- `tests/export-options.spec.ts-snapshots/export-options-dark-win32.png`

Each PNG was copied from the corresponding preserved `scratch/phase6-run1-visual-diagnosis/checkpoint3-suite/export-options-export-options-visual-{light,dark}/export-options-{light,dark}-actual.png`. Pixel comparison confirmed identical RGBA pixels and dimensions 620x560. No other snapshot changed. This was promotion of the two specifically approved preserved images, not regeneration or broad snapshot updating. The footer origin remains commit `a5cb6806bd905b576e7e6819dbec2bcff7dc1114`, described in section 13.5; that earlier commit itself did not update/approve the PNGs.

A validation: full-project tsc --noEmit PASS; lint PASS; four unchanged guards 14/14 PASS; git diff --check PASS; targeted export/UI Vitest 145/145 PASS; full Vitest 2,930 passed / 54 skipped PASS. The full export Playwright suite ran twice: **6/6 passed each**, no failed, skipped or flaky cases. Reports: `scratch/phase6-closeout-A-targeted.json`, `phase6-closeout-A-full.json`, `phase6-closeout-A-playwright-{1,2}.json`; images/artifacts under `scratch/phase6-closeout-A-suite-{1,2}/`.

### 14.2 B+C+D - timeout, retry and export-only unload protection

Commit: `0fb718723b5d70474324de671cdbb5753f62c198`, `fix: scale export verification timeouts and extend safe recovery`.

Exact eight-file allowlist and actual:

- `lib/export/verifyExport.ts`
- `lib/export/verifyExport.test.ts`
- `lib/export/exportErrors.ts`
- `lib/export/exportErrors.test.ts`
- `lib/export/mediabunnyExporter.ts`
- `lib/export/exportLifecycle.test.ts`
- `components/editor/EditorClient.tsx`
- `components/editor/ExportRecovery.test.tsx`

B: pure exported `verificationTimeoutMs(durationSec)` computes `Math.max(15000, 5000 + durationSec * 500)` milliseconds: 18 s gets 15,000 ms, 21 s gets 15,500 ms, 240 s gets 125,000 ms. Expected duration validation still precedes scheduling. Only the actual verification-budget callback marks timeout. Budget expiry rejects with the new stable `VERIFICATION_TIMEOUT` code and fixed message: "Export verification took too long. Try again or use 720p/Medium." Real container/track/timing mismatches remain `VERIFICATION_FAILED`; cancellation observed before rejection settles wins even when the deadline expires in the same turn. Timeout still disposes Input exactly once and returns no verified result or download. The sole new export-result datum is numeric `verifyMs`, measured around verification with performance.now; no caption/private URL/key/source metadata is added.

C: existing confirmed Retry at 720p/Medium is now also offered for `UNSUPPORTED_ENCODER`, alongside the existing resource-failure cases. It is not offered for `CANCELLED`, `VERIFICATION_FAILED` or `VERIFICATION_TIMEOUT`. The user must confirm; no automatic downgrade/re-encode or default-setting change occurs. Existing audio admission, copied audio, silent-source behavior, renderer/scaling/rotation, Unicode, caption export blocks and legacy confirmation are unchanged.

D was trivial and test-covered, so included: a distinct export-only beforeunload listener is attached only while isExporting. It requests the platform warning with preventDefault/returnValue and is removed on finish, cancel, failure or unmount. It is inactive for idle export state. Existing unsaved-project beforeunload protection in useProjectPersistence is untouched and can still warn for its own pre-existing unsaved-draft condition. No new persistence/navigation decision or background-continuation promise was introduced.

The initial B+C+D gate stopped on TS2367 in the unload spy assertions. The authorized follow-up changed only how the spy's call records are read: at `ExportRecovery.test.tsx:233-241`, add.mock.calls and remove.mock.calls are cast through unknown to plain `[string, unknown, ...unknown[]]` arrays. Exact beforeunload event-name and callback-identity assertions, presence assertion and idle/active/terminal event behavior remain intact. No other B-D test had this overloaded event-name comparison pattern. Existing afterEach at line 54 already calls cleanup, vi.restoreAllMocks and vi.clearAllMocks; the lifecycle performance spy restores itself in finally. No runtime product workaround or relaxed assertion was used for the type fix.

### 14.3 Ordered gates and repetitions

After that type-only fix, all gates ran in order and passed: full-project **tsc --noEmit** (tests included), **lint**, the unchanged four guards (**14/14**), **git diff --check**, targeted Vitest (**164/164**), full Vitest (**2,949 passed / zero failed / 54 skipped**), then **three complete full-suite repetitions** at exactly the same **2,949 passed / zero failed / 54 skipped each**, then the complete export Playwright suite twice (**6/6 each**, zero failed/skipped/flaky cases). Repetition loops stop on a failed iteration; none failed or was retried.

Delta from the close-out baseline 2,930/54: **+19 passing tests, unchanged 54 skipped, zero deleted tests**. New coverage by file: verification +8 (49 -> 57), safe errors +2 (14 -> 16, including the vocabulary-driven new code case), lifecycle +2 (43 -> 45), editor/recovery +7 (11 -> 18). The existing stalled-parser test changed its expected code only because actual budget expiry now correctly yields VERIFICATION_TIMEOUT; its timer/disposal assertions remain. No added skip, deleted case, loosened assertion, retry-count change, comparison-threshold change or test-timeout bump was used. The new runtime budget is the explicitly requested product change, not a test runner timeout adjustment.

Important test names:

- `computes the pure budget for %s seconds` (18, 21, 240)
- `applies the scaled timeout to a stalled %s-second verification` (18, 240): not settled one ms early; correct timeout, disposal once, zero remaining timers at expiry
- `times out a stalled parser, disposes once and clears the timer`
- `keeps a real mismatch distinct from timeout and clears its unused budget`
- `cancellation wins if the verification timer expires in the same turn`
- `cancelling before a scaled deadline prevents a later timeout`
- `preserves the actionable verification timeout code while cancellation takes precedence`
- `measures only verification elapsed milliseconds in verifyMs` (controlled clock proves 42 ms)
- `verification timeout never returns a result or emits Done and still disposes Input`
- `unsupported encoder offers a confirmed 720p/Medium retry without automatically re-encoding`
- `%s never downloads, retains an artifact or offers the resource retry action` (VERIFICATION_TIMEOUT, CANCELLED)
- `export beforeunload guard is idle-safe and removed on %s` (finish, cancel, failure, unmount): the identical installed callback is removed; idle/terminal events are not prevented, active-export event is prevented

Reports: `scratch/phase6-closeout-BCD-targeted.json`, `phase6-closeout-BCD-full.json`, `phase6-closeout-BCD-repeat-{1,2,3}.json`, `phase6-closeout-BCD-playwright-{1,2}.json`. Normal Vitest and repetition invocations stripped RUN_ opt-ins, disabled Vite env-file loading, and used maxWorkers:2; browser invocations stripped RUN_ opt-ins and used one worker with the existing local Auth stub. No code changed during the repetition sequence.

Every existing Playwright case passed in both A runs and both final B+C+D runs: keyboard/options/persistence; light visual; dark visual; all nine MP4 resolution/quality combinations; cancel/second-export proof; font/codec/audio/container/comparative-frame proof. There are no remaining export-options visual failures and no new dialog/footer differences. Browser evidence still uses the short local desktop fixture, not a four-minute phone export. Servers exited; ports 3000, 3100 and 54329 were verified clear. The existing proof spec's generated tracked scratch/test_exported.mp4 was restored after preserving its output under scratch/phase6-closeout-{A,BCD}-exported.mp4; it was not staged.

### 14.4 Evidence scope and offline limits

This evidence append is a separate commit with allowlist **only Test/evidence/phase6_stageA.md**, preserving all previous content as a prefix. The complete close-out scope is eleven distinct paths: two approved PNGs, eight B+C+D source/test files and this evidence file. No other snapshot, guard, source-admission/renderer/caption module, server/auth/SQL/worker/environment or configuration file was changed. No real env file was manually opened/read/printed. The pre-existing Next test-runner automatic env loading/local public Auth-stub overrides remain as documented in section 13.6.

Offline tests do **not** prove real verification time on a four-minute phone export. The 125,000 ms budget is a configured synthetic-clock result, not a measured phone latency or reliability guarantee. Actual peak memory, OS/browser kills, thermal throttling, background suspension, real Safari/iOS/Android codec support, native beforeunload prompt/activation behavior, download completion and social-app playback/upload remain unverified. JavaScript timers are cooperative and do not preempt blocked execution; this is not an OS-enforced hard deadline. The short desktop fixture and numeric verifyMs do not close the later real-device gate.

NOT RUN: SQL/catalog queries, migrations/apply/rollback, Supabase/Vercel/provider CLI, live Auth/Gemini/Storage/email/monitoring, deployment, push, four-minute real-phone export/verification measurement, real-device/browser unload acceptance, background-tab/OS-kill tests, hosted/production smoke, actual Cron timing, live concurrency/5G races and the later own-key/font-import work. Existing owner-deferred final-gate ordering remains unchanged. Nothing applied, deployed or pushed. Final documentation gate, commit hash and clean Git status are reported in chat.

## 15. Run 2 checkpoint 1: Sentry project setup (2026-10-30)

Initial Git status was clean at `50a4e6d`. Full-project `tsc --noEmit` passed before setup. The previously installed Sentry plugin 1.4.6 was reused, authenticated organization access was verified, and a search found no matching project. Under the owner's explicit authorization, exactly one Next.js project named **Caption Deck**, slug `caption-deck`, was created in organization/team `cosmetics` (EU region). A subsequent project lookup confirmed the slug. No additional team or project was created. The onboarding handoff was accepted; setup is not yet end-to-end verified.

The setup response supplied a client key, but its value was suppressed before tool output. No DSN, token, secret or onboarding handoff was written into repository files, local evidence or environment files. No environment file was opened. Credentials remain owner-configured; no synthetic error, SDK ingestion, source-map upload, alert email or account quota setting has been verified.

Names-only setup manifest: Vercel Production and Preview each need their own environment-scoped `NEXT_PUBLIC_SENTRY_DSN` (public browser configuration), `SENTRY_DSN` (server-only), `SENTRY_AUTH_TOKEN` (build-only), `SENTRY_ORG` and `SENTRY_PROJECT` (build metadata). Never prefix the auth token with NEXT_PUBLIC. Edge `SENTRY_DSN` is needed only if a later authorized Edge alert change is feasible; no Edge secret or deployment was changed here. Preview must use its own Supabase project and Auth Site URL; do not copy Production credentials into tests. Actual variable availability and hosting settings are UNVERIFIED.

Checkpoint 1 repository allowlist and actual: only `Test/evidence/phase6_stageA.md`, append-only. Subsequent integration, budgeting, request limits, hosting and alert checkpoints remain separate. No SQL, provider call, deployment or push was performed. Gate results and the setup-notes commit are reported in chat after validation.

## 16. Run 2 local close-out and remaining live work (2026-10-30)

Run 2 local implementation checkpoints 2-4 passed their gates and are committed. Checkpoint 5 is explicitly **DEFERRED**, with a separate exact follow-up plan, not an implemented/delivered alert system. Nothing was deployed or pushed and no SQL was applied. This does not close the owner's later live concurrency/5G/Cron/device gate. Checkpoint 1's authorized Sentry project creation is the only live application-service setup in this run; no live error was transmitted or received to verify the SDK.

### 16.1 Commits, allowlist versus actual

- Checkpoint 1: `458f071`, Sentry project setup notes; only this evidence file.
- Checkpoint 2: `ba9c222`, sanitized error-only Sentry integration, categories and local budget guard. Declared 27 paths, actual 26; `lib/transcription/executor.ts` was allowlisted but unchanged. Actual: `package.json`, `package-lock.json`, `next.config.ts`, `instrumentation.ts`, `instrumentation-client.ts`, `sentry.server.config.ts`, `sentry.edge.config.ts`; `lib/monitoring/{config,schema,reporter,sentryOptions,client,server}.ts`, `lib/monitoring/{monitoring,integration}.test.ts`; `lib/export/exportErrors.ts`, `lib/export/mediabunnyExporter.ts`, `components/editor/EditorClient.tsx`; `app/api/transcription/reservations/route.ts`, `app/api/transcription/jobs/[jobId]/{finalize,retry}/route.ts`; `app/error.tsx`, `app/global-error.tsx`, `app/projects/error.tsx`, `lib/security/csp.ts`, `proxy.ts`.
- Checkpoint 3: `7baefcd`, streamed control-body bounds. Allowlist and actual exactly six: `lib/security/controlBody.ts`, `lib/security/controlBody.test.ts`, `lib/transcription/jobApi.ts`, `app/api/transcription/reservations/route.ts`, `app/api/caption-presets/route.ts`, `app/api/caption-presets/[presetId]/route.ts`.
- Checkpoint 4: `43ee147`, isolated CSP runner and hosting handoff. Original five plus the declared moved-assertion test, actual exactly six: `scripts/run-csp-production-server.mjs`, `scripts/no-env-files.cjs`, `scripts/test-server-environment.mjs`, `scripts/test-server-environment.test.ts`, `lib/security/hostingReadiness.test.ts`, `Test/evidence/phase6_hosting.md`.
- Checkpoint 5: `ac93123`, only `Test/evidence/phase6_ops_alerts.md`; deferral and owner-run controls, no alert implementation.
- This final evidence append: only `Test/evidence/phase6_stageA.md`, separate commit reported in chat. Previous content is preserved as a prefix. No original test/guard or snapshot was edited/deleted, and no SQL/renderer/auth rule/quota/concurrency/retention/Delete behavior was changed. Generated tracked `scratch/test_exported.mp4` was preserved separately then restored, never staged.

### 16.2 Error reporting and category/budget constants

Central source/category mapping and monthly defaults are in `lib/monitoring/config.ts`; category is derived from the source, never trusted from an input tag. Exactly seven categories are accepted:

- `export`: export safe-error source; 1,200 monthly estimate. User cancellation is not reported as a failure.
- `transcription_shared`: `reservation_shared`, `provider_shared`; 1,000. Current reservation/finalize/retry routes use shared mode.
- `transcription_own`: `reservation_own`, `provider_own`; 600. Plumbing and both-mode tests exist; a future own-key add-on must select own mode. No own-key feature or browser secret was introduced.
- `runtime_client`: `client_exception`, `client_rejection`, `error_boundary`; 700.
- `runtime_server`: `server_exception`, `executor_setup`, `request_limit`; 600. Request-limit mapping is tested, but rejected requests do not currently emit a monitoring event per request.
- `ops`: `cleanup_failure`, `overdue_purge`, `capacity`, `recovery`; 300. Vocabulary/mapping/privacy tests exist; live ops sources remain unwired under checkpoint 5's deferral.
- `other`: `unknown`; uses the 600 reserve, also used by eligible overflow. The six category budgets plus reserve sum to 5,000.

Fingerprint is code + stage + category + key_mode. Client first occurrence per page window is sent, repeats counted, one summary on flush; at most five sent events per category per page session, including summaries. Server uses a bounded 500-entry map, 10-minute best-effort window and hourly category caps: export 20, transcription_shared 20, transcription_own 12, runtime_client 15, runtime_server 15, ops 6, other 10. Terminal job reporting uses a bounded local job set and runs after finalize/retry returns a safe failure, never inside a provider retry attempt. Three mocked attempts produce exactly one terminal event with numeric providerAttempts; key mode is shared or own, never any key value. Job IDs remain local and are not emitted. Reservation failure reporting does not invoke the provider.

The monthly guard counts local attempted sends. After a category estimate is exhausted, only previously unseen codes and repeat summaries qualify for overflow; hourly/session caps still apply. First-seen/summary exceptions can exceed reserve estimates. Serverless instances and browser sessions do not share memory. Reloads, cold starts, eviction, unloaded pages, blocked transports or process termination can lose counters/summaries. Sentry fingerprint grouping alone does not reduce ingestion. **The free tier cannot hold every occurrence.** First events and summary events consume quota; repeats are locally counted and represented by a bounded summary where possible. These controls cannot guarantee every kind or occurrence reaches Sentry, or guarantee 5,000 across all users/instances. Shared hard enforcement is not implemented.

The transport reconstructs a fixed-vocabulary payload; it never forwards raw errors, messages/stacks/causes, request/response bodies, keys/fragments, captions/titles, URLs, filenames/paths, email, IP or arbitrary metadata. No account reference is emitted. cause_class preserves only the ten approved error names, otherwise other. Numeric timing/output fields become coarse buckets; elapsed/verifyMs/outputSize bucket definitions live once in config and are shared by sanitizeEvent and scrubTransport. Seventeen bucket round trips cover every label including all gte_ buckets, with three unknown-label rejection cases. The SDK boundary reconstructs again and drops implicit/unbudgeted captures. Sink failures are silent with a 1,500 ms reporter deadline; server SDK flush is 1,000 ms. These cooperative deadlines do not abort already-running transport work.

Errors only: tracesSampleRate 0; replay session/error rates and profiling rate 0; logs/metrics/session tracking/client reports off; default integrations false and integrations empty; no added tracing/replay/profiling/console/network capture or attachments; no automatic breadcrumbs, maxBreadcrumbs 0, beforeBreadcrumb null; sendDefaultPii false. Node OpenTelemetry setup is explicitly false. No tunnel route exists. Browser CSP allows only the exact validated HTTPS Sentry ingest origin derived at runtime from its env DSN, not a wildcard. No DSN value is hardcoded. Source-map upload is disabled without the env auth token; deletion after upload is configured. The isolated token-free production build passed and `.next/static` contained zero map files. Token-present upload/symbolication is still UNVERIFIED.

### 16.3 Diagnoses and strict fixes

Checkpoint 2 first stopped at the missing outer bucket-array bracket. After owner continuation, that syntax fix exposed genuine SDK 11 diagnostics: beforeSend needed ErrorEvent (instrumentation-client.ts:7 and sentry.edge.config.ts:3), withSentryConfig moved to the config export (next.config.ts:2), and skipOpenTelemetrySetup was replaced by enableOpenTelemetrySetup (sentry.server.config.ts:3). ErrorEvent also requires an explicit undefined type discriminator; its strict key test includes and asserts that value. No assertion was loosened. All were fixed within the allowlist, then all gates passed.

Checkpoint 4 first stopped for ProcessEnv typing. JSDoc now declares the input and a production-literal output; one typed inheritedEnv helper supplies synthetic development inputs, and assertions prove production is forced. The exact offline port literal in the new lib test triggered authStubBoundary; on owner continuation it was moved unmodified to the included scripts test outside guarded roots. The lib test strictly checks URL parsing, exact loopback hostname, HTTP protocol and inequality to the inherited private URL. No forbidden string was obfuscated. The guard remains byte-identical to HEAD.

The next targeted run stopped on child status 1. Authorized diagnostic comparison ran synthetic input and the original default-parent call once each: both returned **status 1, signal null** with identical sanitized stderr, `Error: Cannot find module 'E:1. ProjectsCosmetics.lkProjectsCosmetics_Captionscriptsno-env-files.cjs'`, code MODULE_NOT_FOUND, require stack internal/preload. No env value appeared. Conclusion **(iii)**: NODE_OPTIONS quote parsing consumed Windows backslashes before the preload could run; the missing-launch-essentials hypothesis was refuted, and JSDoc has no runtime effect. The fix normalizes the quoted preload path to forward slashes and uses the helper's filtered process.env default for the real child launch. Synthetic inputs remain in the exclusion test, with all secret-looking input exclusion assertions intact.

Mutation proof used a temporary OS directory and one controlled non-secret env fixture, never a repository env file. With the fixed preload: status 0, signal null, stderr empty, files [] and parsed keys []. Removing NODE_OPTIONS only from a second child's copied environment loaded that fixture and its one controlled variable name, so the strict empty-loader assertion failed as expected. No fixture value was printed. The directory was removed; no tracked product/test mutation needed reverting. The real test still requires status 0, stderr exactly empty, loadedEnvFiles [] and parsedEnv {}. This intentional negative control is distinct from a failed normal gate or retry-until-green.

### 16.4 Gate results and test names

After each authorized root-cause fix, gates ran in order: full-project tsc, lint, unchanged four guards, diff check, targeted Vitest, full Vitest, complete export Playwright. At each earlier failed gate work stopped with no commit; continuation was explicitly owner-requested. No automatic retries, baseline promotion, timeout bump, assertion weakening or test deletion was used.

- Checkpoint 2: tsc/lint PASS, guards 14/14, diff PASS, targeted 81/81, full **3,030 passed / 54 skipped** (+81 vs 2,949), export Playwright **6/6**. Separate isolated build without Sentry variables/token PASS; no real env loading and no public source maps. Reports `scratch/phase6-run2-cp2-{targeted,full,playwright}.json`.
- Checkpoint 3: tsc/lint PASS, guards 14/14, diff PASS, targeted 59/59 (including 13 new cases), full **3,043 passed / 54 skipped** (+13), export Playwright **6/6**. Reports `scratch/phase6-run2-cp3-{targeted,full,playwright}.json`.
- Checkpoint 4 final: tsc/lint PASS, guards **14/14**, diff PASS, targeted **22/22** (four hosting tests, one relocated endpoint test, 17 existing CSP cases), full **3,048 passed / 54 skipped** (+5 vs 3,043; +99 vs original 2,949), export Playwright **6/6**. Reports `scratch/phase6-run2-cp4-targeted-fixed.json`, `phase6-run2-cp4-full.json`, `phase6-run2-cp4-playwright.json`. Earlier failing targeted report is retained separately as `phase6-run2-cp4-targeted.json`.
- Checkpoint 5 is documentation only: tsc/lint PASS, guards 14/14, diff/scope checks PASS; no code/test changes or repeated browser/full run. Final evidence-only gates and commit/status are reported in chat.

No existing test was edited or deleted; skip count remains 54. Important new test names: `maps %s centrally and rejects a category override`; `never leaks sentinels through %s including SDK-injected fields`; `round trips %s=%s as %s without changing any event field`; `drops an unknown %s bucket label`; `drops unbudgeted SDK captures and all automatic breadcrumbs`; `three provider attempts create exactly one terminal event in %s mode`; `sends the first fingerprint and only one repeat summary per page window`; `caps each client category at five including summaries`; `enforces the server per-category hourly cap even for first codes and summaries`; `after budget exhaustion sends only new codes and repeat summaries, counting overflow in reserve`; `a hung sink cannot delay the application beyond the short reporting deadline`; `counts streamed bytes despite Content-Length %s and cancels before further work`; `reservation authenticates before reading an oversized stream`; `forces enforced CSP and excludes inherited credentials and opt-ins`; `disables Next env-file loading in the actual child module loader`; `uses the exact offline Auth endpoint in the isolated production runner`.

Every export Playwright case passed in all three checkpoint runs: keyboard/options/persistence, light visual, dark visual, all nine MP4 resolution/quality combinations, cancel/second-export, font/codec/audio/container/comparative-frame proof. No new visual baseline or approval candidate exists. Browser runs stripped live-test opt-ins and Sentry variables and used a preload to disable Next env-file loading plus the existing local Auth stub. Vitest used envDir:false and stripped live-test opt-ins/Sentry variables. Artifacts remain ignored; exported MP4 copies are `scratch/phase6-run2-cp{2,3,4}-exported.mp4`.

### 16.5 Owner handoff and limits

Names-only Preview/Production manifest, every API method/body/cap and header coverage matrix are in `Test/evidence/phase6_hosting.md`. Production and Preview independently need public NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, NEXT_PUBLIC_SENTRY_DSN; server-only SUPABASE_SERVICE_ROLE_KEY, GEMINI_API_KEY, GEMINI_MODEL, optional GEMINI_FALLBACK_MODEL, SENTRY_DSN, CSP_MODE; build-only SENTRY_AUTH_TOKEN, SENTRY_ORG, SENTRY_PROJECT. Check Vercel's server/public release/environment metadata exposure. Preview must use a separate Supabase project and Auth Site URL with restricted redirects. Existing Edge SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and CLEANUP_SECRET stay unchanged; Edge SENTRY_DSN is future-only if alert implementation is authorized, and Edge never needs the source-map token.

Owner-run Sentry controls and precise menu paths are in `Test/evidence/phase6_ops_alerts.md`: enable the project's spike protection and its separate notification action; inspect Client Keys (DSN) > Configure for per-key limits; set Subscription Consumption alerts at 50% and 80% in Settings > Subscription > Manage Spend Notifications; route personal Spend notifications and project issue/spike rules to the sole verified owner's email. **Sentry's current docs restrict configurable per-key limits to Business/Enterprise; the approved Developer plan cannot be claimed to have that hard backstop.** No account rule, limit, notification recipient, billing plan or delivery setting was changed or verified. Owner must resolve that limitation without an implicit upgrade. Sources and plan caveat are linked in the ops handoff.

Owner must verify the Vercel Pro account/terms, actual bom1 placement, effective finalize/retry 300-second ceiling and resources, budget controls and real response headers across pages/APIs/errors/assets/prefetch. App nonce CSP does not cover excluded APIs/assets/prefetch; global four-header declarations are not hosted proof. Review hosting HSTS before duplicating it. Owner must later verify a synthetic sanitized error reaches Caption Deck with correct category/environment and no personal data; source-map upload success and alert-email receipt are separate live checks, not proven by mocked SDK tests. No real private key or own-key failure was tested; own-mode plumbing is mocked only.

Offline results cannot establish real four-minute phone export/verification time, mobile codec/thermal/RAM/background behavior, native unload/download delivery, provider availability, durable/distributed budgets, process-exit summaries, delivered email, deployed CSP or Cron/purge timing. Existing renderer parity, Unicode, media/audio admission and final-gate ordering remain unchanged.

NOT RUN: SQL/catalog execution, migrations/apply/rollback, Supabase/Vercel CLI, provider/Auth/Storage calls, real Gemini or own-key requests, live Sentry SDK event/alert receipt, source-map upload with token, account quota/alert/rate/email configuration, production-CSP full browser suite, hosting dashboard/headers inspection, worker/observer deployment, real-device/four-minute-phone export, actual Cron timing, live concurrency/5G races, deployment or push. The only env loader intentionally allowed to read an env file in this continuation read the isolated controlled mutation fixture; no real env file was opened/read/printed. No secret/DSN/auth token/onboarding code was written to repository, environment files, commits or evidence. The existing `.env.local` filename was checked only for gitignore/staging status: ignored, unstaged. Final ports/status/guard/scope checks follow this append and are reported in chat.

## 17. Phase 6 Run 3: disabled per-account Gemini key add-on (2026-10-30)

Local implementation only; the feature ships disabled. No migration, rollback, environment change, deployment or push was performed. Run 3 began clean at 3764623. This continuation resumed with only the four checkpoint-4 UI files dirty; its interrupted browser process had exited without a final report or settings images. Typecheck passed before completing that interrupted browser gate once. There was no retry of a failed test.

### 17.1 Scope, commits and strict fixes

- Checkpoint 1, **8461163**, exactly three allowed files: `supabase/migrations/20261030054228_phase6_run3_provider_keys.sql`, `supabase/rollback/phase6_run3_provider_keys_rollback.sql`, `lib/security/providerKeysMigration.test.ts`.
- Checkpoint 2, **fd0f6d5**, exactly nine allowed files: `lib/providerKeys/config.ts`, `crypto.ts`, `validation.ts`, `repository.ts`, `settings.ts`, `crypto.test.ts`, `settings.test.ts`; `app/api/settings/provider-key/route.ts`; and the expressly authorized `tests/phase5-route-protection.test.ts`. The boundary test changed only the route count 15 to 16 and added the explicit new-route expectation. Its protection loop is unchanged. GET/PUT/DELETE each use an exported create function returning withVerifiedUser in the route file itself.
- Checkpoint 3, **125c049**, twelve actual files within thirteen allowed: `lib/providerKeys/execution.ts`, `execution.test.ts`, `reservationMode.ts`, `reservationMode.test.ts`, `executorIntegration.test.ts`; `lib/transcription/supabaseExecutor.ts`, `executor.ts`, `client.ts`; reservation, job-status, finalize and retry route files. The thirteenth allowed file, `lib/transcription/jobStatus.ts`, needed no change.
- Checkpoint 4, **4b92db8**, exactly four allowed files: `components/auth/AccountMenu.tsx`, `ProviderKeySettings.tsx`, `ProviderKeySettings.test.tsx`, `tests/own-key-settings.spec.ts`.
- Checkpoint 5 allows only append-only evidence in this file and the names-only additions in `Test/evidence/phase6_hosting.md`. Its commit and final clean status are reported in chat.

Earlier gates stopped when red and resumed only on the owner's fix instructions. No assertion was weakened, no skip/timeout/retry was added and no test was deleted. The malformed-input test originally used a whole bare body whose opening brace inevitably matched JSON output. Six named cases now use unique markers for malformed JSON, too short, too long, interior whitespace, control character and oversized body. Each checks exact contract status and safe JSON keys/content, no body or marker echo, no validation/save and no marker in logger calls. Provider and storage error cases are checked separately. Synthetic sentinels are not real credentials.

Computed Supabase selection/RPC inference is handled by small runtime guards: status must be a string and optional key_mode must be own/shared; outcome_code must be a string when read. Malformed rows keep the non-own mapping. No any or blanket type bypass was introduced for these fixes. TS2493 in `reservationMode.test.ts` was fixed by declaring the RPC implementation arguments `(name: string, args: Record<string, unknown>)` (unused implementation parameter names are prefixed with underscores). The three RPC-call assertions retain exact names, argument objects and call counts. Other new Run 3 tests were scanned: no other empty-tuple implementation mock with indexed call-argument reads required a fix.

### 17.2 Database and quota audit: draft, not runtime proof

The additive draft enables RLS with no client policies and revokes client access to provider_keys; service-role CRUD only. One row per account/provider, auth.users cascade, AES ciphertext/IV/tag/version, last4 and fixed status/timestamps. Jobs gain a default-shared key_mode. Three new own-only reservation/media/completion RPCs preserve shared function definitions and the existing deletion/admission/one-active/rate/global barriers. Rollback refuses remaining own jobs/keys before dropping only the new objects; it was not executed.

Existing user_usage_daily is a generic per-account daily jobs/audio allowance, not a separate provider-cost ledger. Nullable limits are currently unlimited but counters are still recorded. The own draft excludes own jobs from that existing daily allowance/counter accounting; they still count toward five new reservation keys per minute, one active job and the global concurrency gate. It retains the empty daily row needed by deletion logic and marks the own usage release/completion state so legacy release paths cannot decrement shared usage for an own job. These are static/source findings: real SQL locks, counters, RLS, rollback and cascade behavior remain **UNVERIFIED** until isolated database execution.

### 17.3 Key handling, flag-off compatibility and provider classification

AES-256-GCM uses a fresh random 12-byte IV, 16-byte authentication tag, 32-byte base64 server master and account/provider/version authenticated data. Missing/malformed/wrong master or tampering fails closed. Only the executor decrypts stored keys. Mutable buffers and temporary input fields are cleared; immutable JavaScript strings and SDK-owned credential copies cannot be guaranteed erased from memory. Version 1 is stored; operational rotation is future work, not claimed implemented.

Settings validates trimmed length 20..200 without whitespace/control characters, uses a fixed model-catalog metadata endpoint with the key only in its request header, cancels the response body and never forwards provider text. Metadata validation spends no generation tokens but cannot establish billing/model access. The mutation rate limiter is process-local, not distributed. The server flag is enabled only by exact true, default off. Disabled settings returns unavailable without master/key-table access. Flag-off status selects exactly SAFE_JOB_STATUS_COLUMNS and returns the legacy response; flag-off reservation calls only reserve_transcription_media, never reads provider_keys and returns no own fields. Flag-on mirror tests check conditional projection, own/shared RPC selection and replay fencing. The executor handles a missing key_mode column for legacy shared jobs when disabled.

Own jobs select their recorded payer, decrypt only that account's active key and use it for primary/retry/fallback-model attempts. Missing, removed, rejected or undecryptable own credentials fail without consulting shared credentials. Rejection updates are fenced by the selected ciphertext so a replacement is not rejected by a stale job. Numeric HTTP 401/403 are treated as rejection; 402/429/5xx do not reject the key. Exact Gemini production error shapes/reason codes remain **UNVERIFIED**: live 403 can reflect permissions and a bad key may arrive as 400; this implementation does not inspect provider message text or claim exhaustive invalid-key detection. Catalog validation failure outside 401/403 is safe unavailable. No live Google request was made. General provider guidance: https://ai.google.dev/gemini-api/docs/troubleshooting .

Own terminal monitoring uses key_mode own and category transcription_own through the existing sanitizer, with no key/fragment. Before provider selection completes, errors retain the existing safe non-provider classification; this is not a claim that every early infrastructure error can identify the eventual payer. No caption renderer, Unicode document representation, auth policy, Delete behavior or retention barrier was changed.

### 17.4 Mutation evidence and tests

Checkpoint-2 mutations proved the response marker catches key-only echo, the log marker catches key logging, and the unchanged route-protection loop catches removal of withVerifiedUser from the new route. Sources were restored after each negative control. Reports remain under `scratch/phase6-run3-cp2-*`.

The checkpoint-3 no-fallback negative control temporarily caught own-key decrypt failure and supplied the shared credential. `recorded executor payer selection > an own decrypt failure never falls back` failed because a promise resolved instead of rejecting. Source bytes were restored in finally. The diagnostic wrapper then failed to recognize Vitest's inserted result preview in its failure-text regex; inspection of the saved report established the expected test failure without rerunning. This wrapper readout issue is disclosed separately from the passing normal gates. Report: `scratch/phase6-run3-cp3-mutation-no-fallback.json`.

Important strict test names include:

- `uses exactly the legacy status projection and response without own fields or provider-key reads`;
- `uses only the legacy reservation RPC and preserves the exact existing response shape`;
- `flag on selects job mode and maps an own failure without returning key metadata`;
- `narrows OWN_KEY_UNAVAILABLE to a fixed safe own error without retrying a shared reservation`;
- `HTTP %s including fallback-model attempts never constructs a shared client` (402/429/500/503);
- `HTTP %s rejects only the selected key version and never uses shared` (401/403);
- `decrypt failure never constructs any provider client, including shared`;
- `own monitoring events drop complete and fragment sentinels`;
- `hides every API-key control when the feature is off`;
- `opens a password input, saves and replaces without retaining the key in the DOM`;
- `requires explicit removal confirmation and keeps the key on cancel`;
- `shows the rejected state and never displays raw server errors`;
- `traps keyboard focus, closes on native Escape cancellation and restores the opener`.

### 17.5 Ordered gates, counts and visuals

Each implementation checkpoint passed full-project tsc, lint, the unchanged four guards **14/14**, git diff --check, targeted Vitest, full Vitest, then the complete export browser suite. Reports are ignored local artifacts, not tracked evidence payloads.

- Checkpoint 1: targeted 7; full **3,055 passed / 54 skipped**, +7 vs Run 3 baseline 3,048; export **6/6**.
- Checkpoint 2: targeted 88 (including the 43 migration/crypto/settings tests and 45 route-boundary tests); full **3,091 passed / 54 skipped**, +36; export **6/6**.
- Checkpoint 3: targeted 218; full **3,130 passed / 54 skipped**, +39 vs the checkpoint baseline 3,091; export **6/6**.
- Checkpoint 4: targeted 9; full **3,135 passed / 54 skipped**, +5; export **6/6**, plus settings **4/4**, combined **10/10**. Total Run 3 increase **87 passed**, zero deleted tests and unchanged 54 skips. Browser report `scratch/phase6-run3-cp4-playwright.json`; unit report `scratch/phase6-run3-cp4-full.json`.

Every export browser case passed: keyboard/options persistence, light visual, dark visual, all nine resolution/quality combinations with MP4 video/audio, cancel/no-download/second export, and font/container/comparative-frame verification. Existing export snapshots were untouched. The four new browser cases save settings candidates only; no baseline is created/promoted. All were visually inspected: readable copy/actions, blank password field after save and a dialog that fits desktop/mobile. Exact candidate names, all **PENDING owner approval**, under `scratch/phase6-run3-settings-candidates/`:

- `own-key-settings-light-desktop-win32.png`
- `own-key-settings-light-mobile-win32.png`
- `own-key-settings-dark-desktop-win32.png`
- `own-key-settings-dark-mobile-win32.png`

The browser gate used the existing local Auth stub and disabled Next env-file loading. No real key was entered: only a non-secret test sentinel. Generated export artifacts were preserved as `scratch/phase6-run3-cp{1,2,3,4}-exported.mp4` and the tracked scratch output restored. Guard byte identity, final scope/status and clear ports are checked before the evidence commit and reported in chat.

### 17.6 Owner handoff, unverified work and NOT RUN

The names-only manifest adds server-only PROVIDER_KEY_ENCRYPTION_KEY and OWN_KEY_ENABLED for independently configured Preview and Production; Edge needs neither. Owner must review/apply the draft only with separate authorization, securely generate a different random 32-byte base64 master per environment, deploy disabled, verify disabled behavior, then explicitly enable and test. Verify real RLS with two accounts and service/client roles, cascade after account deletion, encrypted storage, own/shared quota accounting, reservation/concurrency barriers, remove/replacement races, real Google validation and error classification, own-key primary/fallback billing and sanitized own-category Sentry delivery. Protect/back up the encryption secret and plan rotation before changing it. Later final concurrency/5G/Cron/device gates remain deferred until after Phase 6 and the font add-on.

Offline tests cannot prove real Vercel secret handling, actual provider rejection codes/model permissions/billing, distributed rate limits, SQL concurrency/RLS/cascade/rollback, live Sentry delivery or actual mobile memory/background behavior. They also cannot prove real verification time on a four-minute phone export. Existing hosting/Sentry owner steps and free-plan limitations from section 16 remain pending and unchanged.

NOT RUN: migration apply/rollback or any database SQL; real-project Supabase CLI; real Google/Gemini/Auth/Storage/Sentry calls; Vercel environment/account changes; key generation or encryption-master rotation; live two-account/RLS/quota/concurrency/removal/cascade tests; production-CSP/full non-export browser suites; actual phone export; later final gate; deployment or push. Local migration scaffolding/static tests and mocked servers are the only database/provider-adjacent work. No env file values were opened or printed. No real key, secret, token, DSN or onboarding code was written to files, commits, logs, screenshots or evidence. Synthetic test fixtures are explicitly non-secret. No visual baseline was promoted.

## 18. Phase 6 Run 3B: account menu and API key popup redesign (2026-10-30)

UI only. The redesign began with a clean tree at 870198b. An initial targeted Vitest run stopped at 11 failures with no commit; this continuation was explicitly authorized to diagnose and fix them. The implementation commit is **d837f7e**. The evidence commit hash and final clean status are reported in chat. No SQL, API route, provider validation, encryption, storage, executor, auth rule or feature flag was changed. The feature still defaults off.

### 18.1 Diagnosis and exact fixes

Conclusion **(ii): the arrow handler's item list changes the order**, not the JSX position hypothesis. Before modifying code, a temporary in-memory Vite transform printed only fixed control names/types/disabled/dialog membership while running the existing failing account test. It did not write diagnostic code into a source file or print any input values or email. The JSX already placed ProviderKeySettings before Theme. Actual DOM control order was:

1. Gemini API key / Shared key row.
2. Closed-dialog controls: Close dialog, password input (reported only as key input), Show API key, Close, Save key.
3. Theme radios: System, Light, Dark.
4. Sign out.

The handler queried `input:not(:disabled), button:not(:disabled)` and excluded controls inside dialog. In this test environment that compound query produced **System, Light, Dark, key row, Sign out**, despite the DOM order above. ArrowDown from the key row therefore focused Sign out. This establishes the observed selector-list ordering problem locally; it does not claim that every browser selector engine has the same behavior. Report: `scratch/phase6-run3b-menu-diagnosis.json`. The diagnostic selected one existing test; its other four cases were filtered out, not newly skipped in source. The expected diagnostic failure was not a normal gate retry.

The initial-focus and arrow lists now query `input, button` in DOM order, then filter disabled controls and controls inside dialog. Header, API key row, Theme and Sign out have the same DOM and visual order; no CSS order or flex-direction reordering is used. Strict assertions retain ArrowDown to the first Theme radio, add ArrowUp back to the key row and both-end wrapping, and verify disabled header/Theme/Sign out order with no key row.

The ten shared-helper failures came from the dialog title and input having the same accessible label. Changed selector sites only: ProviderKeySettings.test.tsx shared open() uses getByLabelText with selector input; its flag-off queryByLabelText uses the same restriction; the Playwright input locator intersects the exact labelled locator with input. The Gemini API key dialog title was not renamed to evade ambiguity. All ten previously blocked tests executed and passed after the fix.

Visual inspection then found a separate mobile layout defect that the first green browser run had not asserted: the avatar-anchored menu extended left of the viewport and clipped the header and Theme label. Only the enabled mobile menu now uses fixed viewport positioning with 16 px side margins, bounded height and overflow scrolling. Added strict browser bounds and Sign out visibility checks. The original clipped mobile images are preserved under `scratch/phase6-run3b-before-mobile-fix/`; all gates were rerun after the actual CSS/test change, not retried unchanged until green.

### 18.2 Behavior, security and expectation changes

Enabled status renders an avatar/email header with ellipsis truncation, key-icon row and text-bearing shared/active/rejected chip, then existing Theme and Sign out. Disabled, failed HTTP, network, invalid JSON or disabled payload hides the key controls and retains the previous header/Theme/Sign out menu. The popup has a subtitle and one labelled API key section, status card, three-step guide, Show/Hide button with aria-pressed, Save key or Replace key, Remove key confirmation and Close. No Fonts content or placeholder was added. Existing ModalDialog and Button implementations are untouched.

The input stays uncontrolled: only its element is read on submit, it is cleared immediately before transport, and Show/Hide stores only a boolean and toggles type. Submit/close reset visibility to password. No key value is placed in React state, props, persistence or a URL. The existing safe rejected/rate-limit/unavailable error vocabulary and transport contract are unchanged. Candidate screenshots are taken only with blank input; fixtures are non-secret sentinels. CSS uses existing tokens, large tap targets, scrollable bounded dialogs and reduced-motion rules. The 390x480 browser check is a constrained viewport simulation, not proof with a real software keyboard.

Every changed existing test expectation is intentional UI structure/label adaptation:

- Menu/dialog Settings becomes Gemini API key; menu lookup uses a prefix because its accessible name also includes the status chip.
- Input label remains Gemini API key; input-specific selection disambiguates the identically titled dialog.
- Save becomes Save key before saving and Replace key after saving. The original enabled-after-completion assertion is retained on Replace key.
- Remove becomes Remove key; the second removal button is selected within the confirmation group so the destructive confirmation remains explicit.
- Focus-trap last action Save becomes Save key; wrap-to-Close dialog, Escape, closed state and focus return assertions remain.
- Existing Playwright menu/dialog/save selectors follow those same labels; input-empty, exact own status and Escape/focus-return assertions remain. Candidate output moves to the Run 3B folder and expands to all requested states; it is never a snapshot promotion.

No existing AccountMenu behavior assertion was removed. Its fetch setup now uses a deterministic disabled-status mock and restores globals after each test. Added tests cover three chip texts, four status-error/disabled cases, Show/Hide attributes and immediate clearing while transport is pending, Save/Replace labels, guide link attributes, one labelled section/no Fonts, rate-limit safe copy, long email classes/header ordering and both keyboard wrap directions. The existing SignOutButton act warning remains non-failing and was not suppressed.

### 18.3 Ordered gates and allowlist

Final implementation gates, in order: full-project tsc PASS; lint PASS; four unchanged guards **14/14**; git diff --check PASS; targeted Vitest **24/24** (15 provider-key UI, five AccountMenu, one ModalDialog, three SignOutButton); full Vitest **3,147 passed / 54 skipped**, **+12** from 3,135 with zero tests deleted; settings Playwright **4/4**; export Playwright **6/6**. Both export-options snapshots passed unchanged. All nine export resolution/quality combinations, cancel/no-download/second-export and font/container/comparative-frame proof passed. Final reports: `scratch/phase6-run3b-{guards,targeted,full}-final.json`, `scratch/phase6-run3b-settings-playwright-final.json`, `scratch/phase6-run3b-export-playwright-final.json`. Earlier diagnostic/initial reports are preserved separately. Tests disabled real env loading and live opt-ins; browser tests used the existing local Auth stub and mocked settings transport.

Implementation allowlist and actual commit match exactly six files: `components/auth/AccountMenu.tsx`, `components/auth/AccountMenu.test.tsx`, `components/auth/ProviderKeySettings.tsx`, `components/auth/ProviderKeySettings.test.tsx`, `components/auth/ProviderKeySettings.module.css`, `tests/own-key-settings.spec.ts`. Evidence allowlist is only this file, append-only. No tracked PNG, backend or SQL change exists relative to 870198b. Guard files are byte-identical to HEAD. Generated export output is preserved in `scratch/phase6-run3b-exported-final.mp4`; the tracked scratch output was restored. Evidence-only typecheck/lint/guards/diff/scope checks and final ports/status are reported in chat; full/browser suites are not repeated for prose-only edits.

### 18.4 Visual candidates: PENDING owner approval

All 28 states were inspected through contact sheets, with full-size inspection of the corrected mobile menus and removal confirmation. The final mobile bounds checks pass. No tracked snapshot was touched or promoted. The four earlier `scratch/phase6-run3-settings-candidates/own-key-settings-{light,dark}-{desktop,mobile}-win32.png` images remain preserved and are **superseded** by this redesign. Exact new candidate paths:

- `scratch/phase6-run3b-settings-candidates/own-key-menu-closed-dark-desktop-win32.png`
- `scratch/phase6-run3b-settings-candidates/own-key-menu-closed-dark-mobile-win32.png`
- `scratch/phase6-run3b-settings-candidates/own-key-menu-closed-light-desktop-win32.png`
- `scratch/phase6-run3b-settings-candidates/own-key-menu-closed-light-mobile-win32.png`
- `scratch/phase6-run3b-settings-candidates/own-key-menu-open-dark-desktop-win32.png`
- `scratch/phase6-run3b-settings-candidates/own-key-menu-open-dark-mobile-win32.png`
- `scratch/phase6-run3b-settings-candidates/own-key-menu-open-light-desktop-win32.png`
- `scratch/phase6-run3b-settings-candidates/own-key-menu-open-light-mobile-win32.png`
- `scratch/phase6-run3b-settings-candidates/own-key-popup-active-dark-desktop-win32.png`
- `scratch/phase6-run3b-settings-candidates/own-key-popup-active-dark-mobile-win32.png`
- `scratch/phase6-run3b-settings-candidates/own-key-popup-active-light-desktop-win32.png`
- `scratch/phase6-run3b-settings-candidates/own-key-popup-active-light-mobile-win32.png`
- `scratch/phase6-run3b-settings-candidates/own-key-popup-error-dark-desktop-win32.png`
- `scratch/phase6-run3b-settings-candidates/own-key-popup-error-dark-mobile-win32.png`
- `scratch/phase6-run3b-settings-candidates/own-key-popup-error-light-desktop-win32.png`
- `scratch/phase6-run3b-settings-candidates/own-key-popup-error-light-mobile-win32.png`
- `scratch/phase6-run3b-settings-candidates/own-key-popup-no-key-dark-desktop-win32.png`
- `scratch/phase6-run3b-settings-candidates/own-key-popup-no-key-dark-mobile-win32.png`
- `scratch/phase6-run3b-settings-candidates/own-key-popup-no-key-light-desktop-win32.png`
- `scratch/phase6-run3b-settings-candidates/own-key-popup-no-key-light-mobile-win32.png`
- `scratch/phase6-run3b-settings-candidates/own-key-popup-rejected-dark-desktop-win32.png`
- `scratch/phase6-run3b-settings-candidates/own-key-popup-rejected-dark-mobile-win32.png`
- `scratch/phase6-run3b-settings-candidates/own-key-popup-rejected-light-desktop-win32.png`
- `scratch/phase6-run3b-settings-candidates/own-key-popup-rejected-light-mobile-win32.png`
- `scratch/phase6-run3b-settings-candidates/own-key-popup-remove-confirmation-dark-desktop-win32.png`
- `scratch/phase6-run3b-settings-candidates/own-key-popup-remove-confirmation-dark-mobile-win32.png`
- `scratch/phase6-run3b-settings-candidates/own-key-popup-remove-confirmation-light-desktop-win32.png`
- `scratch/phase6-run3b-settings-candidates/own-key-popup-remove-confirmation-light-mobile-win32.png`

Inspection contact sheets are QA aids, not baselines. The approval candidates are the 28 PNGs above, not the initial clipped copies.

### 18.5 Link verification and limits / NOT RUN

Google's official Gemini API-key documentation links its Create or view a Gemini API Key action to `https://aistudio.google.com/apikey`: https://ai.google.dev/gemini-api/docs/api-key . That exact destination was confirmed read-only; it redirects to Google sign-in. The signed-in AI Studio page, permissions and key-creation workflow are **UNVERIFIED**. The product link uses target _blank and rel noopener noreferrer, with strict tests for all attributes. No account login or credential was used to verify it.

NOT RUN: real Google key creation/validation/billing; signed-in AI Studio; real device or native software keyboard; full non-settings/non-export Playwright suites; hosted/live Auth, Storage or Sentry checks; SQL, migration apply/rollback or Supabase CLI; server/route or encryption changes; deployment or push. No env file values were opened or printed. No real key, secret, DSN, token or onboarding code was written to any file, commit, screenshot, log or evidence. Only synthetic fixtures were used. No assertion weakening, new skips, deleted tests, timeout increase or baseline promotion. Owner visual approval remains pending; actual phone keyboard and hosted behavior remain outside these offline tests.

## 19. Phase 6 Run 3C: corrections to the unapplied own-key draft (2026-10-30)

Started clean at 40c9bda. Implementation commit **8437829** contains exactly the four declared files: `supabase/migrations/20261030054228_phase6_run3_provider_keys.sql`, `supabase/rollback/phase6_run3_provider_keys_rollback.sql`, new `supabase/verification/phase6_run3_readonly.sql`, and `lib/security/providerKeysMigration.test.ts`. This separate evidence commit allows only this append. No SQL was executed, including the read-only report; the migration and rollback remain drafts, and the feature remains disabled.

The migration now copies the exact latest Phase 5F cleanup_expired_jobs definition, retaining its signature, return columns, deletion gate, batching, row locks/SKIP LOCKED, expiry/cleanup fields, empty search_path, five-second lock timeout, security-definer behavior and service-only grants. Its sole accounting correction projects usage_reservation_released_at and guards both the daily-counter decrement and release-marker assignment on that marker being null. Already-released jobs, including own jobs with the marker set at reservation, keep their counters and marker unchanged. A static exact-text comparison permits only that projection/accounting delta; real shared-job equivalence is not claimed runtime-proven. The own reservation active-key check now follows the completed idempotency replay/conflict branch: existing own replays/conflicts are decided first, while only new reservations can return OWN_KEY_UNAVAILABLE for a missing active key.

Rollback retains both refusal checks and restores the exact Phase 5F cleanup function before any new object is dropped, with its original security/settings/grants. The new SELECT-only report returns check_name/status/detail rows for table existence/RLS, zero policies, PUBLIC/anon/authenticated table and column ACL denial, effective client denial, service CRUD, text/not-null/shared-default key_mode and its exact validated constraint, the three own functions' settings and service-only execution (apart from their inherent owner privileges), corrected cleanup guard/body hash, and zero own jobs before enablement. It reports catalog metadata and counts only, never provider-key values. The expected corrected cleanup body MD5 is `50756e2f1aa347bb97d038156088b807`; an old Phase 5F body-hash report will intentionally flag this later correction. The zero-own-jobs check is a pre-enable check, not a perpetual invariant after enablement.

Ordered implementation gates all passed: full-project tsc; lint; unchanged four guards **14/14**; git diff --check; targeted static Vitest **82/82** (12 own-key, 63 Phase 5F deletion, six storage-cleanup, one verification syntax); full Vitest **3,152 passed / 54 skipped**, **+5** against 3,147, zero deleted tests; export Playwright **6/6**, with both tracked visual baselines unchanged. All seven original provider-key tests remain; the former blanket no-replacement assertion now requires exactly the authorized cleanup replacement, and the exact security-definition count rises from three to four. Five added tests cover exact forward delta, replay/key-check order, exact rollback restoration, single-statement read-only verification, and catalog/hash coverage. Reports: `scratch/phase6-run3c-{guards,targeted,full}.json` and `scratch/phase6-run3c-export-playwright.json`. Generated MP4 is preserved as `scratch/phase6-run3c-exported.mp4`; tracked scratch output was restored. Evidence-only typecheck/lint/guards/diff/scope checks and final clear ports/status are reported in chat; no repeated full/browser run is needed for prose alone.

Static tests cannot prove PostgreSQL parsing/execution of these definitions, actual counter/replay behavior, locking/deadlocks/concurrency, inherited-role behavior or RLS isolation with two accounts. The catalog report itself remains unexecuted and must be reviewed and run by the owner only after separate application authorization. NOT RUN: any SQL, migration apply/rollback, read-only catalog report, Supabase CLI or real-project connection, live RLS/two-account/locking checks, provider requests, deployment or push. No env values were opened or printed; no secret, key, DSN or token was written. Guard files remain byte-identical to HEAD; no assertion weakening, new skips, deleted tests, timeout bumps, retries-until-green or snapshot promotion.


## 20. Phase 6 Run 3E: provider-key server fault reporting (2026-10-30)

Implementation commit **fdfee2b** contains exactly the five declared files: lib/monitoring/config.ts, lib/monitoring/schema.ts, lib/monitoring/monitoring.test.ts, lib/providerKeys/settings.ts and lib/providerKeys/settings.test.ts. This evidence append is a separate commit allowing only Test/evidence/phase6_stageA.md.

The provider_key_settings source maps to runtime_server. Only KEY_UNAVAILABLE and KEY_VALIDATION_UNAVAILABLE are newly allowlisted; KEY_INVALID, KEY_REJECTED, KEY_CHANGE_RATE_LIMITED and fixed pre-check responses are not reported. PUT/DELETE fault handling schedules one report containing only the fixed code, method, request stage and numeric 503 status. GET and successful changes do not report through this boundary. No Request, Response, body, headers, cookies, key, raw error/message, provider body or account identifier is passed. Numeric status and PUT/DELETE method survive both sanitizers; unknown values are dropped. Existing reporter metadata, deduplication and budget rules remain unchanged.

Reporting uses after from next/server, supported by the installed Next.js documentation. The callback catches reporter failures; if after throws outside a request scope, the same safe callback runs without awaiting it. Thus the response path no longer waits for the existing Sentry capture/flush. The shared reporter still awaits flush(1000), subject to its 1500 ms sink deadline. Its implementation and every other route are unchanged. Tests partially mock next/server with importOriginal and a typed vi.hoisted after mock; other exports are preserved and the mock is reset between tests. Captured callbacks prove scheduling occurs once after the response has returned, then reporting runs once. Mocked out-of-scope throws exercise fallback. PUT and DELETE each return unchanged 503 bodies and no-store headers even when the reporter never resolves; scheduled rejections and fallback synchronous/rejected failures are swallowed. Request-body/header/cookie/thrown-message sentinels never reach the sanitized transport event. Tests exercise mocked scheduling and fallback, not a real Next.js post-response lifecycle.

Ordered gates passed: full-project tsc --noEmit; lint; four unchanged guards 14/14; git diff --check; targeted Vitest 166/166 (settings 67, monitoring 95, integration 4); full Vitest ONCE, 3208 passed / 54 skipped, +42 passed against 3166 / 54, zero deleted tests. All guard files are byte-identical to the starting HEAD. Earlier 3E assertions remain intact; the unsupported ESM namespace spy setup was replaced with the module mock, without product changes in that continuation.

Earlier diagnostic history: one full run failed ProjectsDashboard.test.tsx:235, the strict focus assertion in "inserts the returned copy first without refetch/navigation, suppresses re-entry and focuses status"; focus remained on body although the success status rendered. The dashboard passed alone 19/19, passed on clean HEAD 1da4a85 (full suite 3166 passed / 54 skipped), and passed on this implementation tree 19/19 during the final full suite. Case (iii): failure observed only in the earlier full run; order/load/timing cause is not proven, and no cross-file leak was established. The diagnostic stash/pop restored the exact original diff and status hashes. ProjectsDashboard.test.tsx was never edited. No retries-until-green, assertion weakening, new skips, deleted tests or baseline changes.

Offline tests cannot prove real Sentry delivery, post-response callback execution or flush survival on Vercel, serverless lifetime guarantees, or real Google/provider/database behavior. NOT RUN: live Sentry/Google requests, hosted or production checks, build, Playwright/browser/device suites, repeated full-suite runs in this continuation, SQL or Supabase commands, migration application/rollback, deployment or push. No env values were opened or printed; no real key, secret, DSN or token was written. Only synthetic fixtures were used.


## 21. Phase 6 Run 4: shared-provider telemetry and GET settings faults (2026-10-30)

Implementation commit **19e8e18** contains exactly the seven declared files: lib/monitoring/config.ts, lib/monitoring/schema.ts, lib/monitoring/server.ts, lib/monitoring/monitoring.test.ts, lib/monitoring/integration.test.ts, lib/providerKeys/settings.ts and lib/providerKeys/settings.test.ts. This append is a separate evidence-only commit. The continuation changed only the two callback-capture tests: arrays accept callbacks returning unknown and completion is awaited through Promise.resolve. The GET fixture releases its stalled reporter only after the unchanged response/once-only assertions so completion can be awaited without hanging. No production code changed during the type-fix continuation.

Before continuation edits, HEAD was 0d1077b and the exact seven-file tree was verified. Recorded SHA-256: git diff = 58f43aed7f65f149c2f55b4fcfe351af11797e89bb0085d66be5fcd7acbcbfbc; git status --short = 1f194c7f16123bfc848cf4f9076ca9d24a76ee7d61f598776e5479bffc02853f.

Read-only audit: lib/transcription/executor.ts:475-485 classifies ordinary Google HTTP failures as PROVIDER_FAILED; timeouts become PROVIDER_TIMEOUT, budget exhaustion PROVIDER_BUDGET_EXHAUSTED. providerRetry.ts:8-14 retries 429 and selected 5xx statuses, not 401/402/403/404. safeTranscriptionError.ts:95-97,164-170 retains numeric upstream/provider status. Finalize/retry route.ts:42 call terminal reporting; before Run 4 its helper awaited reporting and included own jobs.

Telemetry-only mapping is central in lib/monitoring/config.ts:28-36 and applied in server.ts:25-30 for PROVIDER_FAILED, PROVIDER_TIMEOUT and PROVIDER_BUDGET_EXHAUSTED: 401/403 -> SHARED_KEY_REJECTED; 402/429 -> SHARED_KEY_CREDITS_OR_QUOTA; 404 -> SHARED_MODEL_UNAVAILABLE; 500-599 -> SHARED_PROVIDER_UNAVAILABLE. A timeout without a retained numeric status stays PROVIDER_TIMEOUT; with a retained mapped status, that status mapping takes precedence. Other statuses retain the existing fixed job code. A 404 is a coarse model-unavailable classification; no Google body is parsed to determine model eligibility. Executor, database and HTTP job-result codes are unchanged.

Terminal reporting now snapshots only code, numeric providerStatus when valid, and key_mode shared (server.ts:31-32). Existing sanitization adds fixed category/stage/cause defaults and allowlisted release/environment metadata. It keeps the once-per-job local fence plus existing fingerprint dedupe, repeat summaries, caps and budget estimates: one first full event per code/window, repeats counted and summarized. It does not emit per provider attempt. server.ts:22 excludes explicitly marked own jobs before scheduling. The helper calls after(send) at server.ts:37, with a caught, non-awaited fallback at :38; the callback catches reporter failures. Finalize/retry still await this immediately settling scheduling helper, not the Sentry flush. In production these calls originate inside Route Handlers after executor completion, where Next request scope is expected; tests use a controllable next/server module mock and exercise scheduling plus out-of-scope fallback, not an actual hosted after lifecycle.

IMPORTANT LIMIT: universal own-job suppression is NOT established. Finalize/retry route.ts:24 omit key_mode when OWN_KEY_ENABLED is off; existing own jobs can therefore lose the marker before route.ts:42 defaults to shared. These routes also retain generic executor_setup reporting at :48, and reservations/route.ts:131 still reports reservation_own errors. Those paths were outside the seven-file change and the type-only continuation explicitly prohibited production edits. Correctly marked own terminal failures are suppressed, but this is not proof that own-key-related failures are absent from every existing reporting path. Further route/mode propagation work and tests are required before claiming that broader requirement complete.

GET settings faults KEY_UNAVAILABLE and KEY_VALIDATION_UNAVAILABLE now use the same after/fallback scheduler as PUT and DELETE. GET is allowlisted through both monitoring sanitizers. Success, feature-off, auth/user errors, invalid origin and rate-limit responses remain excluded. Status, fixed response bodies and no-store headers are unchanged.

Deliberate expectation changes: the shared/own three-attempt terminal test now expects no event or scheduling for own mode, and shared mode expects the new SHARED_PROVIDER_UNAVAILABLE code with exactly the restricted payload (providerAttempts/model/correlation/stage are no longer forwarded). The former does-not-report-GET-fault test now expects one GET fault report while still asserting successful changes do not report. Schema round-trip cases now include GET, and the rejected-method case uses PATCH instead of GET. No assertions were weakened and no tests deleted.

Ordered gates passed: full-project tsc --noEmit; lint; unchanged four guards 14/14; git diff --check; targeted Vitest 205 passed (settings 71, monitoring 99, integration 25, existing finalize route file 10, including retry coverage); full Vitest ONCE 3237 passed / 54 skipped, +29 added against 3208 / 54, zero deleted. ProjectsDashboard.test.tsx passed 19/19 and was untouched. All four guards are byte-identical to HEAD. Tests cover each mapped status, dedupe/summary, explicitly marked own suppression, sentinel scrubbing, exact callback snapshot and scheduling, and unchanged finalize/retry outcomes with stalled/rejected/throwing reporters. Existing retry-route coverage is in the finalize route test file; no separate retry route test file was created.

Unit tests cannot prove real Google responses, actual billing/quota/model eligibility, real Sentry delivery, cross-instance quota/dedupe guarantees, actual Next request scope execution, post-response flush survival or serverless lifetime on Vercel. NOT RUN: real Google/Sentry/provider/database calls, build, Playwright/browser/device/live checks, repeated full suites, SQL or Supabase commands, migration application/rollback, deployment or push. No env values were opened or printed; no real key, secret, DSN or token was written. Synthetic fixtures only. No skips, retries-until-green, timeout bumps or baseline promotions were introduced.


## 22. Phase 6 Run 5: private font import and flag-off effect stability (2026-10-30)

Implementation commit **8726b52** contains exactly the 35-file allowlist below (the approved 34 plus the declared EditorClient.fontStability.test.tsx). This append is a separate evidence-only commit. FONT_IMPORT_ENABLED is server-only and enables the feature only for the exact string "true"; default off. app/editor/page.tsx adds only its import and boolean prop. No public environment variable was added, and no env file was opened.

The initial audit found separate English and Sinhala font choices already supported by the shared renderer. Registry and pure document/preset validation now accept user-font:<64 lowercase hex SHA-256> references without network/database lookup. Missing or disabled imports use existing render-time fallback and show notices; the stored fontFamily and sinhalaFontFamily survive load, missing registration and autosave unchanged. Built-in catalog data, binaries, renderer, style engine, FM converter/mappings/golden sentences and their existing tests remain untouched. Existing SQL document saving does not validate font IDs; no existing SQL function was changed.

Built: owner-scoped list/upload/bytes/delete routes; bounded streaming upload, same-origin mutation checks and rate limiting; 20-font account cap, duplicate hash rejection and license attestation; Unicode script/partial coverage detection; explicit legacy choice, converted golden preview and approval; browser FontFace check before upload; lazy list fetch only on Fonts opening or a project reference; imported picker entries; exact-byte editor/export loading with hash verification and cache. TTF/OTF only, 4 MiB, 256 tables, 16,384 glyphs. Stored/served bytes are exactly the upload, not rewritten, subsetted or re-encoded.

opentype.js **2.0.0**, exact-pinned, MIT, 3,642,174 installed bytes, parses in a bounded Node worker with a two-second budget. Directory checks precede parsing; worker startup/package failures fail closed as FONT_VALIDATION_UNAVAILABLE, invalid input as FONT_INVALID, budget expiry as FONT_PARSE_TIMEOUT. Synthetic OTF/TTF positive controls and single-corruption variants pass, including truncated directory/file, bad offsets, huge table count, zero cmap and missing required tables. The 16,384-glyph synthetic fixture is 481,980 bytes and parsed in about 79 ms in the targeted run. The earlier PRE empty-string/key-set bug was corrected without changing mappings. Parser diagnostics are not returned to clients.

Draft SQL only: migration 20261030110000_phase6_run5_user_fonts.sql adds the account table, owner-path and kind/script constraints, RLS, zero metadata client policies/direct grants, private bucket with restrictive client denial, and four owner-scoped service-only SECURITY DEFINER RPCs with empty search_path and lock timeout. Rollback refuses populated rows/objects. The verification file is SELECT-only. Static tests include mutations of grants, RLS, search_path, policies, bucket privacy, kind/script constraints, comment stripping and rollback refusal. Static inspection found no local-variable/record/OUT-parameter versus alias clash in the four functions or rollback DO block. No SQL was executed or applied.

All four route methods are exercised through their real factories: signed-out fixed AUTH_REQUIRED before repository/Storage access; mutation origin/rate rejection; all methods disabled for unset, empty, false, TRUE, leading-space true and 1; owner-only bytes with private immutable caching, correct font MIME and nosniff. The route inventory loop remains unchanged; only its count and explicit new-path assertions extend its scope. Its source-text checks alone do not prove authentication semantics.

CSP fix: StyleInspector already applies loaded families by ref/CSSOM. FontImportDialog uses that same pattern, renames the loaded face to Imported_<hash>, and has no JSX style attribute. Tests assert the actual applied family, exact existing converter runs, pending/rejected loading and explicit approval; a no-op CSSOM setter causes the same family assertion to fail. Static token/CSP settings were not changed.

Continuation 11 proved excess effect work before fixing: the real EditorClient Profiler test recorded 4 committed renders / 3 font-effect runs in each of two settle samples and failed the <=2 effect bound. It did NOT demonstrate unbounded JSDOM growth. The hook's fresh disabled [] was an editor effect dependency. Each effect schedules legacyFontStatus loading, then loaded/error; these fixed strings can still cause redundant renders when dependencies change. A single frozen EMPTY_FONTS and memoized hook result now keep unavailable/disabled values stable; refresh already uses useCallback. No additional EditorClient production change was needed. After: 3 renders / 1 effect run, stable. A test-only wrapper restores the old fresh array and reproduces 4/3, failing the identical bound. Hook identity, lazy fetch and project-reference tests pass. The scan found no other new dependency cycle: dialog ref handlers and inspector callbacks are not effect dependencies; fontLoader has no React effects. No production diagnostic override was added.

Earlier browser trace reproduced setInputFiles itself timing out with no page/console error and zero font-list requests. Its baseline worktree could not start because Turbopack rejected the external dependency junction; no baseline pass was established and the temporary worktree was removed. After the identity fix, the same single case passed in 9.0 seconds; then the full export suite passed once, 6/6: keyboard/options, light visual, dark visual, nine resolution/quality outputs, cancel/no-download/second export, and app-font/container/comparative-frame proof. Both tracked snapshots are unchanged. This provides regression evidence, not a CPU profile proving an infinite browser loop.

Final ordered gates after Playwright: full-project tsc, lint, unchanged four guards 14/14, git diff --check, static token check 3/3, targeted Vitest 288/288, route inventory 45/45, full Vitest ONCE **3376 passed / 54 skipped**, **+139** against 3237/54, zero existing tests deleted. New test files contain 139 cases in total; the existing inventory test is the only existing test file modified. No assertion weakening, new skips, timeout bumps or snapshot changes. Reports remain ignored under scratch/run5-c11-{proof,targeted,full,export}.json, with the intentionally red pre-fix proof retained as run5-c11-before.json. Existing JSDOM act/media warnings remain; no test failure was hidden.

Cannot prove: real RLS with two accounts; real Storage and crash/partial-failure behavior; real export rendering with an imported font; real browser production-CSP behavior for the import preview; Vercel output tracing, worker startup and the two-second budget on Preview. OTS-level sanitization is NOT performed server-side. Fonts are private to the owner and browsers apply their own sanitizer. Font glyph coverage does not prove Sinhala glyph shapes or licensing; explicit legacy approval/attestation remains required. Additive next.config external-package/tracing configuration is unverified in a production build; Sentry options are unchanged.

NOT RUN: next build (an env/network-free production build was not established), real database/Storage/two-account checks, SQL/Supabase commands, migration apply/rollback, actual imported-font browser export/production-CSP/device/Preview tests, provider/Sentry calls, baseline worktree in continuation 11, deployment or push. Only existing local Auth stubs and synthetic font fixtures were used. No env values or real keys were opened/printed, no secret was written, no SQL was applied, and nothing was deployed or pushed.

Implementation allowlist equals actual:
```text
package.json
package-lock.json
next.config.ts
app/editor/page.tsx
lib/userFonts/config.ts
lib/userFonts/types.ts
lib/userFonts/validation.ts
lib/userFonts/validation.test.ts
lib/userFonts/opentype.d.ts
lib/userFonts/repository.ts
lib/userFonts/actions.ts
lib/userFonts/actions.test.ts
lib/userFonts/client.ts
lib/userFonts/client.test.ts
lib/userFonts/useImportedFonts.ts
lib/userFonts/routeBoundary.test.ts
lib/fonts/fontInventory.ts
lib/fonts/fontLoader.ts
lib/captions/document.ts
lib/captions/presets.ts
app/api/user-fonts/route.ts
app/api/user-fonts/[hash]/route.ts
components/editor/FontImportDialog.tsx
components/editor/FontImportDialog.module.css
components/editor/FontImportDialog.test.tsx
components/editor/StyleInspector.tsx
components/editor/EditorClient.tsx
components/editor/EditorClient.fontStability.test.tsx
tests/imported-font-persistence.test.ts
tests/imported-font-export.test.ts
tests/phase5-route-protection.test.ts
supabase/migrations/20261030110000_phase6_run5_user_fonts.sql
supabase/rollback/phase6_run5_user_fonts_rollback.sql
supabase/verification/phase6_run5_readonly.sql
lib/security/userFontsMigration.test.ts
```
Run 5 Follow-up A (2026-10-30), implementation 71795e4: imported picker/list separator placeholders changed to ASCII hyphens; three exact Sinhala/English/both label cases verify no question mark or non-ASCII character for ASCII-named fixtures; no other encoding artifact found, built-in names untouched; tsc/lint/guards 14/14/diff/targeted 25/25/route inventory 45/45/full Vitest once 3379 passed + 54 skipped (+3, zero deleted)/flag-off export Playwright 6/6 passed; snapshots unchanged, no SQL applied, no secret written, nothing deployed or pushed.
Run 5 Follow-up B (2026-10-31), implementation cd6c614: added the missing service-role detail column to the verification UNION; all 11 branches have three top-level columns; static quote/parenthesis-aware tests and a two-column in-memory negative control pass (not PostgreSQL execution proof); CRLF preserved, migration/rollback byte hashes unchanged; tsc/lint/guards 14/14/diff/targeted 21/21/route inventory 45/45/full Vitest once 3382 passed + 54 skipped (+3, zero deleted) passed; Playwright not required/not run; no SQL applied, no secret written, nothing deployed or pushed.
