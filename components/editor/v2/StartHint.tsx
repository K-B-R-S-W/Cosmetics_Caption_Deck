"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import styles from "./StartHint.module.css";

export const START_HINT_STORAGE_KEY = "captiondeck:start-hint";

export type StartHintStep = "video" | "transcribe";

export function startHintSeen(): boolean {
  try {
    return localStorage.getItem(START_HINT_STORAGE_KEY) === "done";
  } catch {
    return false;
  }
}
const listeners = new Set<() => void>();
let seenThisVisit = false;
export function markStartHintSeen() {
  seenThisVisit = true;
  try {
    localStorage.setItem(START_HINT_STORAGE_KEY, "done");
  } catch {
    // Not remembered; the hint may show again next visit.
  }
  listeners.forEach((listener) => listener());
}
/** True once the person has dismissed or used the tip. Reads as seen on the server so it never flashes. */
export function useStartHintSeen(): boolean {
  return useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    () => seenThisVisit || startHintSeen(),
    () => true,
  );
}

/** The element the arrow points at, or null when it is not on screen (closed panel, other tab). */
function visible(element: Element | null): HTMLElement | null {
  if (!(element instanceof HTMLElement) || element.closest("[inert]")) return null;
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 ? element : null;
}
function railButton(label: string): HTMLElement | null {
  const buttons = document.querySelectorAll<HTMLElement>('nav[aria-label="Editor tools"] button');
  for (const button of buttons) if (button.textContent?.trim() === label) return visible(button);
  return null;
}
function resolve(step: StartHintStep): { element: HTMLElement; via: "direct" | "rail" } | null {
  if (step === "video") {
    const element = visible(document.querySelector(".cd-select-file-btn"));
    return element ? { element, via: "direct" } : null;
  }
  const direct = visible(document.querySelector('[data-start-hint="transcribe"]'));
  if (direct) return { element: direct, via: "direct" };
  const rail = railButton("Captions") ?? railButton("Correct");
  return rail ? { element: rail, via: "rail" } : null;
}

const COPY: Record<StartHintStep, { eyebrow: string; title: string; body: string }> = {
  video: { eyebrow: "Start here", title: "Choose your video", body: "Pick the video you want to caption." },
  transcribe: { eyebrow: "Next", title: "Transcribe the video", body: "We listen and write the captions for you." },
};

type Placed = {
  card: { left: number; top: number };
  from: { x: number; y: number };
  to: { x: number; y: number };
  ring: { left: number; top: number; width: number; height: number };
  via: "direct" | "rail";
};

const CARD_W = 248;
const CARD_H = 104;
const GAP = 76;

function place(target: HTMLElement, via: "direct" | "rail"): Placed {
  const r = target.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const ring = { left: r.left - 6, top: r.top - 6, width: r.width + 12, height: r.height + 12 };
  const cy = r.top + r.height / 2;
  let left: number;
  let top: number;
  let from: { x: number; y: number };
  let to: { x: number; y: number };
  // A button inside the side panel gets its card beyond the panel, so no panel control is covered.
  const panelRight = target.closest("#cd-advanced-panel")?.getBoundingClientRect().right ?? 0;
  const cardLeft = Math.max(r.right + GAP, panelRight + 28);
  if (vw - cardLeft > CARD_W + 16) {
    // Card to the right, a little below, so the arrow sweeps down to the button.
    left = cardLeft;
    top = Math.min(vh - CARD_H - 16, Math.max(16, cy + 28));
    from = { x: left - 6, y: top + 30 };
    to = { x: r.right + 10, y: cy + 4 };
  } else {
    // Narrow screens: card below the button, arrow curling up to it.
    left = Math.min(vw - CARD_W - 16, Math.max(16, r.left + r.width / 2 - CARD_W / 2));
    top = Math.min(vh - CARD_H - 16, r.bottom + GAP * 0.7);
    from = { x: left + CARD_W / 2, y: top - 6 };
    to = { x: r.left + r.width / 2, y: r.bottom + 10 };
  }
  return { card: { left, top }, from, to, ring, via };
}

export function StartHint({ step, onDone }: { step: StartHintStep | null; onDone: () => void }) {
  const [placed, setPlaced] = useState<Placed | null>(null);
  const stepRef = useRef(step);
  useEffect(() => { stepRef.current = step; }, [step]);

  const measure = useCallback(() => {
    const current = stepRef.current;
    const found = current ? resolve(current) : null;
    setPlaced((previous) => {
      if (!found) return previous === null ? previous : null;
      const next = place(found.element, found.via);
      return previous && JSON.stringify(previous) === JSON.stringify(next) ? previous : next;
    });
  }, []);

  useEffect(() => {
    if (!step) return;
    // Follow the target every frame so the tip glides with a sidebar that is sliding open or closed.
    let frame = 0;
    const tick = () => { measure(); frame = window.requestAnimationFrame(tick); };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [step, measure]);

  if (!step || !placed) return null;
  const copy = COPY[step];
  const rail = placed.via === "rail" && step === "transcribe";
  const dx = placed.to.x - placed.from.x;
  const dy = placed.to.y - placed.from.y;
  // A gentle S-curve: leave the card sideways, land on the button from below or the side.
  const c1 = { x: placed.from.x + dx * 0.15, y: placed.from.y + dy * 0.9 };
  const c2 = { x: placed.from.x + dx * 0.55, y: placed.to.y + Math.abs(dy) * 0.05 + 22 };
  const path = `M ${placed.from.x} ${placed.from.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${placed.to.x} ${placed.to.y}`;
  const angle = (Math.atan2(placed.to.y - c2.y, placed.to.x - c2.x) * 180) / Math.PI;

  return createPortal(
    <div className={styles.layer} data-testid="start-hint" data-step={step}>
      <span className={styles.ring} aria-hidden="true" ref={(element) => {
        if (!element) return;
        element.style.setProperty("--hint-left", `${placed.ring.left}px`);
        element.style.setProperty("--hint-top", `${placed.ring.top}px`);
        element.style.setProperty("--hint-width", `${placed.ring.width}px`);
        element.style.setProperty("--hint-height", `${placed.ring.height}px`);
      }} />
      <svg key={placed.via} className={styles.arrow} width="100%" height="100%" aria-hidden="true">
        <path d={path} className={styles.trail} pathLength={1} />
        <path d={path} className={styles.march} />
        <g transform={`translate(${placed.to.x} ${placed.to.y}) rotate(${angle})`} className={styles.head}>
          <path d="M -13 -8 L 0 0 L -13 8" />
        </g>
      </svg>
      <div className={styles.card} role="note" ref={(element) => {
        if (!element) return;
        element.style.setProperty("--hint-left", `${placed.card.left}px`);
        element.style.setProperty("--hint-top", `${placed.card.top}px`);
      }}>
        <span className={styles.eyebrow}>{copy.eyebrow}</span>
        <strong className={styles.title}>{copy.title}</strong>
        <span className={styles.body}>
          {rail ? "Open Captions, then press Transcribe Video." : copy.body}
        </span>
        <button type="button" className={styles.close} aria-label="Dismiss this tip" onClick={onDone}>
          <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2 2 L10 10 M10 2 L2 10" /></svg>
        </button>
      </div>
    </div>,
    document.body,
  );
}
