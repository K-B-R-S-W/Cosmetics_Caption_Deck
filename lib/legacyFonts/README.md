# Legacy FM conversion core

This module is analysis-only in Phase 3A.2. It is not connected to the editor,
renderer, import, paste, typing, persistence, or export paths.

`mappingData.ts` is the reviewed, versioned mapping source. `converter.ts` is a
pure adapter with no DOM or mutable global state. Caption documents remain
Unicode; callers receive prepared drawing runs and warnings and must never save
the FM `drawingText` as caption text.

## Canonical equivalence

`uni2fm()` segments the caller's original string into grapheme clusters, then
normalizes each cluster to NFC before conversion. This makes canonically
equivalent Sinhala sequences deterministic, including composed vowel-sign
forms, while leaving the caller's string untouched. `unicodeSpan` uses original
grapheme indices, so normalization cannot move a warning or run outside the
source cluster. `normalizedText` is diagnostic conversion input, not a
replacement caption value.

Unmapped Sinhala stays visible in a Unicode run with `UNMAPPED_UNICODE`.
Unsupported joiners or FM sequences stay visible with `UNSUPPORTED_SEQUENCE`.
Keys missing from the canonical FMAbhaya cmap inventory produce
`MISSING_FONT_KEY`. No case silently drops, replaces, or selects a fallback.

Plain overlay marks remain the default. `approvedPrejoined` is intentionally
empty until each exception passes a Word/Unicode-reference comparison.

## Mapping version 2

The owner confirmed in Microsoft Word with FMAbhaya on 2026-10-21 that `B`
draws ඊ and `Ts` draws ඕ. The evidence is
`Test/evidence/phase3a-word-references/FMAbhaya-B-and-Ts.png`.

`fm2uni()` therefore treats the exact adjacent key sequence `Ts` as ඕ before
decoding standalone `T` or `s`. The invalid Sinhala Unicode sequence ඔ + ි also
converts to `Ts` and consequently decodes as ඕ. This one lossy, canonically
invalid spelling is accepted and covered by a characterization test. Standalone
`T` remains ඔ and standalone `s` remains ි.
