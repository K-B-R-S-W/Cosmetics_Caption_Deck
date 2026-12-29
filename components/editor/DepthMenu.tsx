"use client";

import React, { useEffect, useLayoutEffect, useRef } from "react";
import { STEP_LABELS, nextStep, type Step } from "@/lib/captions/depth";

/** How far back something sits, and what moves it one place. */
export type DepthControl = Readonly<{ step: Step; count: number; onStep: (step: Step) => void }>;

/** Bring forward and Send backward. The menu stays open, so two clicks go two places. */
export function DepthItems({ depth }: Readonly<{ depth: DepthControl }>) {
  const forward = nextStep(depth.step, -1);
  const backward = nextStep(depth.step, 1);
  return (
    <>
      <p className="cd-cue-menu-note" role="status">{depth.count > 1 ? `${depth.count} captions: ` : ""}{STEP_LABELS[depth.step]}</p>
      <button type="button" role="menuitem" disabled={!forward} onClick={() => forward && depth.onStep(forward)}>Bring forward</button>
      <button type="button" role="menuitem" disabled={!backward} onClick={() => backward && depth.onStep(backward)}>Send backward</button>
    </>
  );
}

/** Keeps a right-click menu on screen, and closes it on Escape or a press elsewhere. */
export function useMenuPlacement(x: number, y: number, onClose: () => void, changed?: unknown) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Its own size: while it opens it is drawn smaller than it will be.
    const { offsetWidth: width, offsetHeight: height } = el;
    el.style.setProperty("--cd-menu-x", `${Math.max(8, Math.min(x, window.innerWidth - width - 8))}px`);
    el.style.setProperty("--cd-menu-y", `${Math.max(8, Math.min(y, window.innerHeight - height - 8))}px`);
  }, [x, y, changed]);
  useEffect(() => {
    const away = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node)) onClose(); };
    const esc = (event: globalThis.KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away, true); document.removeEventListener("keydown", esc); };
  }, [onClose]);
  return ref;
}

/** The right-click menu on the video. */
export function StageMenu({ x, y, depth, onCover, onPresenter, onClose }: Readonly<{
  x: number; y: number; depth: DepthControl | null; onCover?: () => void; onPresenter?: () => void; onClose: () => void;
}>) {
  const ref = useMenuPlacement(x, y, onClose);
  return (
    <div ref={ref} className="cd-cue-menu" role="menu" aria-label="Caption on the video">
      {depth ? <DepthItems depth={depth} /> : <p className="cd-cue-menu-note">No caption at this moment</p>}
      {onCover && <><hr /><button type="button" role="menuitem" onClick={() => { onClose(); onCover(); }}>Hide caption behind this</button></>}
      {onPresenter && <>{!onCover && <hr />}<button type="button" role="menuitem" onClick={() => { onClose(); onPresenter(); }}>This is the presenter</button></>}
    </div>
  );
}
