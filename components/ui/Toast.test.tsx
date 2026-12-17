// @vitest-environment jsdom
import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toast } from "./Toast";

describe("Toast", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });
  const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

  it("closes a success toast by itself after 4 seconds", () => {
    const onDismiss = vi.fn();
    render(<Toast tone="success" message="Project deleted" onDismiss={onDismiss} />);
    wait(3900);
    expect(screen.getByRole("status").textContent).toContain("Project deleted");
    wait(150);
    wait(200);
    expect(screen.queryByRole("status")).toBeNull();
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it.each(["error", "working"] as const)("keeps a %s toast on screen", (tone) => {
    render(<Toast tone={tone} message="Still here" />);
    wait(60_000);
    expect(screen.getByText("Still here")).toBeTruthy();
  });

  it("keeps a sticky warning until it is closed by hand", () => {
    render(<Toast tone="warning" sticky message="Audio was not converted" />);
    wait(60_000);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss notification" }));
    wait(200);
    expect(screen.queryByText("Audio was not converted")).toBeNull();
  });

  it("pauses while the pointer is over it", () => {
    render(<Toast tone="info" message="Copied" />);
    wait(3000);
    fireEvent.pointerEnter(screen.getByRole("status"));
    wait(10_000);
    expect(screen.getByText("Copied")).toBeTruthy();
    fireEvent.pointerLeave(screen.getByRole("status"));
    wait(1100);
    wait(200);
    expect(screen.queryByText("Copied")).toBeNull();
  });

  it("runs its action", () => {
    const onClick = vi.fn();
    render(<Toast tone="error" message="Export failed" action={{ label: "Try again", onClick }} />);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
