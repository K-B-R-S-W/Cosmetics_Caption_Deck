import { checkExportAbort, ExportError } from "./exportErrors";
import type { VerifiedExport } from "./verifyExport";

export function safeExportFilename(title: string): string {
  let name = Array.from(title.normalize("NFC").replace(/[\p{Cc}<>:"/\\|?*]/gu, "_").trim())
    .slice(0, 100).join("").replace(/\.mp4$/i, "").replace(/[. ]+$/g, "");
  if (!name) name = "captioned";
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) name = `export-${name}`;
  return `${name}.mp4`;
}

type RetainedArtifact = Readonly<VerifiedExport & { url: string; filename: string }>;
type ArtifactDependencies = {
  createURL: (blob: Blob) => string;
  revokeURL: (url: string) => void;
  download: (url: string, filename: string) => void;
};
const browserDependencies: ArtifactDependencies = {
  createURL: blob => URL.createObjectURL(blob),
  revokeURL: url => URL.revokeObjectURL(url),
  download: (url, filename) => {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.append(anchor);
    try { anchor.click(); } finally { anchor.remove(); }
  },
};

/** One page-lifetime artifact; no storage, cloud persistence or save acknowledgement. */
export class ExportArtifact {
  private current: RetainedArtifact | null = null;
  constructor(private readonly dependencies: ArtifactDependencies = browserDependencies) {}

  get artifact(): RetainedArtifact | null { return this.current; }

  retain(result: VerifiedExport, title: string, signal?: AbortSignal): void {
    checkExportAbort(signal);
    if (result.verified !== true) throw new ExportError("VERIFICATION_FAILED");
    const filename = safeExportFilename(title);
    this.clear();
    const url = this.dependencies.createURL(result.blob);
    try {
      checkExportAbort(signal);
      this.current = Object.freeze({ blob: result.blob, verified: true, url, filename });
    } catch (error) {
      this.dependencies.revokeURL(url);
      throw error;
    }
  }

  requestDownload(signal?: AbortSignal): boolean {
    checkExportAbort(signal);
    if (!this.current) return false;
    this.dependencies.download(this.current.url, this.current.filename);
    return true;
  }

  clear(): void {
    const previous = this.current;
    this.current = null;
    if (previous) this.dependencies.revokeURL(previous.url);
  }
}
