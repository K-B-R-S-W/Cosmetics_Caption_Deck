// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import { EDITOR_MODE_STORAGE_KEY, setEditorMode, useEditorMode } from "./editorMode";

beforeEach(() => {
  localStorage.clear();
  act(() => setEditorMode("basic"));
  localStorage.clear();
});

it("is Basic until someone picks Advanced", () => {
  const { result } = renderHook(() => useEditorMode());
  expect(result.current).toBe("basic");
});

it("remembers the choice and tells every open editor", () => {
  const first = renderHook(() => useEditorMode());
  const second = renderHook(() => useEditorMode());
  act(() => setEditorMode("advanced"));
  expect(first.result.current).toBe("advanced");
  expect(second.result.current).toBe("advanced");
  expect(localStorage.getItem(EDITOR_MODE_STORAGE_KEY)).toBe("advanced");
  act(() => setEditorMode("basic"));
  expect(first.result.current).toBe("basic");
});

it("treats anything unexpected in storage as Basic", () => {
  localStorage.setItem(EDITOR_MODE_STORAGE_KEY, "something-else");
  const { result } = renderHook(() => useEditorMode());
  expect(result.current).toBe("basic");
});

it("keeps working for this visit when storage is blocked", () => {
  const original = Storage.prototype.setItem;
  const read = Storage.prototype.getItem;
  Storage.prototype.setItem = () => { throw new Error("blocked"); };
  Storage.prototype.getItem = () => { throw new Error("blocked"); };
  try {
    const { result } = renderHook(() => useEditorMode());
    act(() => setEditorMode("advanced"));
    expect(result.current).toBe("advanced");
  } finally {
    Storage.prototype.setItem = original;
    Storage.prototype.getItem = read;
  }
});
