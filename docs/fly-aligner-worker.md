# Fly aligner worker

CaptionDeck has two timing stages:

1. Gemini transcribes the audio and returns the final text plus approximate word
   times.
2. This worker receives that exact text, force-aligns it to the 16 kHz mono WAV
   with `MahmoudAshraf/mms-300m-1130-forced-aligner`, and returns per-word times.
   It never changes a letter of the text.

The worker is a separate Fly Machine with **no HTTP service**. Vercel starts the
Machine only when an alignment job exists, and the worker exits after
`ALIGNER_IDLE_EXIT_SEC` of an empty queue. Fly's `restart policy = "never"`
leaves the Machine stopped until the next job. There are no database credentials
in the worker; every call between the worker and Vercel is HMAC-signed.

## What is in `workers/aligner/`

| File | Purpose |
| --- | --- |
| `aligner_worker/runner.py` | Claim → download → align → complete/fail loop, watchdog, SIGTERM handling |
| `aligner_worker/bench.py` | Sizing benchmark: load, emission and alignment time, threads, peak RSS |
| `aligner_worker/model.py` | Background model load at boot |
| `aligner_worker/api.py` | Signed claim/complete/fail client with bounded retries |
| `aligner_worker/audio.py` | Streamed download with byte cap, WAV check, ffmpeg conversion, duration guard |
| `aligner_worker/align.py` | Colab-equivalent package sequence, id mapping and result validation |
| `aligner_worker/signing.py` | HMAC-SHA256 request signing/verification |
| `requirements.txt` | Exact pins from the tested Colab environment |
| `tests/` | Offline unit tests, signing vectors, golden fixture |

`tests/fixtures/golden_words.json` is the owner-confirmed Colab result for
`Test/test videos/full edited.mp4`. The media file is not committed and is not
part of the image.

## Contract (worker side)

Headers on every request:

```
X-Aligner-Timestamp: <unix seconds>
X-Aligner-Signature: <lowercase hex>
```

```
signature = HMAC_SHA256(
  secret,
  "v1:" + timestamp + ":" + METHOD + ":" + path + ":" + sha256hex(raw_body)
)
```

`path` is the URL path only. The receiver rejects timestamps more than 300 s
away and compares in constant time. Fixed vectors live in
`tests/fixtures/signing_vectors.json` for Run B's TypeScript tests.

Endpoints:

- `POST /api/internal/aligner/claim`
- `POST /api/internal/aligner/complete`
- `POST /api/internal/aligner/fail`

Network errors and 5xx are retried up to three attempts with a short backoff.
401/403/409/410 are final and never retried. A 409/410 on complete means the job
is gone; the worker logs it and moves on.

Failure codes: `audio_download_failed`, `audio_invalid`, `too_long`,
`alignment_failed`, `validation_failed`, `timeout`, `oom`, `internal`.

## Prerequisites

- Fly CLI (`flyctl`) and Docker.
- A signed URL to the source WAV, or a local copy, for a benchmark.
- An app-scoped Fly deploy token for Vercel (Run B uses it; never commit it).
- The model licence is **CC-BY-NC 4.0**. The owner accepted internal use. Do not
  redistribute the model; revisit the licence before any commercial use.

The image pins Python 3.13, `torch==2.14.1+cpu`, and
`ctc-forced-aligner` at commit
`64293cc6d711e57666c4a8b098e9fd93b381fd88`. The package builds a small C++
extension, so the builder stage needs `build-essential`; the final image only
needs `ffmpeg` (the package calls the `ffmpeg` CLI).

The model is baked into the image at revision
`49402e9577b1158620820667c218cd494cc44486` under `/opt/model`, and
`HF_HUB_OFFLINE=1` is set after the bake. A cold start downloads no model. Only
`safetensors` weights and the tokenizer/config files are fetched; the duplicate
`pytorch_model.bin` is deliberately not baked.

## Build the image

Build from `workers/aligner/` (that directory is the Docker context):

```powershell
# check with: docker build --help
docker build -t caption-deck-aligner:local .
```

The build runs two smoke tests: the model loads from `/opt/model`, and
`preprocess_text` returns one token per input word for a mixed
Sinhala/English sentence. A failing smoke test fails the build instead of the
first real job.

On Windows, installing `ctc-forced-aligner` directly into a local venv needs
Microsoft C++ Build Tools. The Linux image is the supported build path. The
offline unit tests do not need torch; the golden test needs the Linux image (or
a Linux host/WSL with a compiler and ffmpeg).

## Create the Fly app and secrets

The app name in `fly.toml` is `caption-deck-aligner`; it must equal
`FLY_ALIGNER_APP` on Vercel.

