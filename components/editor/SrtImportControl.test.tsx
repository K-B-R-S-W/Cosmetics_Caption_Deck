// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { SRT_FIXTURES } from "@/tests/fixtures/srtFixtures";
import { SrtImportControl } from "./SrtImportControl";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});

afterEach(cleanup);

function file(name: string, bytes: Uint8Array): File {
  const body = bytes.slice().buffer as ArrayBuffer;
  const value = new File([body], name, { type: "application/x-subrip" });
  Object.defineProperty(value, "arrayBuffer", {
    value: async () => bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ),
  });
  return value;
}

describe("SrtImportControl", () => {
  it("accepts only .srt and requires an explicit Unicode or Legacy/FM source choice", () => {
    render(<SrtImportControl durationMs={2_000} existingCueCount={0} onConfirm={vi.fn()} />);
    expect(screen.getByLabelText("Choose SRT file")).toHaveAttribute("accept", ".srt");
    expect(screen.getByRole("radio", { name: "Unicode" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Legacy FM, FM Abhaya" })).not.toBeChecked();
  });

  it("previews adjustments and preserves the document until replacement is confirmed", async () => {
    const onConfirm = vi.fn();
    render(<SrtImportControl durationMs={2_000} existingCueCount={2} onConfirm={onConfirm} />);
    fireEvent.change(screen.getByLabelText("Choose SRT file"), {
      target: { files: [file("captions.srt", SRT_FIXTURES.overlappingSub300PastDuration)] },
    });

    const dialog = await screen.findByRole("dialog", { name: "Preview Unicode SRT import" });
    expect(dialog).toHaveTextContent("cues adjusted during timing normalization");
    expect(screen.getByRole("list", { name: "Timing adjustments" })).toHaveTextContent(
      /overlap|300 ms|video duration/i,
    );
    expect(onConfirm).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Replace existing captions" }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledOnce());
    expect(onConfirm.mock.calls[0][0]).toHaveLength(3);
  });

  it("cancels without changing captions", async () => {
    const onConfirm = vi.fn();
    render(<SrtImportControl durationMs={2_000} existingCueCount={1} onConfirm={onConfirm} />);
    fireEvent.change(screen.getByLabelText("Choose SRT file"), {
      target: { files: [file("unicode.srt", SRT_FIXTURES.sinhalaWithJoiners)] },
    });
    await screen.findByRole("dialog", { name: "Preview Unicode SRT import" });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("shows safe actionable errors for invalid encoding and extension", async () => {
    render(<SrtImportControl durationMs={2_000} existingCueCount={0} onConfirm={vi.fn()} />);
    const input = screen.getByLabelText("Choose SRT file");
    fireEvent.change(input, {
      target: { files: [file("captions.txt", SRT_FIXTURES.sinhalaWithJoiners)] },
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(".srt extension");

    fireEvent.change(input, {
      target: { files: [file("captions.srt", SRT_FIXTURES.utf16)] },
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("Save this subtitle file as UTF-8");
  });

  it("previews an explicitly selected FM SRT as Unicode and records source metadata", async () => {
    const onConfirm = vi.fn();
    render(<SrtImportControl durationMs={2_000} existingCueCount={0} onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole("radio", { name: "Legacy FM, FM Abhaya" }));
    fireEvent.change(screen.getByLabelText("Choose SRT file"), {
      target: { files: [file("legacy.srt", new TextEncoder().encode(
        "1\n00:00:00,000 --> 00:00:01,000\nwms\n",
      ))] },
    });
    const dialog = await screen.findByRole("dialog", { name: "Preview Legacy / FM SRT import" });
    expect(dialog).toHaveTextContent("අපි");
    expect(dialog).toHaveTextContent("mapping version 7");
    fireEvent.click(screen.getByRole("button", { name: "Import captions" }));
    const cue = onConfirm.mock.calls[0][0][0];
    expect(cue.text).toBe("අපි");
    expect(cue.legacyImportSource).toEqual({ fontId: "fm-abhaya", mappingVersion: 8 });
  });

  it("keeps unresolved legacy source visible and prevents a lossy import", async () => {
    const onConfirm = vi.fn();
    render(<SrtImportControl durationMs={2_000} existingCueCount={0} onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole("radio", { name: "Legacy FM, FM Abhaya" }));
    fireEvent.change(screen.getByLabelText("Choose SRT file"), {
      target: { files: [file("legacy.srt", new TextEncoder().encode(
        "1\n00:00:00,000 --> 00:00:01,000\nC\n",
      ))] },
    });
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Original legacy text: C");
    expect(screen.getByRole("button", { name: "Import captions" })).toBeDisabled();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

it("document-only import retains cues beyond the current logical range",async()=>{
 const confirm=vi.fn();render(<SrtImportControl documentOnly durationMs={2000} existingCueCount={0} onConfirm={confirm}/>);
 fireEvent.change(screen.getByLabelText("Choose SRT file"),{target:{files:[file("long.srt",new TextEncoder().encode("1\n00:00:00,000 --> 00:00:08,000\nRetain all timing\n"))]}});
 const dialog=await screen.findByRole("dialog");expect(dialog).not.toHaveTextContent("clamped to the video duration");
 fireEvent.click(screen.getByRole("button",{name:"Import captions"}));expect(confirm.mock.calls[0][0][0].endMs).toBe(8000);
});
