# Phase 3.6 Stage 2E legacy-font QA inventory

Generated from all local files under `Test/Fonts/**` using mapping version 8. Caption documents remain Unicode; FM strings are transient shared-renderer input and are never stored in documents, history, presets, or SRT.

## Stage 2E-2 enablement (2026-10-25)

Status: **IMPLEMENTED; retained-font owner review and refreshed Fonts-inspector snapshot approval PENDING**.

- Enabled after the owner's 2026-10-25 rejection decision: **113 exact-deduplicated binaries**: 11 FM, 25 4u, and 77 Other legacy fonts. FM Abhaya remains the separately reviewed legacy entry.
- Bundled bytes: **11,375,280 bytes** (10.85 MiB). The seven rejected binaries removed 629,044 bytes from the earlier 120-font bundle.
- Hidden: `s_sar_1.ttf`, `v-__0010.ttf`, and `v-__0011.ttf`. Chromium rejected these binaries in the original QA run; the migration copies or deletes nothing from the source folders.
- Rejected by owner on 2026-10-25: `Aloka.ttf`, `HSomananda.ttf`, and `wije4squarebold.ttf` through `wije8stylisticthicktall.ttf`, including any exact-hash aliases. The recorded reason is: owner found missing keys; the app falls back to Noto Sans Sinhala for ර් and දි. Their source files remain under `Test/Fonts`, their catalog records are `rejected`, and their copies are absent from `public/fonts/legacy/` and the enabled inventory.
- Inventory: `data/fonts/legacy-font-bundled-inventory.json` records stable IDs, all alias paths, SHA-256, size, cmap-derived available keys, license pointer, review status, and compatibility flag. Every newly enabled entry is `owner-pending`; FM Abhaya remains `approved`.
- Runtime: `public/fonts/legacy/` contains one local asset per enabled hash. Startup still loads only Inter and Noto Sans Sinhala. A legacy asset is requested only after its picker option is selected, and preview/export await that selected font plus Inter and the Noto fallback.
- Safety: mapping-v8 conversion and selected-font cmap coverage run before drawing. Unsupported keys remain visible in Noto Sans Sinhala, with the affected Unicode characters and count shown in the editor; export requires the existing explicit Unicode-fallback confirmation.
- Picker: the Sinhala picker groups reviewed legacy, FM, 4u, and Other entries. Retained owner-pending entries display `Needs review`; the rejected entries are absent. The unused `Likely incompatible` UI path was removed. Source filenames remain available as tooltips.
- Documents: existing string font IDs accepted the additive entries without a document-version bump. A hidden or unknown legacy ID visibly falls back to FM Abhaya instead of throwing.

### Chromium enablement evidence

`tests/legacy-font-enabled.spec.ts` loaded all 113 enabled binaries and rendered golden sentence 1 through the FM mapping. It also proved that opening the editor and Fonts pane produces no `/fonts/legacy/` request before selection. The machine-readable result is `Test/evidence/phase3_6-legacy-font-enabled-browser.json`.

The largest enabled binary is `TharuDigitalMahasen.ttf` at 273,072 bytes. Its refreshed cache-busted local Chromium cold-load measurement was **31.5 ms** on this Windows test machine. This is local browser evidence, not a physical-phone result.

Shared-renderer preview/export trace parity passed for representative reviewed FM Abhaya, 4u, and Other legacy entries across 9:16, 1:1, and 16:9; Sinhala, English, and mixed text; and three cue times.

Refreshed baselines `caption-fonts-inspector-light-win32.png` and `caption-fonts-inspector-dark-win32.png` are **PENDING owner approval**.

## Counts

- Existing inventory pass: 174 files / 165 distinct hashes across legacy and Unicode folders.
- Legacy files: 145.
- Stage 2E QA pool: 130 paths / 123 distinct binaries.
- Contact sheets: 7, with about 20 distinct binaries per sheet.
- Current mapping coverage denominator: 126 unique key code points.

Coverage means only that a required key maps to a non-zero cmap glyph. It does not prove that the glyph is the right Sinhala shape. Visual owner QA remains required for every binary.

