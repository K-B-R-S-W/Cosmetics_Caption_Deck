# Phase 3A.4 legacy rendering benchmark

Date: 2026-10-23
Status: **PASS on the measured local desktop; supported physical mobile measurement is PENDING (owner action).**

## Invariants

- The fixture and editor state are Unicode. FM key strings are created only as transient prepared-render data.
- Caption documents, history, autosave, SRT export and presets remain Unicode.
- Plain ASCII is not converted as an input flow. Latin fixture runs stay Latin/Inter runs.
- Mapping version 7 is used unchanged. Unsupported content remains visible through the existing warning and Unicode-fallback path.

## Fixture and method

`lib/legacyFonts/benchmarkFixture.ts` deterministically builds exactly 200 Unicode code points, 100 grapheme clusters and 50 alternating Sinhala/Latin converter runs. Its decomposed Sinhala source is canonically equivalent Unicode, not FM drawing text. Both rendering paths wrap it to two lines on a 1920x1080 canvas.

The development-only `/dev/legacy-benchmark` probe uses Chromium `performance.now()`: 60 converter, splitting and cache-invalidated layout samples; 120 paired cached-frame samples. Cold font load is one first call in a fresh page and is reported rather than gated.

```powershell
$env:RUN_LEGACY_BENCHMARK='1'
npm run test:legacy:benchmark
```

## Measured environment

- Browser: HeadlessChrome 153.0.8010.12 (`Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/153.0.8010.12 Safari/537.36`)
- Browser platform: Win32; logical processors: 12; reported memory: 16 GiB
- Viewport: 1280x720; render canvas: 1920x1080
- Captured at: 2026-10-23T09:19:20.794Z
- Physical mobile device/browser: **PENDING (owner action)**. Run the same probe on each supported mobile test device and append its unmodified result.

## Results

| Measurement | p50 | p95 | max | Result |
|---|---:|---:|---:|---|
| Converter | 0.1 ms | 0.3 ms | 0.6 ms | separately measured |
| Converted-run splitting | 0.0 ms | 0.1 ms | 0.2 ms | separately measured |
| FM width/layout measurement | 1.9 ms | 2.7 ms | 4.5 ms | separately measured |
| Unicode width/layout measurement | 2.2 ms | 3.6 ms | 4.9 ms | comparison |
| FM conversion + measurement, invalidated caches | 1.7 ms | 2.5 ms | 2.6 ms | **PASS: p95 <= 5 ms** |
| Warm font-loader cache hit | 0.0 ms | 0.1 ms | 0.2 ms | separately measured |
| FM cached frame draw | 0.1 ms | 0.1 ms | 0.2 ms | **PASS: p95 <= 26.7/13.3 ms** |
| Unicode cached frame draw | 0.1 ms | 0.1 ms | 0.2 ms | comparison |
| Paired FM-over-Unicode draw overhead | 0.0 ms | 0.1 ms | 0.2 ms | **PASS: p95 <= 3.3/1.7 ms** |

Cold first FM rendering-font load: **58.7 ms**. It includes the first local `FontFace` load plus `document.fonts.ready`; storage/cache dependence keeps it outside the frame gate.

The first probe exposed repeated growing-line and per-word measurement and recorded conversion plus measurement p95 14.1 ms. `prepareCaptionLayout` now prepares each unique word once and incrementally calculates wrapping. The post-fix final run above is the gate evidence.

## Gate summary

| Gate | Measured | Status |
|---|---:|---|
| Conversion + measurement p95 <= 5 ms | 2.5 ms | PASS |
| Added FM cached draw p95 <= 3.3 ms at 30 fps | 0.1 ms | PASS |
| Added FM cached draw p95 <= 1.7 ms at 60 fps | 0.1 ms | PASS |
| Total FM canvas p95 <= 26.7 ms at 30 fps | 0.1 ms | PASS |
| Total FM canvas p95 <= 13.3 ms at 60 fps | 0.1 ms | PASS |
| Supported physical mobile device | not measured here | PENDING (owner action) |

## Raw samples (milliseconds)

