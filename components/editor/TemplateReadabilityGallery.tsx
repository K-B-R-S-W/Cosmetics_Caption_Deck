"use client";

import { useEffect, useState } from "react";

import {
  BUILTIN_CAPTION_TEMPLATES,
  CAPTION_TEMPLATE_SAMPLE,
} from "@/lib/captions";
import {
  TemplatePreviewCanvas,
  type TemplatePreviewFrame,
} from "./StyleInspector";
import { ensureRenderingFontsLoaded } from "@/lib/fonts/fontLoader";

const REVIEW_FRAMES: readonly {
  id: TemplatePreviewFrame;
  label: string;
}[] = [
  { id: "bright", label: "Bright frame" },
  { id: "dark", label: "Dark frame" },
  { id: "skin-tone", label: "Skin-tone frame" },
  { id: "product-shelf", label: "Product-shelf frame" },
];

export function TemplateReadabilityGallery() {
  const [fontStatus, setFontStatus] = useState<"loading" | "loaded" | "error">("loading");
  useEffect(() => {
    let active = true;
    void ensureRenderingFontsLoaded("unicode")
      .then(() => { if (active) setFontStatus("loaded"); })
      .catch(() => { if (active) setFontStatus("error"); });
    return () => { active = false; };
  }, []);

  return (
    <main className="cd-template-review-page" data-font-status={fontStatus}>
      <header className="cd-template-review-header">
        <h1>CaptionDeck template readability</h1>
        <p>Development-only review surface. All template colors remain proposed.</p>
      </header>
      <div className="cd-template-review-list">
        {BUILTIN_CAPTION_TEMPLATES.map((template) => (
          <section className="cd-template-review-card" key={template.id}>
            <h2>{template.name}</h2>
            <p>{template.description}</p>
            {template.highlight.mode === "sweep" && <p>Voice sweep shown partway through the words; colors are proposed.</p>}
            <div className="cd-template-review-frames">
              {REVIEW_FRAMES.map((frame) => (
                <figure key={frame.id}>
                  <TemplatePreviewCanvas
                    configuration={template}
                    halfSweepPreview={template.highlight.mode === "sweep"}
                    frame={frame.id}
                    fontReadinessKey={fontStatus}
                    sampleText={CAPTION_TEMPLATE_SAMPLE}
                    label={`${template.name} on ${frame.label}: ${CAPTION_TEMPLATE_SAMPLE}`}
                  />
                  <figcaption>{frame.label}</figcaption>
                </figure>
              ))}
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}