The Playwright contact-sheet run attempted all 123 distinct binaries. Chromium loaded 120. It rejected `Test/Fonts/Legacy-other/s_sar_1.ttf`, `Test/Fonts/Legacy-other/v-__0010.ttf`, and `Test/Fonts/Legacy-other/v-__0011.ttf`; their rows are explicitly labeled `BROWSER FONT LOAD FAILED` and show fallback text rather than pretending the requested font rendered. The machine-readable result is `Test/evidence/phase3_6-legacy-font-qa/browser-load-results.json`.

## Owner quick-check flags

The owner reported that Wije 4, Wije 5, Wije 6, Wije 7, Wije 8, Aloka and H. Somananda had under 80% coverage in the owner's Latin-1 quick check. These 7 rows are therefore marked **likely-incompatible** on the contact sheets regardless of the cmap-only percentage below. A higher cmap percentage does not overrule the visual/owner flag because cmap presence can include wrong or unusable glyphs.

## Exact duplicate binaries

- `16081267bc081715431b0302a4cf65aaf3e5d4a4f457a266cda746526cdd660e`: `Test/Fonts/FM-Fonts/FM-Derana.TTF`, `Test/Fonts/FM-Fonts/FM-DeranaX.TTF`
- `633bf71f760c5d70e7bf3608e1b2ecb0997fe80db07abff51f133e4dd10b9214`: `Test/Fonts/FM-Fonts/FM-Ganganee.TTF`, `Test/Fonts/FM-Fonts/FM-Gangani.TTF`
- `70afbe6a1c926111f4ffcf97350dc862f5ef1c5e0392be4de188422fa894380d`: `Test/Fonts/FM-Fonts/FM-Bindu-x.TTF`, `Test/Fonts/FM-Fonts/FM-Bindumathi.TTF`, `Test/Fonts/FM-Fonts/FMBindumathi.TTF`
- `84ef1150b4bd2063a6f3f804be2e45417914d37a4ee02b0b8c73863478c72afb`: `Test/Fonts/FM-Fonts/FM-Abbaya.TTF`, `Test/Fonts/FM-Fonts/FM-Abhaya-x.TTF`, `Test/Fonts/FM-Fonts/FM-Abhaya.TTF`
- `97846e47ff297a60c8b3f9aeb2d753d8d04df92620f9a0b15f1db86f8c14fa66`: `Test/Fonts/FM-Fonts/FM-Gemunu.TTF`, `Test/Fonts/FM-Fonts/fm-gemun.ttf`
- `add3f68ad07e1507c0185f26c6a77429d15aa2f2ee21433e9f4c938f963e2baa`: `Test/Fonts/FM-Fonts/FM-Samantha.TTF`, `Test/Fonts/FM-Fonts/FM-saman.ttf`
- `edee44a5245032cee992702e0ea19054a97bcb1bd9b752157e480e3e07e30597`: `Test/Fonts/Legacy-other/TharuDigitalMaya.ttf`, `Test/Fonts/Legacy-other/tharu_digital_maya.ttf`

Each duplicate hash is rendered once. Every alias remains listed in the machine-readable inventory.

## Exclusions retained

- `Test/Fonts/4u-Fonts pack/4u-Ananda UltraBold.ttf`
- `Test/Fonts/4u-Fonts pack/4u-Anurada.ttf`
- `Test/Fonts/4u-Fonts pack/4u-Araliya-Spot     .ttf`
- `Test/Fonts/4u-Fonts pack/4u-Araliya. Shatter.ttf`
- `Test/Fonts/4u-Fonts pack/4u-Araliya. Warp.ttf`
- `Test/Fonts/4u-Fonts pack/4u-Gayani.ttf`
- `Test/Fonts/4u-Fonts pack/4u-ice..ttf`
- `Test/Fonts/4u-Fonts pack/4u-Madu. Cactus.ttf`
- `Test/Fonts/4u-Fonts pack/4u-MANEL.ttf`
- `Test/Fonts/4u-Fonts pack/4u-Nadeesha.ttf`

These decorative or known-incomplete binaries remain excluded and are not on the Stage 2E sheets unless the owner overrides one by name.

## Per-binary current-mapping coverage