```powershell
# check with: fly apps create --help
fly apps create caption-deck-aligner
```

Set two runtime secrets. Never put either value in `fly.toml`, the Dockerfile,
or Git.

```powershell
# check with: fly secrets set --help
fly secrets set ALIGNER_SHARED_SECRET="<long random value shared with Vercel>" --app caption-deck-aligner
fly secrets set ALIGNER_API_BASE="https://<stable-production-domain>" --app caption-deck-aligner
```

`ALIGNER_SHARED_SECRET` must match Vercel. `ALIGNER_API_BASE` is the Vercel
base URL this Machine serves. `fly.toml` already sets the non-secret values:
`ALIGNER_IDLE_EXIT_SEC`, `ALIGNER_DATA_DIR`, `ALIGNER_MODEL_DIR`, `HF_HOME`,
`HF_HUB_OFFLINE`, `TRANSFORMERS_OFFLINE`.

## Region

Vercel functions run in `bom1` (Mumbai) per `vercel.json`. The owner chose Fly
`sin` (Singapore); `fly.toml` already says `sin`. Keep it unless a measured run
shows a better region. The Preview environment has no Machine and keeps
`ALIGNER_ENABLED` off. Check the live region list before changing anything:

```powershell
# check with: fly platform regions --help
fly platform regions
```

## Create exactly one Machine

The Machine runs at the owner's chosen size: `performance-2x` with 4 GB. The
first `shared-cpu-2x` size was throttled and was replaced in place (see
"Measured on Fly" below). Do not use `--rm` / `auto_destroy=true`: a destroyed
Machine cannot be started again. Do not add services.

```powershell
# check with: fly machine run --help
fly machine run registry.fly.io/caption-deck-aligner:<image-tag> `
  --app caption-deck-aligner `
  --region <region> `
  --vm-size performance-2x `
  --vm-memory 4096 `
  --restart no
```

The restart policy must be `no`/`never`. No `--http-service`, no
`--port`, no `--auto-stop-machines`. Record the machine ID.

Verify:

```powershell
# check with: fly machine status --help
fly machine status <machine-id> --app caption-deck-aligner
```

Expected: restart policy `no`/`never`, `auto_destroy=false`, and no services.
Also confirm the worker logs one JSON line per job and exits 0 when idle:

```powershell
# check with: fly logs --help
fly logs --app caption-deck-aligner
```

## Vercel environment

Production only. Preview has no Machine and keeps `ALIGNER_ENABLED` off. These
names are the final contract:

| Name | Meaning |
| --- | --- |
| `ALIGNER_ENABLED` | Feature flag, default **off**; only `true` enables enqueue/start |
| `ALIGNER_SHARED_SECRET` | Same HMAC key as the Machine |
| `FLY_API_TOKEN` | App-scoped Fly deploy token, server-only |
| `FLY_ALIGNER_APP` | `caption-deck-aligner` |
| `FLY_ALIGNER_MACHINE_ID` | The one worker Machine ID |

`ALIGNER_MAX_AUDIO_SEC` (default 300) is optional and must match the worker.
Vercel starts the Machine with a short-timeout
`POST https://api.machines.dev/v1/apps/{FLY_ALIGNER_APP}/machines/{FLY_ALIGNER_MACHINE_ID}/start`
inside `after()` and never lets that call block the transcription response.
Starting an already running Machine is safe.

On Fly, `ALIGNER_API_BASE` must be the stable Production domain. The
`/api/internal/aligner/*` routes must **not** sit behind Vercel Deployment
Protection, or the worker cannot reach them.

## Turn it off

Set `ALIGNER_ENABLED=false` in Vercel and redeploy (or update the environment).
In-flight alignment rows expire by themselves (30-minute deadline), and the
existing hourly cleanup deletes their audio. Transcription continues exactly as
before; the editor keeps Gemini timing and the alignment indicator disappears.

## Sizing procedure (measured, not guessed)

### Measured on Fly

Owner-measured on Fly in Singapore with the same 73.4 s clip at commit
3480656:

| Size | Memory | elapsedSec | emissionSec | modelWaitSec | peakRssMb | Notes |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| `shared-cpu-2x` | 4 GB | 793.6 | 702.7 | 84.0 | 2694.6 | First size; shared CPU throttled (5 ms per 80 ms per vCPU baseline) |
| `performance-2x` | 4 GB | 64.1 | 47.7 | 14.7 | 2695.4 | Same Machine ID; 2 threads; Machine uptime about 69 s |

