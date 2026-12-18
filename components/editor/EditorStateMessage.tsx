import React from "react";

export const EDITOR_SHELL_STATE_COPY = {
  "fonts-loading": {
    title: "Preparing editor fonts",
    detail: "Loading the bundled CaptionDeck typefaces before preview begins.",
    tone: "loading",
  },
  "fonts-error": {
    title: "Editor fonts could not be prepared",
    detail: "Reload the editor before previewing or exporting captions.",
    tone: "error",
  },
  empty: {
    title: "Select a video to edit",
    detail: "H.264/AAC MP4 (max 4 minutes). Your original stays on your device, and a copy is saved online for 14 days after you last open the project.",
    tone: "empty",
  },
  "video-loading": {
    title: "Preparing your video",
    detail: "Checking its duration and browser playback support.",
    tone: "loading",
  },
  "video-unsupported": {
    title: "This video type is not supported",
    detail: "Choose MP4, MOV, or WebM. Convert unsupported video to H.264/AAC MP4 before editing.",
    tone: "error",
  },
  "video-error": {
    title: "This video could not be loaded",
    detail: "The file may be damaged or use a codec this browser cannot decode. Try an H.264/AAC MP4.",
    tone: "error",
  },
  "export-error": {
    title: "Export could not be completed",
    detail: "Your project is unchanged. Check the source video and try again.",
    tone: "error",
  },
} as const;

export type EditorShellState = keyof typeof EDITOR_SHELL_STATE_COPY;
export type EditorMediaState =
  | "empty"
  | "video-loading"
  | "ready"
  | "video-unsupported"
  | "video-error";

export function EditorStateMessage({
  state,
  children,
  compact = false,
  detail,
}: {
  state: EditorShellState;
  children?: React.ReactNode;
  compact?: boolean;
  detail?: string;
}) {
  const copy = EDITOR_SHELL_STATE_COPY[state];
  const isError = copy.tone === "error";

  return (
    <div
      className={`cd-editor-state cd-editor-state-${copy.tone} ${compact ? "cd-editor-state-compact" : ""}`}
      data-editor-state={state}
      role={isError ? "alert" : "status"}
      aria-live={isError ? "assertive" : "polite"}
    >
      <span className="cd-editor-state-icon" aria-hidden="true">
        {isError ? "!" : copy.tone === "loading" ? "…" : "+"}
      </span>
      <div className="cd-editor-state-copy">
        <p className="cd-editor-state-title">{copy.title}</p>
        <p className="cd-editor-state-detail">{detail ?? copy.detail}</p>
        {children && <div className="cd-editor-state-actions">{children}</div>}
      </div>
    </div>
  );
}
