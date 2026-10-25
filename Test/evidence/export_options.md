# Phase 3.6 Stage 2G: MP4 export options

Status: **IMPLEMENTED AND VERIFIED LOCALLY; light/dark dialog snapshots PENDING owner approval**.

Feature commit: `732aaab`.

## Product behavior

- Output stays MP4 with H.264 video and the source AAC packets copied unchanged.
- Resolution choices are Original, 1080p and 720p. The numeric label is the
  output's shorter side. CaptionDeck applies one aspect-preserving scale and
  rounds both dimensions to even integers. Original is always available;
  choices that would upscale the source are disabled.
- Quality choices are High, Medium and Low. At 1080 x 1920 their video bitrate
  targets are 12, 8 and 4 Mbps. Other resolutions scale those targets linearly
  by pixel count.
- Estimated file size is the selected video bitrate plus a 192 kbps audio
  allowance, multiplied by source duration. It is an estimate, not a promised
  output size.
- The last confirmed choice is stored locally. The default is Original / High;
  blocked or malformed storage falls back safely.
- Frame rate, rotation metadata, duration and source audio are preserved. The
  shared caption renderer receives the final output dimensions, so all caption
  geometry and font paths scale with the video.
- The dialog identifies `MP4 (H.264, AAC)` as compatible with TikTok, Reels and
  Shorts. WebM and MOV are intentionally not offered; reconsidering additional
  containers is a Phase 6 recommendation.

## Golden-fixture integration run (2026-10-25)

Fixture: `tests/fixtures/sample.mp4`, 1080 x 1920, H.264/AAC, rotation 0,
23.976 fps, 18.368 seconds. Every output loaded successfully in Chromium and
retained H.264 video, AAC audio, rotation 0, 23.976 fps and 18.368 seconds.

| Resolution | Quality | Output | Bytes | Local elapsed ms |
|---|---|---:|---:|---:|
| Original | High | 1080 x 1920 | 21,470,629 | 7,231 |
| Original | Medium | 1080 x 1920 | 14,557,590 | 7,940 |
| Original | Low | 1080 x 1920 | 7,396,078 | 8,288 |
| 1080p | High | 1080 x 1920 | 21,470,629 | 11,254 |
| 1080p | Medium | 1080 x 1920 | 14,557,590 | 9,896 |
| 1080p | Low | 1080 x 1920 | 7,396,078 | 16,975 |
| 720p | High | 720 x 1280 | 9,762,717 | 20,337 |
| 720p | Medium | 720 x 1280 | 6,580,678 | 18,252 |
| 720p | Low | 720 x 1280 | 3,378,699 | 17,942 |

Environment: Windows 10 x64, 13th Gen Intel Core i5-13420H, 15.7 GB RAM,
Playwright 1.63.0, Headless Chrome 153.0.8010.12. These elapsed times are local
test evidence, not a cross-device performance guarantee.

## Automated coverage

- `lib/export/exportOptions.test.ts`: aspect preservation, even dimensions,
  no upscaling, bitrate tiers, estimates and stored-setting validation.
- `components/editor/ExportOptionsDialog.test.tsx`: fixed MP4 copy, disabled
  choices, keyboard operation, persistence and Escape/cancel behavior.
- `lib/export/mediabunnyExporter.test.ts`: source-audio fail-closed behavior
  and rotation-aware coded-frame transforms.
- `lib/renderer/stage2dFontRenderer.test.ts`: shared preview/export draws at
  Original, 1080p and 720p for Sinhala, English, mixed text, FM Abhaya, a 4u
  font and an Other legacy font.
- `tests/export-options.spec.ts`: keyboard/local-choice behavior, both-theme
  snapshots, and all nine real MP4 resolution/quality combinations including
  codec, dimensions, audio, duration, frame rate, rotation and playability.
- Existing `tests/export-proof.spec.ts` still verifies cancel/retry, source
  audio preservation, container atoms and representative exported frames.
- The enforced production CSP test exports through the new dialog with zero
  policy violations.

## Owner actions and unverified environments

- `export-options-light-win32.png` and `export-options-dark-win32.png` are
  **PENDING owner approval**.
- Real-device export time, memory use and thermal behavior remain **PENDING
  (owner action)** on the supported phone/device matrix.
- Files with non-zero rotation metadata are covered by deterministic transform
  tests but still need an owner real-device playback check.

