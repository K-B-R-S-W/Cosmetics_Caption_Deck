// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { EXPORT_SETTINGS_STORAGE_KEY } from "@/lib/export/exportOptions";
import { ExportOptionsDialog } from "./ExportOptionsDialog";

describe("ExportOptionsDialog", () => {
  beforeEach(() => {
    localStorage.clear();
    HTMLDialogElement.prototype.showModal = function showModal() {
      this.setAttribute("open", "");
    };
    HTMLDialogElement.prototype.close = function close() {
      this.removeAttribute("open");
    };
  });

  it("shows dimensions, fixed MP4 format, and prevents upscaling", () => {
    render(<ExportOptionsDialog
      isOpen sourceWidth={720} sourceHeight={1280} durationSeconds={60}
      onClose={vi.fn()} onExport={vi.fn()}
    />);
    expect(screen.getByRole("radio", { name: /Original/u })).toBeChecked();
    expect(screen.getByRole("radio", { name: /1080p/u })).toBeDisabled();
    expect(screen.getByRole("radio", { name: /720p/u })).toBeEnabled();
    expect(screen.getByText("MP4 (H.264, AAC)")).toBeVisible();
    expect(screen.getByText(/TikTok, Reels and Shorts/u)).toBeVisible();
    expect(screen.getByText(/shorter side/u)).toBeVisible();
    expect(screen.getAllByText(/estimated/u)).toHaveLength(3);
  });

  it("is keyboard operable and remembers the confirmed choices", () => {
    const onExport = vi.fn();
    render(<ExportOptionsDialog
      isOpen sourceWidth={2160} sourceHeight={3840} durationSeconds={60}
      onClose={vi.fn()} onExport={onExport}
    />);
    const resolution = screen.getByRole("radio", { name: /720p/u });
    resolution.focus();
    fireEvent.click(resolution);
    fireEvent.click(screen.getByRole("radio", { name: /Low/u }));
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    expect(onExport).toHaveBeenCalledWith({ resolution: "720p", quality: "low" });
    expect(JSON.parse(localStorage.getItem(EXPORT_SETTINGS_STORAGE_KEY)!)).toEqual({
      resolution: "720p", quality: "low",
    });
  });

  it("restores a remembered choice and closes with Escape", () => {
    localStorage.setItem(EXPORT_SETTINGS_STORAGE_KEY, JSON.stringify({
      resolution: "1080p", quality: "medium",
    }));
    const onClose = vi.fn();
    render(<ExportOptionsDialog
      isOpen sourceWidth={2160} sourceHeight={3840} durationSeconds={60}
      onClose={onClose} onExport={vi.fn()}
    />);
    expect(screen.getByRole("radio", { name: /1080p/u })).toBeChecked();
    expect(screen.getByRole("radio", { name: /Medium/u })).toBeChecked();
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
