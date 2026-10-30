// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ProviderKeySettings } from "./ProviderKeySettings";

const none = { enabled: true, hasKey: false, last4: null, status: null, updatedAt: null };
const saved = { enabled: true, hasKey: true, last4: "7c1e", status: "active", updatedAt: "2026-10-30T00:00:00Z" };
const marker = "SENTINEL-UI-API-KEY-7c1e";
const originalDialogMethods = new Map(["showModal", "close"].map(name => [name, Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, name)]));
beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, writable: true, value: function (this: HTMLDialogElement) { this.setAttribute("open", ""); } });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, writable: true, value: function (this: HTMLDialogElement) { this.removeAttribute("open"); } });
});
afterEach(() => {
  cleanup(); vi.restoreAllMocks();
  for (const [name, descriptor] of originalDialogMethods) {
    if (descriptor) Object.defineProperty(HTMLDialogElement.prototype, name, descriptor);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, name);
  }
});
async function open(transport: typeof fetch) {
  render(<ProviderKeySettings transport={transport} />);
  const settings = await screen.findByRole("menuitem", { name: "Settings" }); settings.focus(); fireEvent.click(settings);
  await screen.findByRole("dialog", { name: "Settings" });
  return { settings, input: screen.getByLabelText("Gemini API key") as HTMLInputElement };
}
it("hides every API-key control when the feature is off", async () => {
  const transport = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "Not available" }), { status: 404 }));
  await act(async () => { render(<ProviderKeySettings transport={transport} />); });
  expect(transport).toHaveBeenCalledOnce(); expect(screen.queryByRole("menuitem", { name: "Settings" })).toBeNull(); expect(screen.queryByLabelText("Gemini API key")).toBeNull(); expect(document.body).not.toHaveTextContent("API key");
});
it("opens a password input, saves and replaces without retaining the key in the DOM", async () => {
  const transport = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify(none))).mockImplementation(async () => new Response(JSON.stringify(saved)));
  const { input } = await open(transport);
  expect(input).toHaveAttribute("type", "password"); expect(input).toHaveAttribute("autocomplete", "off");
  expect(screen.getByRole("status")).toHaveTextContent("Using the shared key");
  for (const value of [marker, "SENTINEL-UI-REPLACEMENT-7c1e"]) {
    fireEvent.change(input, { target: { value } }); fireEvent.submit(input.closest("form")!);
    expect(input.value).toBe("");
    await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toBeEnabled());
    expect(screen.getByRole("status")).toHaveTextContent("Using your own key ending in 7c1e");
    const options = transport.mock.calls.at(-1)![1]; expect(options.method).toBe("PUT"); expect(JSON.parse(options.body)).toEqual({ key: value });
    expect(document.body.innerHTML).not.toContain(value); expect(input.value).toBe("");
  }
});
it("requires explicit removal confirmation and keeps the key on cancel", async () => {
  const transport = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify(saved))).mockImplementation(async () => new Response(JSON.stringify(none)));
  await open(transport);
  fireEvent.click(screen.getByRole("button", { name: "Remove" }));
  expect(screen.getByRole("group", { name: "Confirm key removal" })).toBeVisible(); expect(transport).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Keep key" })); expect(transport).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Remove" })); fireEvent.click(screen.getByRole("button", { name: "Remove key" }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Using the shared key"));
  expect(transport.mock.calls.at(-1)![1].method).toBe("DELETE"); expect(transport.mock.calls.at(-1)![1]).not.toHaveProperty("body");
});
it("shows the rejected state and never displays raw server errors", async () => {
  const transport = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ ...saved, status: "rejected" }))).mockResolvedValueOnce(new Response(JSON.stringify({ error: marker, errorCode: "KEY_REJECTED" }), { status: 400 }));
  const { input } = await open(transport); expect(screen.getByRole("status")).toHaveTextContent("Your key was rejected, please update it");
  fireEvent.change(input, { target: { value: marker } }); fireEvent.submit(input.closest("form")!);
  expect(await screen.findByRole("alert")).toHaveTextContent("Your key was rejected, please update it."); expect(input.value).toBe(""); expect(document.body.innerHTML).not.toContain(marker);
});
it("traps keyboard focus, closes on native Escape cancellation and restores the opener", async () => {
  const transport = vi.fn().mockImplementation(async () => new Response(JSON.stringify(none)));
  const { settings, input } = await open(transport); await waitFor(() => expect(input).toHaveFocus());
  const dialog = screen.getByRole("dialog", { name: "Settings" }); const last = screen.getByRole("button", { name: "Save" });
  last.focus(); fireEvent.keyDown(dialog, { key: "Tab" }); expect(screen.getByRole("button", { name: "Close dialog" })).toHaveFocus();
  fireEvent(dialog, new Event("cancel", { cancelable: true })); await waitFor(() => expect(settings).toHaveFocus());
  expect(dialog).not.toHaveAttribute("open"); expect(input.value).toBe("");
});
