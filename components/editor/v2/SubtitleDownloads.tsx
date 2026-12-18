"use client";
import React from "react";
import { Button } from "@/components/ui/Button";
import type { CaptionCue } from "@/lib/captions";
import { serializeCaptionCuesToUnicodeSrt } from "@/lib/captions/srt";
import { serializeCaptionCuesToFmSrt } from "@/lib/captions/fmSrt";

function download(content: BlobPart, fileName: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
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
  // Only worked out when there is something to download; it is cheap but there is no reason to do it for nothing.
  const fm = React.useMemo(() => (cues.length ? serializeCaptionCuesToFmSrt(cues) : null), [cues]);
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
        <Button type="button" variant="secondary" size="sm" disabled={!fm}
          onClick={() => fm && download(fm.bytes as BlobPart, `${stem}-fm-abhaya.srt`, "application/x-subrip")}>
          Download FM Abhaya .srt
        </Button>
      </div>
      {fm && fm.lossyCaptions.length > 0 && (
        <p className="cd-export-subtitle-note" role="note">
          {fm.lossyCaptions.length === 1 ? "Caption" : "Captions"} {fm.lossyCaptions.slice(0, 6).join(", ")}{fm.lossyCaptions.length > 6 ? ` and ${fm.lossyCaptions.length - 6} more` : ""} {fm.lossyCaptions.length === 1 ? "has" : "have"} English letters or symbols the old font cannot show. Check {fm.lossyCaptions.length === 1 ? "it" : "them"} in your other tool.
        </p>
      )}
    </fieldset>
  );
}
