"use client";

import React, { useState } from "react";

import { LegacyCaptionInput } from "./LegacyCaptionInput";
import { LegacyInputModeControl } from "./LegacyInputModeControl";

export function LegacyInputGallery() {
  const [legacyMode, setLegacyMode] = useState(true);
  const [text, setText] = useState("අද ");

  return (
    <main className="cd-legacy-input-gallery">
      <header>
        <p className="cd-eyebrow">Development-only review</p>
        <h1>Legacy input previews</h1>
        <p>Document text stays Unicode. FM keys remain transient until confirmed.</p>
      </header>
      <section className="cd-legacy-input-gallery-card">
        <h2>Caption input</h2>
        <LegacyInputModeControl enabled={legacyMode} onChange={setLegacyMode} />
        <LegacyCaptionInput
          value={text}
          legacyMode={legacyMode}
          ariaLabel="Gallery caption text"
          onCommit={setText}
        />
        <p className="cd-panel-desc">Stored Unicode: {text}</p>
      </section>
    </main>
  );
}
