import { notFound } from "next/navigation";
import {
  EditorStateMessage,
  type EditorShellState,
} from "@/components/editor/EditorStateMessage";

const states: Array<{ label: string; state: EditorShellState }> = [
  { label: "Fonts initializing", state: "fonts-loading" },
  { label: "Font load failed", state: "fonts-error" },
  { label: "No video", state: "empty" },
  { label: "Video loading", state: "video-loading" },
  { label: "Unsupported video", state: "video-unsupported" },
  { label: "Video load failed", state: "video-error" },
  { label: "Export failed", state: "export-error" },
];

export default function EditorStatesPage() {
  if (process.env.NODE_ENV === "production") notFound();

  return (
    <main className="cd-editor-states-page">
      <header className="cd-editor-states-header">
        <h1>Editor shell states</h1>
        <p>Development-only visual review surface.</p>
      </header>
      <div className="cd-editor-states-grid">
        {states.map(({ label, state }) => (
          <section
            className="cd-editor-state-review-card"
            data-state-card={state}
            key={state}
          >
            <h2>{label}</h2>
            <div className="cd-editor-state-preview">
              <EditorStateMessage state={state} />
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}