| Font | Canonical file | Alias paths | Cmap keys | Owner quick-check | Status |
|---|---|---:|---:|---|---|
| Ajantha | `Test/Fonts/4u-Fonts pack/4u-Ajantha  .ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Amantha | `Test/Fonts/4u-Fonts pack/4u-Amantha  .ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Araliya | `Test/Fonts/4u-Fonts pack/4u-Araliya..ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Arjun | `Test/Fonts/4u-Fonts pack/4u-Arjun.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Asiri | `Test/Fonts/4u-Fonts pack/4u-Asiri  .ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Basuru | `Test/Fonts/4u-Fonts pack/4u-Basuru.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Bindumathi | `Test/Fonts/4u-Fonts pack/4u-Bindumathi.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Chami | `Test/Fonts/4u-Fonts pack/4u-Chami..ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Derana | `Test/Fonts/4u-Fonts pack/4u-Derana.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Dilini | `Test/Fonts/4u-Fonts pack/4u-Dilini     .ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Emanee | `Test/Fonts/4u-Fonts pack/4u-Emanee.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Ganganee | `Test/Fonts/4u-Fonts pack/4u-Ganganee.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Gemunu | `Test/Fonts/4u-Fonts pack/4u-Gemunu.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Indumathi | `Test/Fonts/4u-Fonts pack/4u-Indumathi  .ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Madu | `Test/Fonts/4u-Fonts pack/4u-Madu   .ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Malithi | `Test/Fonts/4u-Fonts pack/4u-Malith  .ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Nilakshi | `Test/Fonts/4u-Fonts pack/4u-Nilakshi.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Nisansala | `Test/Fonts/4u-Fonts pack/4u-Nisansala..ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Raja | `Test/Fonts/4u-Fonts pack/4u-Raja   .ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Rajantha | `Test/Fonts/4u-Fonts pack/4u-Rajantha.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Ranee | `Test/Fonts/4u-Fonts pack/4u-Ranee  .ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Ridhma | `Test/Fonts/4u-Fonts pack/4u-Ridhma..ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Samantha | `Test/Fonts/4u-Fonts pack/4u-Samantha.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Sasika | `Test/Fonts/4u-Fonts pack/4u-Sasika   .ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Sawana | `Test/Fonts/4u-Fonts pack/4u-Sawana.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Aba Bold | `Test/Fonts/FM-Fonts/FM-Aba-Bold.TTF` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Arjun | `Test/Fonts/FM-Fonts/FM-Arjunn.TTF` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Basuru | `Test/Fonts/FM-Fonts/FM-Basuru.TTF` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Bindumathi | `Test/Fonts/FM-Fonts/FM-Bindu-x.TTF` | 3 | 126/126 (100%) | not-flagged | ready for owner QA |
| Derana | `Test/Fonts/FM-Fonts/FM-Derana.TTF` | 2 | 126/126 (100%) | not-flagged | ready for owner QA |
| Eb | `Test/Fonts/FM-Fonts/FM-eb.TTF` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Emanee | `Test/Fonts/FM-Fonts/FM-Emanee.TTF` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Ganganee | `Test/Fonts/FM-Fonts/FM-Ganganee.TTF` | 2 | 126/126 (100%) | not-flagged | ready for owner QA |
| Gemunu | `Test/Fonts/FM-Fonts/fm-gemun.ttf` | 2 | 126/126 (100%) | not-flagged | ready for owner QA |
| Rajantha | `Test/Fonts/FM-Fonts/FM-Rajantha.TTF` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Samantha | `Test/Fonts/FM-Fonts/FM-saman.ttf` | 2 | 126/126 (100%) | not-flagged | ready for owner QA |
| Aloka | `Test/Fonts/Legacy-other/Aloka.ttf` | 1 | 109/126 (86.5%) | likely-incompatible | ready for owner QA |
| Aragalaya | `Test/Fonts/Legacy-other/Aragalaya.ttf` | 1 | 117/126 (92.9%) | not-flagged | ready for owner QA |
| Cc Oldpress | `Test/Fonts/Legacy-other/cc_oldpress.ttf` | 1 | 124/126 (98.4%) | not-flagged | ready for owner QA |
| Ccanupama | `Test/Fonts/Legacy-other/ccanupama.ttf` | 1 | 118/126 (93.7%) | not-flagged | ready for owner QA |
| CCMottaTypeOne | `Test/Fonts/Legacy-other/CCMottaTypeOne.ttf` | 1 | 124/126 (98.4%) | not-flagged | ready for owner QA |
| CCRustic | `Test/Fonts/Legacy-other/CCRustic.ttf` | 1 | 112/126 (88.9%) | not-flagged | ready for owner QA |
| CCWelikala | `Test/Fonts/Legacy-other/CCWelikala.ttf` | 1 | 118/126 (93.7%) | not-flagged | ready for owner QA |
| Cpw Arana | `Test/Fonts/Legacy-other/cpw_arana.ttf` | 1 | 117/126 (92.9%) | not-flagged | ready for owner QA |
| Fontoshan | `Test/Fonts/Legacy-other/fontoshan.ttf` | 1 | 125/126 (99.2%) | not-flagged | ready for owner QA |
| HSomananda | `Test/Fonts/Legacy-other/HSomananda.ttf` | 1 | 91/126 (72.2%) | likely-incompatible | ready for owner QA |
| Kaviya | `Test/Fonts/Legacy-other/kaviya.ttf` | 1 | 124/126 (98.4%) | not-flagged | ready for owner QA |
| Keko Niruthi | `Test/Fonts/Legacy-other/keko-niruthi.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Mihiravi | `Test/Fonts/Legacy-other/Mihiravi.ttf` | 1 | 114/126 (90.5%) | not-flagged | ready for owner QA |
| Pawana | `Test/Fonts/Legacy-other/pawana.ttf` | 1 | 115/126 (91.3%) | not-flagged | ready for owner QA |
| PradeepW | `Test/Fonts/Legacy-other/PradeepW.ttf` | 1 | 125/126 (99.2%) | not-flagged | ready for owner QA |
| S Sar 1 | `Test/Fonts/Legacy-other/s_sar_1.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Sinhala Digital | `Test/Fonts/Legacy-other/Sinhala-Digital.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Su Sewandi | `Test/Fonts/Legacy-other/su_sewandi.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Su Shakthi | `Test/Fonts/Legacy-other/su_shakthi.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Su Vijaya0 | `Test/Fonts/Legacy-other/su_vijaya0.ttf` | 1 | 123/126 (97.6%) | not-flagged | ready for owner QA |
| T009 | `Test/Fonts/Legacy-other/t009.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Tharu Digital Mahee | `Test/Fonts/Legacy-other/tharu_digital_mahee.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Tharu Digital Malee | `Test/Fonts/Legacy-other/tharu_digital_malee.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Tharu Digital Maya | `Test/Fonts/Legacy-other/tharu_digital_maya.ttf` | 2 | 126/126 (100%) | not-flagged | ready for owner QA |
| Tharu Digital Nidahasa | `Test/Fonts/Legacy-other/tharu_digital_nidahasa.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Tharu Digital Run | `Test/Fonts/Legacy-other/tharu_digital_run.ttf` | 1 | 125/126 (99.2%) | not-flagged | ready for owner QA |
| Tharu Digital Rusiru | `Test/Fonts/Legacy-other/tharu_digital_rusiru.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Tharu Digital Sansala | `Test/Fonts/Legacy-other/tharu_digital_sansala.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Tharu | `Test/Fonts/Legacy-other/tharu.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| TharuDigitalMahasen | `Test/Fonts/Legacy-other/TharuDigitalMahasen.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| TharuDigitalNikini | `Test/Fonts/Legacy-other/TharuDigitalNikini.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| TharuDigitalSinhalaCooper | `Test/Fonts/Legacy-other/TharuDigitalSinhalaCooper.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| TharuDigitalSiyapatha | `Test/Fonts/Legacy-other/TharuDigitalSiyapatha.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Ubin10s | `Test/Fonts/Legacy-other/ubin10s.ttf` | 1 | 123/126 (97.6%) | not-flagged | ready for owner QA |
| Ubin11s | `Test/Fonts/Legacy-other/ubin11s.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Ubin12s | `Test/Fonts/Legacy-other/ubin12s.ttf` | 1 | 125/126 (99.2%) | not-flagged | ready for owner QA |
| Ubin13s | `Test/Fonts/Legacy-other/ubin13s.ttf` | 1 | 123/126 (97.6%) | not-flagged | ready for owner QA |
| Ubin14s | `Test/Fonts/Legacy-other/ubin14s.ttf` | 1 | 125/126 (99.2%) | not-flagged | ready for owner QA |
| Ubin15s | `Test/Fonts/Legacy-other/ubin15s.ttf` | 1 | 122/126 (96.8%) | not-flagged | ready for owner QA |
| Ubin16s | `Test/Fonts/Legacy-other/ubin16s.ttf` | 1 | 124/126 (98.4%) | not-flagged | ready for owner QA |
| Ubin17s | `Test/Fonts/Legacy-other/ubin17s.ttf` | 1 | 123/126 (97.6%) | not-flagged | ready for owner QA |
| Ubin18s | `Test/Fonts/Legacy-other/ubin18s.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Ubin20s | `Test/Fonts/Legacy-other/ubin20s.ttf` | 1 | 122/126 (96.8%) | not-flagged | ready for owner QA |
| Ubin21s | `Test/Fonts/Legacy-other/ubin21s.ttf` | 1 | 123/126 (97.6%) | not-flagged | ready for owner QA |
| Ubin22s | `Test/Fonts/Legacy-other/ubin22s.ttf` | 1 | 123/126 (97.6%) | not-flagged | ready for owner QA |
| Ubin23s | `Test/Fonts/Legacy-other/ubin23s.ttf` | 1 | 122/126 (96.8%) | not-flagged | ready for owner QA |
| Ubin24s | `Test/Fonts/Legacy-other/ubin24s.ttf` | 1 | 124/126 (98.4%) | not-flagged | ready for owner QA |
| Ubin25s | `Test/Fonts/Legacy-other/ubin25s.ttf` | 1 | 125/126 (99.2%) | not-flagged | ready for owner QA |
| Um1s | `Test/Fonts/Legacy-other/um1s.ttf` | 1 | 124/126 (98.4%) | not-flagged | ready for owner QA |
| Um2s | `Test/Fonts/Legacy-other/um2s.ttf` | 1 | 123/126 (97.6%) | not-flagged | ready for owner QA |
| Um3s | `Test/Fonts/Legacy-other/um3s.ttf` | 1 | 125/126 (99.2%) | not-flagged | ready for owner QA |
| Um4s | `Test/Fonts/Legacy-other/um4s.ttf` | 1 | 123/126 (97.6%) | not-flagged | ready for owner QA |
| Um5s | `Test/Fonts/Legacy-other/um5s.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| Um6s | `Test/Fonts/Legacy-other/um6s.ttf` | 1 | 123/126 (97.6%) | not-flagged | ready for owner QA |
| Um7s | `Test/Fonts/Legacy-other/um7s.ttf` | 1 | 123/126 (97.6%) | not-flagged | ready for owner QA |
| Um8s | `Test/Fonts/Legacy-other/um8s.ttf` | 1 | 123/126 (97.6%) | not-flagged | ready for owner QA |
| Upul | `Test/Fonts/Legacy-other/upul.ttf` | 1 | 123/126 (97.6%) | not-flagged | ready for owner QA |
| V 001 | `Test/Fonts/Legacy-other/v-___001.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| V 004 | `Test/Fonts/Legacy-other/v-___004.ttf` | 1 | 122/126 (96.8%) | not-flagged | ready for owner QA |
| V 006 | `Test/Fonts/Legacy-other/v-___006.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| V 008 | `Test/Fonts/Legacy-other/v-___008.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| V 009 | `Test/Fonts/Legacy-other/v-___009.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| V 0010 | `Test/Fonts/Legacy-other/v-__0010.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| V 0011 | `Test/Fonts/Legacy-other/v-__0011.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| V 0012 | `Test/Fonts/Legacy-other/v-__0012.ttf` | 1 | 122/126 (96.8%) | not-flagged | ready for owner QA |
| V 0013 | `Test/Fonts/Legacy-other/v-__0013.ttf` | 1 | 122/126 (96.8%) | not-flagged | ready for owner QA |
| V 0014 | `Test/Fonts/Legacy-other/v-__0014.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| V 0015 | `Test/Fonts/Legacy-other/v-__0015.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| V 0016 | `Test/Fonts/Legacy-other/v-__0016.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| V 0018 | `Test/Fonts/Legacy-other/v-__0018.ttf` | 1 | 122/126 (96.8%) | not-flagged | ready for owner QA |
| V 0020 | `Test/Fonts/Legacy-other/v-__0020.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| V 0021 | `Test/Fonts/Legacy-other/v-__0021.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| V 0022 | `Test/Fonts/Legacy-other/v-__0022.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| V 0023 | `Test/Fonts/Legacy-other/v-__0023.ttf` | 1 | 126/126 (100%) | not-flagged | ready for owner QA |
| V 0030 | `Test/Fonts/Legacy-other/v-__0030.ttf` | 1 | 122/126 (96.8%) | not-flagged | ready for owner QA |
| V 0031 | `Test/Fonts/Legacy-other/v-__0031.ttf` | 1 | 122/126 (96.8%) | not-flagged | ready for owner QA |
| V 0032 | `Test/Fonts/Legacy-other/v-__0032.ttf` | 1 | 122/126 (96.8%) | not-flagged | ready for owner QA |
| V 0033 | `Test/Fonts/Legacy-other/v-__0033.ttf` | 1 | 117/126 (92.9%) | not-flagged | ready for owner QA |
| V 0034 | `Test/Fonts/Legacy-other/v-__0034.ttf` | 1 | 122/126 (96.8%) | not-flagged | ready for owner QA |
| Wije1 | `Test/Fonts/Legacy-other/wije1.ttf` | 1 | 115/126 (91.3%) | not-flagged | ready for owner QA |
| Wije3thinstd | `Test/Fonts/Legacy-other/wije3thinstd.ttf` | 1 | 116/126 (92.1%) | not-flagged | ready for owner QA |
| Wije4squarebold | `Test/Fonts/Legacy-other/wije4squarebold.ttf` | 1 | 111/126 (88.1%) | likely-incompatible | ready for owner QA |
| Wije5squarethinletters | `Test/Fonts/Legacy-other/wije5squarethinletters.ttf` | 1 | 109/126 (86.5%) | likely-incompatible | ready for owner QA |
| Wije6samethicknesstallround | `Test/Fonts/Legacy-other/wije6samethicknesstallround.ttf` | 1 | 111/126 (88.1%) | likely-incompatible | ready for owner QA |
| Wije7samethintall | `Test/Fonts/Legacy-other/wije7samethintall.ttf` | 1 | 111/126 (88.1%) | likely-incompatible | ready for owner QA |
| Wije8stylisticthicktall | `Test/Fonts/Legacy-other/wije8stylisticthicktall.ttf` | 1 | 109/126 (86.5%) | likely-incompatible | ready for owner QA |
| Wijerathna Hodiya Bold | `Test/Fonts/Legacy-other/Wijerathna_Hodiya_Bold.ttf` | 1 | 124/126 (98.4%) | not-flagged | ready for owner QA |

