import { expect, it } from "vitest";
import { ExportSession } from "./exportSession";

it("fences cancellation, superseded success/progress and stale finalizers", () => {
  const session = new ExportSession();
  const old = session.begin();
  const current = session.begin();
  expect(old.signal.aborted).toBe(true);
  expect(old.isCurrent()).toBe(false);
  old.finish();
  expect(current.isCurrent()).toBe(true);
  session.cancel();
  expect(current.isCurrent()).toBe(false);
  expect(current.signal.aborted).toBe(true);
  session.cancel();
  const retry = session.begin();
  expect(retry.isCurrent()).toBe(true);
  retry.finish();
  expect(retry.isCurrent()).toBe(false);
});

it("only allows a current completion to invoke download after deferred work", async () => {
  const session = new ExportSession();
  const first = session.begin();
  let complete!: () => void;
  let downloads = 0;
  const pending = new Promise<void>(resolve => { complete = resolve; }).then(() => {
    if (first.isCurrent()) downloads++;
  });
  session.cancel();
  const second = session.begin();
  complete(); await pending;
  expect(downloads).toBe(0);
  expect(second.isCurrent()).toBe(true);
});
