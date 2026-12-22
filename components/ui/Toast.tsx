"use client";
import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import styles from "./Toast.module.css";

export type ToastTone = "success" | "info" | "working" | "warning" | "error";

export const TOAST_MS = 4000;
const EXIT_MS = 180;

let region: HTMLElement | null = null;
/** Every toast shares one top-centre stack, whichever component raised it. */
function toastRegion(): HTMLElement {
  if (!region?.isConnected) {
    region = document.createElement("div");
    region.className = styles.region;
    document.body.appendChild(region);
  }
  return region;
}
const subscribe = () => () => undefined;

type ToastProps = Readonly<{
  tone: ToastTone;
  message: React.ReactNode;
  /** `quiet` draws a text button, for a way out such as Cancel rather than a next step. */
  action?: Readonly<{ label: string; onClick: () => void; disabled?: boolean; quiet?: boolean }>;
  /** Hook for tests and styling, on the notification itself. */
  testId?: string;
  /** Called once the toast has closed, by its timer or by hand. */
  onDismiss?: () => void;
  /** Stay until closed. Errors always do. */
  sticky?: boolean;
  messageRef?: React.Ref<HTMLParagraphElement>;
}>;

/**
 * Rendered where the notification's state lives; shown at the top centre of the window.
 * Give it a `key` that changes with the event, so a new event shows a new toast.
 */
export function Toast(props: ToastProps) {
  const client = useSyncExternalStore(subscribe, () => true, () => false);
  return client ? createPortal(<ToastCard {...props} />, toastRegion()) : null;
}

function ToastCard({ tone, message, action, onDismiss, sticky = false, messageRef, testId }: ToastProps) {
  const [phase, setPhase] = useState<"open" | "leaving" | "closed">("open");
  const [hovered, setHovered] = useState(false);
  const remainingRef = useRef(TOAST_MS);
  const onDismissRef = useRef(onDismiss);
  useEffect(() => {
    onDismissRef.current = onDismiss;
  });
  const timed = !sticky && tone !== "error" && tone !== "working";

  useEffect(() => {
    if (!timed || hovered || phase !== "open") return;
    const startedAt = Date.now();
    const timer = setTimeout(() => setPhase("leaving"), remainingRef.current);
    return () => {
      clearTimeout(timer);
      remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - startedAt));
    };
  }, [timed, hovered, phase]);

  useEffect(() => {
    if (phase !== "leaving") return;
    const timer = setTimeout(() => {
      setPhase("closed");
      onDismissRef.current?.();
    }, EXIT_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  if (phase === "closed") return null;
  return (
    <div className={styles.toast} data-tone={tone} data-leaving={phase === "leaving"} data-testid={testId}
      role={tone === "error" ? "alert" : "status"}
      onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}>
      {/* Keyed by tone, so a working notification that finishes pops its tick in. */}
      <span key={tone} className={styles.mark} aria-hidden="true">
        {tone === "success" ? "✓" : tone === "error" || tone === "warning" ? "!" : tone === "info" ? "i" : ""}
      </span>
      <p className={styles.message} ref={messageRef} tabIndex={messageRef ? -1 : undefined}>{message}</p>
      {action && tone === "working" && <span className={styles.divider} aria-hidden="true" />}
      {action && (
        <button type="button" className={styles.action} data-quiet={action.quiet === true}
          disabled={action.disabled} onClick={action.onClick}>
          {action.label}
        </button>
      )}
      {tone !== "working" && (
        <button type="button" className={styles.close} aria-label="Dismiss notification"
          onClick={() => setPhase("leaving")}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      )}
    </div>
  );
}
