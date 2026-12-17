"use client";
import React from "react";
import { Button } from "@/components/ui/Button";
import type { CaptionCue } from "@/lib/captions";
import { serializeCaptionCuesToUnicodeSrt } from "@/lib/captions/srt";

function download(text: string, fileName: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function safeFileStem(title: string): string {
  return title.replace(/[\\/:*?"<>|\u0000-\u001f]+/gu, " ").replace(/\s+/gu, " ").trim() || "captions";
}

export function SubtitleDownloads({ cues, title }: Readonly<{ cues: readonly CaptionCue[]; title: string }>) {
  const stem = safeFileStem(title);
  return (
    <fieldset className="cd-export-options-group cd-export-subtitles">
      <legend>Subtitle files</legend>
      <div className="cd-export-subtitle-actions">
        <Button type="button" variant="secondary" size="sm" disabled={cues.length === 0}
          onClick={() => download(serializeCaptionCuesToUnicodeSrt(cues), `${stem}.srt`, "application/x-subrip;charset=utf-8")}>
          Download .srt
        </Button>
        <Button type="button" variant="secondary" size="sm" disabled={cues.length === 0}
          onClick={() => download(cues.map((cue) => cue.text).join("\n"), `${stem}.txt`, "text/plain;charset=utf-8")}>
          Download .txt
        </Button>
      </div>
    </fieldset>
  );
}