Peak memory grows with clip length. A 99.1 s clip peaked at 3443 MB on the old
Machine, leaving about 650 MB of headroom at 4 GB; clips over roughly 2 minutes
may need more memory, and 8 GB is the next step for longer clips.

Update the existing Machine in place:

```powershell
# check with: fly machine update --help
fly machine update <id> --app caption-deck-aligner --vm-size performance-2x --vm-memory 4096
```

Start at `performance-2x` / 4 GB. The Colab probe (1 thread, fp32) measured about
114 s of emissions and 2.9 GB peak for 73 s of audio. A Docker Desktop run of
this image measured 40.9 s of emissions on 12 host CPUs and 2691.9 MB peak RSS;
those are **not** Fly numbers.

1. Create a throwaway Machine with the same image and `restart no`.
2. Put the sample WAV and a words JSON on it (`fly ssh console`, then `curl` the
   signed URL or upload with `fly sftp`; check each command's `--help`).
   ```powershell
   # check with: fly ssh console --help
   fly ssh console --app caption-deck-aligner --machine <throwaway-id>
   ```
3. Run the benchmark on the sample:
   ```bash
   /opt/venv/bin/python -m aligner_worker.bench --audio /tmp/sample.wav --words /tmp/words.json
   ```
4. Repeat with a 4-minute file. On the host:
   ```bash
   ffmpeg -stream_loop 3 -i sample.wav -t 240 -ar 16000 -ac 1 four-minutes.wav
   ```
   The benchmark prints `modelLoadSec`, `emissionSec`, `alignSec`, `threads`,
   `peakRssMb`, and `tailStretched`.
5. Choose memory from `peakRssMb` (leave headroom for model + activations) and
   confirm the time from `emissionSec` against the measured table above. The CPU
   size is already `performance-2x`; the next step for longer clips is 8 GB, not
   another CPU-size experiment. Destroy the throwaway Machine afterwards (check
   `fly machine destroy --help`).
6. Remove the audio from the throwaway Machine before destroying it.

## Cost method

`jobSeconds ≈ download + modelWait + emission + align + overhead`, plus the
idle tail (`ALIGNER_IDLE_EXIT_SEC`, currently 10 s) and boot time. The price per
second comes from Fly's current pricing page for the chosen `[[vm]]` size; the
owner reads that number. Do not hard-code a price here.

```
costPerJob ≈ (bootSec + jobSeconds + idleTailSec) × pricePerSecond
monthlyCost ≈ jobsPerDay × 30 × costPerJob
```

At about five videos a day, the idle tail and boot time dominate if the Machine
is started for every job; the worker exits promptly on purpose.

## One Machine per environment

Production has one Machine. Preview has no Machine and keeps
`ALIGNER_ENABLED` off, because the Supabase project is shared. If Preview ever
needs alignment, give it its own Machine, app name, `ALIGNER_API_BASE` and
`ALIGNER_SHARED_SECRET`; never let Preview claim Production jobs.

## Image updates and rollback

```powershell
# check with: fly auth docker --help
fly auth docker
# check with: docker tag --help
docker tag caption-deck-aligner:local registry.fly.io/caption-deck-aligner:<new-tag>
# check with: docker push --help
docker push registry.fly.io/caption-deck-aligner:<new-tag>
# check with: fly machine update --help
fly machine update <machine-id> --app caption-deck-aligner --image registry.fly.io/caption-deck-aligner:<new-tag>
```

Keep the previous tag. Rollback is the same `fly machine update` with the
previous image tag. `fly deploy` is not the path for this app: it may create or
replace Machines and HTTP services; use explicit `fly machine` commands instead.
Check every command's `--help` first.

## Licence and data handling

- Model licence: **CC-BY-NC 4.0**. Internal use accepted by the owner. The
  model is baked into a private image; do not publish the image or model files.
- The worker holds no Supabase credentials and never logs caption text, signed
  URLs, or secrets. Job logs contain ids, counts, timings, thread count and RSS.
- The temporary WAV lives under `ALIGNER_DATA_DIR` (`/tmp/aligner`) and is
  deleted in a `finally` block after every job.
- `tailStretched` is a metric flag for the known last-word artifact. It never
  edits word times.

## Not verified in Run A / Run B

- The image was built and the golden/bench runs succeeded locally in Docker on
  Windows. No Fly Machine, secret, app, region, or Machines API call was made.
- Fly's machine start/stop timing and the price per second were not measured.
  The 73.4 s clip was measured on Fly at commit 3480656; longer clips and 8 GB
  memory headroom remain unmeasured.
- The migration in Run B was written and checked as SQL text only; it was not
  applied to a database.
- Run B's editor flow was tested at unit/component level, not in a browser
  against Supabase and Fly.
