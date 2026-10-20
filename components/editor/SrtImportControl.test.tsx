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
  it("accepts only .srt and exposes no legacy conversion path", () => {
    render(<SrtImportControl durationMs={2_000} existingCueCount={0} onConfirm={vi.fn()} />);
    expect(screen.getByLabelText("Choose Unicode SRT file")).toHaveAttribute("accept", ".srt");
    expect(screen.queryByText(/Legacy|FM|ASCII/i)).not.toBeInTheDocument();
  });

  it("previews adjustments and preserves the document until replacement is confirmed", async () => {
    const onConfirm = vi.fn();
    render(<SrtImportControl durationMs={2_000} existingCueCount={2} onConfirm={onConfirm} />);
    fireEvent.change(screen.getByLabelText("Choose Unicode SRT file"), {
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
    fireEvent.change(screen.getByLabelText("Choose Unicode SRT file"), {
      target: { files: [file("unicode.srt", SRT_FIXTURES.sinhalaWithJoiners)] },
    });
    await screen.findByRole("dialog", { name: "Preview Unicode SRT import" });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("shows safe actionable errors for invalid encoding and extension", async () => {
    render(<SrtImportControl durationMs={2_000} existingCueCount={0} onConfirm={vi.fn()} />);
    const input = screen.getByLabelText("Choose Unicode SRT file");
    fireEvent.change(input, {
      target: { files: [file("captions.txt", SRT_FIXTURES.sinhalaWithJoiners)] },
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(".srt extension");

    fireEvent.change(input, {
      target: { files: [file("captions.srt", SRT_FIXTURES.utf16)] },
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("Save this subtitle file as UTF-8");
  });
});
