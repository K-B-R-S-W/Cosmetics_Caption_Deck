// @vitest-environment jsdom
import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createProjectDocument } from "@/lib/captions/document";
import { HighlightKeyWordsSwitch, SmartStylesPanel } from "./SmartStylesPanel";

const doc = (smartStyle?: Record<string, unknown>) => createProjectDocument({
  cues: [{ id: "a", startMs: 0, endMs: 2000, text: "Big sale today", words: [] }],
  ...(smartStyle ? { smartStyle } : {}),
});
const marks = [{ cueId: "a", line: 0, words: [{ i: 0, w: "Big", score: 0.9 }] }];
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("Smart Styles panel", () => {
  it("finds moments for the edited layer only and stores them", async () => {
    const dispatch = vi.fn();
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ marks }), { status: 200 }));
    render(<SmartStylesPanel document={doc()} dispatch={dispatch} projectId="p1" layerId="layer-2" />);
    fireEvent.click(screen.getByRole("button", { name: "Find them" }));
    await waitFor(() => expect(dispatch).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0][0]).toBe("/api/projects/p1/smart-styles");
    expect(JSON.parse(fetchMock.mock.calls[0][1]!.body as string)).toEqual({ layerId: "layer-2" });
    const command = dispatch.mock.calls[0][0];
    expect(command).toMatchObject({ type: "setProjectEffect", key: "smartStyle" });
    expect(command.value.marks).toEqual(marks);
    expect(command.value.enabled).toBe(true);
  });
  it("shows a calm message when the look fails", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ error: "Try later." }), { status: 502 }));
    render(<SmartStylesPanel document={doc()} dispatch={vi.fn()} projectId="p1" layerId="base" />);
    fireEvent.click(screen.getByRole("button", { name: "Find them" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Try later.");
  });
  it("switches a mark off by hand and changes the pack and level", () => {
    const dispatch = vi.fn();
    const stored = { enabled: true, pack: "pop", level: "some", marks, off: [] };
    render(<SmartStylesPanel document={doc(stored)} dispatch={dispatch} projectId="p1" layerId="base" />);
    fireEvent.click(screen.getByRole("checkbox", { name: /Word\s*Big/ }));
    expect(dispatch.mock.calls[0][0].value.off).toEqual(["a:0"]);
    fireEvent.click(screen.getByRole("button", { name: /Big and bold/ }));
    expect(dispatch.mock.calls[1][0].value.pack).toBe("bold");
    fireEvent.click(screen.getByRole("button", { name: "Many" }));
    expect(dispatch.mock.calls[2][0].value.level).toBe("many");
  });
  it("Basic: one press finds and turns it on", async () => {
    const dispatch = vi.fn();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ marks }), { status: 200 }));
    render(<HighlightKeyWordsSwitch document={doc()} dispatch={dispatch} projectId="p1" layerId="base" basic />);
    await act(async () => { fireEvent.click(screen.getByRole("switch")); });
    await waitFor(() => expect(dispatch).toHaveBeenCalled());
    expect(dispatch.mock.calls[0][0].value).toMatchObject({ enabled: true, pack: "pop" });
  });
  it("Basic: turning on again does not call Gemini when moments are already stored", () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const dispatch = vi.fn();
    render(<HighlightKeyWordsSwitch document={doc({ enabled: false, pack: "pop", level: "some", marks, off: [] })} dispatch={dispatch} projectId="p1" layerId="base" basic />);
    fireEvent.click(screen.getByRole("switch"));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(dispatch.mock.calls[0][0].value.enabled).toBe(true);
  });
});
