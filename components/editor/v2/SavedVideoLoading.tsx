"use client";
import styles from "./SavedVideoLoading.module.css";

/** Shown on the stage while the project's stored video comes back, instead of "Select a video". */
export function SavedVideoLoading({ progress }: Readonly<{ progress: number }>) {
  const percent = Math.round(Math.min(1, Math.max(0, progress)) * 100);
  const known = percent > 0;
  return (
    <div className={styles.card} role="status" aria-live="polite" data-testid="saved-video-loading">
      <div className={styles.frame} aria-hidden="true">
        <svg viewBox="0 0 48 48" className={styles.icon}>
          <rect x="6" y="10" width="36" height="28" rx="6" />
          <path d="M20 19 L31 24 L20 29 Z" />
        </svg>
        <span className={styles.sheen} />
      </div>
      <h3 className={styles.title}>Loading your saved video</h3>
      <p className={styles.note}>Please wait a moment{known ? ` · ${percent}%` : "…"}</p>
      <div className={styles.track} data-known={known} aria-hidden="true">
        <span className={styles.bar} data-progress={percent} ref={(element) => {
          element?.style.setProperty("--saved-progress", `${percent}%`);
        }} />
      </div>
    </div>
  );
}