## Owner action

Review the seven generated contact sheets in `Test/evidence/phase3_6-legacy-font-qa/` and approve or reject the remaining fonts by name. The 113 retained entries are enabled with `owner-pending` status and a visible `Needs review` tag; approval removes the tag, while rejection hides and unbundles the entry.

## Verification

- `npm run typecheck`: PASS.
- `npm run lint`: PASS.
- `npm test`: PASS, 1,083 passed and 53 opt-in tests skipped.
- `npm run test:font:qa`: PASS, 1 Playwright contact-sheet test.
- Rejection follow-up verification on 2026-10-25: typecheck and lint PASS; Vitest PASS, 1,092 passed and 53 skipped; targeted Chromium PASS, 2/2; refreshed Fonts-inspector snapshots PASS, 2/2 and remained pixel-identical.
- No live tests ran.

## Stage 2H owner approval (2026-10-25)

The owner tested and approved all 113 retained legacy fonts on 2026-10-25
(`owner-stated: tested, all work`). Their generated catalog entries now use
`reviewStatus: approved` and retain `loadPolicy: on-selection`. The picker no
longer shows the historical `Needs review` tag or a per-row weight chip;
Decorative and Known issue tags, the verified weight selector, the FM Regular
400 rule, missing-key Unicode fallback, and rejected-font fallback remain
unchanged. The enabled count remains 113 distinct binaries totaling 11,375,280
bytes; the 3 browser-rejected entries remain hidden and the 7 owner-rejected
entries remain rejected and unbundled.

Feature commit: `f15d853`. Verification passed typecheck, lint, 1,103 Vitest
tests with 53 opt-in skips, all 35 editor-shell Playwright tests, the explicit
no-startup-legacy-font-request check, all 4 export-options tests, and the
production CSP gate. No live tests ran. Only
`caption-fonts-inspector-light-win32.png` and
`caption-fonts-inspector-dark-win32.png` were refreshed; both are **PENDING
owner approval**. The export-options snapshots remained unchanged.
