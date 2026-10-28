import { sourceHandleKey, browserSourceHandleStore, eraseAccountSources } from "./sourceHandleStore";
import { describe, expect, it, vi } from "vitest";

import {
  clearSourceHandle,
  chooseSourceFile,
  recoverSourceFile,
  saveSourceHandle,
  type SourceFileHandle,
  type SourceHandleStore,
} from "./sourceHandleStore";

function testFile(): File {
  return new File([new Uint8Array([1, 2, 3])], "source.mp4", {
    type: "video/mp4",
  });
}

function handle(permission: PermissionState): SourceFileHandle & {
  queryPermission: ReturnType<typeof vi.fn>;
  requestPermission: ReturnType<typeof vi.fn>;
  getFile: ReturnType<typeof vi.fn>;
} {
  return {
    kind: "file",
    name: "source.mp4",
    queryPermission: vi.fn().mockResolvedValue(permission),
    requestPermission: vi.fn().mockResolvedValue(permission),
    getFile: vi.fn().mockResolvedValue(testFile()),
  };
}

function store(saved: SourceFileHandle | null): SourceHandleStore & {
  load: ReturnType<typeof vi.fn>;
  save: ReturnType<typeof vi.fn>;
  clear: ReturnType<typeof vi.fn>;
} {
  return {
    load: vi.fn().mockResolvedValue(saved),
    save: vi.fn().mockResolvedValue(undefined),
    clear: vi.fn().mockResolvedValue(undefined),
  };
}

describe("local source file-handle recovery", () => {
  it("falls back when no handle is stored", async () => {
    const storage = store(null);
    await expect(recoverSourceFile("project-1", storage)).resolves.toEqual({
      status: "fallback",
    });
  });

  it("recovers a granted handle without requesting permission again", async () => {
    const saved = handle("granted");
    const result = await recoverSourceFile("project-1", store(saved));

    expect(result).toMatchObject({ status: "recovered", handle: saved });
    expect(saved.requestPermission).not.toHaveBeenCalled();
    expect(saved.getFile).toHaveBeenCalledOnce();
  });

  it("requests permission once when Chrome reports prompt", async () => {
    const saved = handle("prompt");
    saved.requestPermission.mockResolvedValue("granted");

    await expect(recoverSourceFile("project-1", store(saved), true))
      .resolves.toMatchObject({ status: "recovered" });
    expect(saved.requestPermission).toHaveBeenCalledOnce();
    expect(saved.requestPermission).toHaveBeenCalledWith({ mode: "read" });
  });

  it("falls back without reading the file when permission is denied", async () => {
    const saved = handle("denied");

    await expect(recoverSourceFile("project-1", store(saved))).resolves.toEqual({
      status: "fallback",
    });
    expect(saved.requestPermission).not.toHaveBeenCalled();
    expect(saved.getFile).not.toHaveBeenCalled();
  });

  it("clears a moved or deleted file handle and falls back", async () => {
    const saved = handle("granted");
    saved.getFile.mockRejectedValue(new DOMException("missing", "NotFoundError"));
    const storage = store(saved);

    await expect(recoverSourceFile("project-1", storage)).resolves.toEqual({
      status: "fallback",
    });
    expect(storage.clear).toHaveBeenCalledWith("project-1");
  });

  it("returns unsupported so the normal picker can be used", async () => {
    await expect(chooseSourceFile({} as Window)).resolves.toEqual({
      status: "unsupported",
    });
  });

  it("returns the user-approved handle and its File", async () => {
    const selected = handle("granted");
    const showOpenFilePicker = vi.fn().mockResolvedValue([selected]);

    await expect(chooseSourceFile({ showOpenFilePicker } as never))
      .resolves.toMatchObject({ status: "selected", handle: selected });
    expect(showOpenFilePicker).toHaveBeenCalledOnce();
  });

  it("clears the project-keyed handle when the source is removed", async () => {
    const storage = store(handle("granted"));

    await clearSourceHandle("project-1", storage);

    expect(storage.clear).toHaveBeenCalledOnce();
    expect(storage.clear).toHaveBeenCalledWith("project-1");
  });

  it("stores a user-approved handle under the project ID", async () => {
    const selected = handle("granted");
    const storage = store(null);

    await saveSourceHandle("project-1", selected, storage);

    expect(storage.save).toHaveBeenCalledOnce();
    expect(storage.save).toHaveBeenCalledWith("project-1", selected);
  });
});

describe("account-scoped source handles",()=>{
 it("partitions account and project keys and never aliases a legacy project key",()=>{
  expect(sourceHandleKey("A","P")).toBe("v2:A:P");
  expect(sourceHandleKey("A","P")).not.toBe(sourceHandleKey("B","P"));
  expect(sourceHandleKey("A","P")).not.toBe(sourceHandleKey("A","Q"));
  expect(()=>sourceHandleKey("","P")).toThrow();
 });
 it("passive prompt does not request permission or read the File",async()=>{
  const saved=handle("prompt");
  expect(await recoverSourceFile(sourceHandleKey("A","P"),store(saved))).toMatchObject({status:"permission-needed"});
  expect(saved.requestPermission).not.toHaveBeenCalled();expect(saved.getFile).not.toHaveBeenCalled();
 });
 it("erases only the requested account through the store contract",async()=>{
  const clearAccount=vi.fn(async()=>{});await eraseAccountSources("A",{...store(null),clearAccount});
  expect(clearAccount).toHaveBeenCalledExactlyOnceWith("A");
 });
 it("handles an unavailable IndexedDB without a recovery promise",async()=>{
  expect(await browserSourceHandleStore.load(sourceHandleKey("A","P"))).toBeNull();
 });
});