```text
converter = [0,0.3,0.1,0,0.1,0,0.1,0.2,0,0.1,0.1,0,0.1,0.1,0,0.2,0.1,0.1,0,0.1,0.3,0,0.1,0.2,0.1,0.2,0.1,0.2,0.1,0.1,0.1,0.2,0,0.2,0.2,0.1,0.2,0.2,0,0.3,0.2,0,0.2,0.2,0.1,0.3,0.1,0.1,0.2,0.1,0.2,0.1,0.1,0,0.2,0,0.1,0.1,0.6,0.2]
runSplitting = [0.1,0.1,0.2,0,0.1,0.1,0,0.2,0,0.1,0.1,0.1,0.1,0,0.1,0.1,0,0.1,0,0,0.1,0,0.1,0,0,0.1,0,0.1,0,0,0,0,0.1,0.1,0,0,0.1,0,0,0,0,0.1,0.1,0,0,0.1,0,0,0.1,0,0,0,0.1,0,0,0,0.1,0,0.1,0]
legacyWidthMeasurement = [2.7,1.8,1.7,2.2,2.2,1.7,2.7,2.5,1.9,1.9,2.5,2,2.1,2.2,1.7,2.3,2.8,1.9,1.8,1.8,3.2,2.2,2.2,2,1.8,2.1,2.3,1.8,1.6,1.8,2,1.7,1.6,2.1,1.8,1.5,1.7,2,1.8,1.7,1.7,2.1,2.1,1.8,1.8,2.2,1.7,4.5,2,1.8,1.7,2.1,1.7,1.8,1.9,1.8,1.9,1.7,1.7,1.7]
unicodeWidthMeasurement = [2,1.9,2.1,1.8,1.8,2,2,2,2,1.9,1.9,1.8,1.8,1.9,1.8,2.7,2.2,1.9,1.8,2.2,2,2,2.3,3.6,2.9,2.9,3,3.6,3.5,4.9,3.2,4.3,2.7,3.1,3.1,3.6,3.3,3.4,2.2,2.3,2.4,2.2,3,3.8,3.6,3.3,3.6,2.1,2,2.2,2.4,1.9,2.1,2.5,2.1,2,2,2,1.9,1.9]
conversionAndMeasurement = [2,1.8,2.6,2.4,1.8,1.8,1.8,1.9,2,2.5,2.2,1.7,1.8,1.8,1.8,1.6,1.7,1.9,1.9,1.8,1.6,1.7,1.9,1.5,1.5,1.5,1.6,1.4,1.7,1.9,1.9,1.7,1.6,1.5,2,1.8,1.8,1.6,1.8,1.5,1.5,1.5,1.7,1.6,1.5,1.6,2,1.7,2.6,2.5,2.5,2.2,1.5,1.6,1.4,1.5,1.4,1.4,1.5,1.4]
warmFontCacheHit = [0,0,0,0,0,0,0,0.1,0,0,0,0,0,0,0,0,0,0.1,0,0.2]
legacyCachedFrameDraw = [0.1,0.1,0.1,0,0.1,0,0.1,0,0,0,0,0.1,0,0.1,0.1,0.1,0.1,0.1,0.1,0.1,0.2,0.1,0,0.1,0,0.1,0,0.1,0,0.1,0,0,0.1,0,0,0.1,0.2,0.1,0,0,0.1,0.1,0.1,0.1,0,0,0.1,0,0.1,0,0.1,0.1,0.1,0.2,0.1,0.1,0,0.1,0,0.1,0.1,0,0.2,0.1,0.1,0.1,0.1,0.1,0.2,0.1,0.1,0,0.1,0,0.1,0,0.1,0.1,0,0.1,0,0.1,0.1,0.1,0,0.1,0,0.1,0.1,0.1,0.1,0.1,0,0,0,0,0,0.1,0.1,0,0,0,0.1,0.1,0,0.1,0.1,0,0.1,0,0,0.1,0.1,0.1,0.1,0.2,0.1,0.1,0.1,0]
unicodeCachedFrameDraw = [0,0.1,0.1,0.1,0,0.1,0.1,0.1,0.1,0.2,0.1,0.1,0.1,0,0.1,0,0,0.1,0,0.1,0,0,0,0.1,0.1,0.1,0.1,0.1,0,0.1,0.1,0.1,0.1,0.1,0.1,0.1,0,0,0.1,0.1,0.1,0,0.2,0.1,0,0.2,0.1,0.1,0.1,0.1,0.1,0,0,0,0,0,0.1,0.1,0.1,0,0.1,0.1,0,0,0.1,0.1,0,0,0,0,0,0.1,0.1,0.1,0.1,0,0.1,0,0.1,0.1,0.1,0.1,0,0.1,0,0.1,0.1,0.1,0,0.1,0,0.1,0,0.2,0.1,0.2,0.1,0.1,0,0.1,0.2,0.1,0.1,0,0.1,0.1,0,0.1,0.1,0.1,0.1,0.1,0.1,0.1,0.1,0.1,0,0,0.1,0.1]
legacyDrawOverhead = [0.1,0,0,0,0.1,0,0,0,0,0,0,0,0,0.1,0,0.1,0.1,0,0.1,0,0.2,0.1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0.2,0.1,0,0,0,0.1,0,0,0,0,0,0,0,0,0,0.1,0.1,0.2,0.1,0.1,0,0,0,0.1,0,0,0.2,0.1,0,0,0.1,0.1,0.2,0.1,0.1,0,0,0,0,0,0,0.1,0,0,0,0,0.1,0,0,0,0,0,0.1,0,0.1,0,0,0,0,0,0,0,0.1,0,0,0,0,0.1,0,0,0.1,0,0,0,0,0,0,0,0,0.1,0.1,0.1,0,0]
```

## Editor enforcement

`lib/captions/textLimits.ts` counts Unicode code points and grapheme clusters.
Deliberate text edits and cue merges over either limit are rejected before
document/history mutation. Transcription and SRT loads preserve every cue
unchanged; over-limit cues are flagged individually with their measured counts,
and export remains blocked until each flagged cue is shortened or split. No
path truncates or silently splits text.
