# CaptionDeck — Project Status

## What is CaptionDeck?
A tool for Cosmetics.lk to add captions to short videos (under 4 mins). The workflow:
1. **Upload** a video
2. **Transcribe** using Gemini (Sinhala + English mixed)
3. **Edit** captions (timing, text, style) — video is never modified
4. **Burn & Export** as MP4 with captions baked in

## Current State

### What Works (in `captiondeck_v2 (5).html`)
- Video upload + preview with live caption rendering on canvas
- Gemini transcription with key rotation (multiple API keys)
- Caption editing: timing, text, add/delete segments
- Auto-split long captions + speech-snap to audio pauses
- Style controls: overlay/bar layout, font size, outline, colors, bold
- Draggable caption position (overlay mode)
- **MP4 export** via [mediabunny](https://cdn.jsdelivr.net/npm/mediabunny) (faster than real-time!)
- **✨ alt button**: per-caption re-transcription (sends audio slice to Gemini 4 times, shows alternative readings)
- Compare runs diagnostic tool
- Temperature / normalization controls
- Glossary (brand words to spell correctly)

### The Core Issue That Was Being Debugged
The first 3 seconds of the test video produce **inconsistent transcription** from Gemini. The model guesses differently each run for that opening. Claude tried:
- Matching the original spike's prompt exactly
- Default temperature (no seed) vs temp 0
- Volume normalization on/off
- The **✨ alt** button was added as the fix — lets user pick from multiple readings

### Where the Conversation Stopped
The **last user message** (14:17:53) was a **screenshot** (content not readable — base64 image). Claude had just explained:
1. The "perfect" result was from the MP4 export spike (hand-typed captions, not from Gemini)
2. The ✨ alt button was added to fix per-caption accuracy
3. User was asked to test the ✨ alt button and report if the correct reading appears

## Architecture Decisions Made
| Decision | Choice |
|---|---|
| Framework | Single HTML file for now, Next.js later for Vercel |
| Export format | MP4 via mediabunny (canvas-based, faster than real-time) |
| Transcription | Gemini Flash (via browser API call, server-side later) |
| Sinhala font | Noto Sans Sinhala from Google Fonts |
| State management | Plain JS (Zustand planned for Next.js version) |
| Hosting | Local first → Vercel later |
| DB | Supabase (planned for Phase 5) |

## Planned Phases (from discussion)
| Phase | Status |
|---|---|
| Phase 0: Risk spikes (transcription + MP4 export) | ✅ Done |
| Phase 1: Core editor v2 (single HTML) | ✅ Complete (Gemini 3.1 Pro, safe zone, hold-to-next, 3 layouts, pill bg, SRT export, active sync) |
| Phase 2: Timeline editing (drag segments, waveform) | 🔜 Next up |
| Phase 3: Style system (named presets, per-caption styles) | ❌ Not started |
| Phase 4: Next.js migration & export engine | ❌ Not started |
| Phase 5: Accounts & storage (Supabase) | ❌ Not started |
| Phase 6: Production deploy (Vercel) | ❌ Not started |

## Files in the Project
| File | Purpose |
|---|---|
| `captiondeck_v2 (5).html` | **Active version** — full Phase 1 editor with MP4/SRT export + safe zone + hold-to-next |
| `captiondeck_v2.html` | Root sync copy |
| `.env` | Active Gemini Pro API key configuration |
| `blur heavy.mp4` | Test video (Sinhala + English) |
| `captioned.mp4` | Exported test output |

## Phase 1 Feature Checklist
- [x] Gemini 3.1 Pro transcription with word/sentence accuracy
- [x] Unlimited max characters (avoids arbitrary phrase chopping)
- [x] 9:16 layout options: Overlay, Bar below, Bar above
- [x] Social safe-zone overlay (TikTok / Shorts / Reels)
- [x] "Hold until next" (per caption & "Hold all" global)
- [x] Box pill background option
- [x] Real-time active segment highlighting and auto-scrolling
- [x] Spacebar play/pause shortcut
- [x] Fast MP4 canvas export with untouched audio
- [x] SRT subtitle export
