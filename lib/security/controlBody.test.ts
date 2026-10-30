import { describe, expect, it, vi } from "vitest";
import { CONTROL_BODY_BYTES, readControlJson, readControlText } from "./controlBody";
import { hasUnexpectedBody } from "../transcription/jobApi";
import { createReservationPost } from "../../app/api/transcription/reservations/route";
import { createCaptionPresetPost } from "../../app/api/caption-presets/route";
import { createCaptionPresetPatch } from "../../app/api/caption-presets/[presetId]/route";
import { createFinalizePost } from "../../app/api/transcription/jobs/[jobId]/finalize/route";
import { AuthenticationRequiredError } from "../auth/session";
import type { CaptionPresetRepository } from "../captions/presetServer";

function streamed(parts: Uint8Array[], length?: string) {
  const cancel = vi.fn();
  const stream = new ReadableStream<Uint8Array>({ start(controller) { for (const part of parts) controller.enqueue(part); }, cancel });
  const request = new Request("http://localhost/api/control", { method: "POST", body: stream, duplex: "half", headers: length ? { "Content-Length": length } : {} } as RequestInit);
  return { request, cancel, stream };
}
const user = { id: "11111111-1111-4111-8111-111111111111" } as never;
const id = "22222222-2222-4222-8222-222222222222";
describe("streamed control body limits", () => {
  it.each([undefined, "1", "9999999"])("counts streamed bytes despite Content-Length %s and cancels before further work", async length => {
    const { request, cancel, stream } = streamed([new Uint8Array(8192), new Uint8Array(8192), new Uint8Array(1)], length);
    await expect(readControlText(request)).rejects.toThrow("CONTROL_BODY_TOO_LARGE");
    expect(cancel).toHaveBeenCalledOnce(); expect(stream.locked).toBe(false);
  });
  it("accepts exactly 16 KiB and releases the reader", async () => {
    const bytes = new TextEncoder().encode('"' + "a".repeat(CONTROL_BODY_BYTES - 2) + '"');
    const stream = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(bytes); c.close(); } });
    const request = new Request("http://localhost", { method: "POST", body: stream, duplex: "half" } as RequestInit);
    expect(await readControlJson(request)).toBe("a".repeat(CONTROL_BODY_BYTES - 2)); expect(stream.locked).toBe(false);
  });
  it.each(["{", "", '"unterminated'])("rejects malformed JSON %s", async body => {
    await expect(readControlJson(new Request("http://localhost", { method: "POST", body }))).rejects.toThrow();
  });
  it("counts UTF-8 bytes rather than characters and rejects invalid UTF-8", async () => {
    const { request, cancel } = streamed([new TextEncoder().encode("සි".repeat(4096))]);
    await expect(readControlText(request)).rejects.toThrow("CONTROL_BODY_TOO_LARGE"); expect(cancel).toHaveBeenCalledOnce();
    await expect(readControlText(new Request("http://localhost", { method: "POST", body: new Uint8Array([0xff]) }))).rejects.toThrow();
  });
  it("preserves the empty-body contract but rejects oversized whitespace", async () => {
    expect(await hasUnexpectedBody(new Request("http://localhost"))).toBe(false);
    expect(await hasUnexpectedBody(new Request("http://localhost", { method: "POST", body: " \n " }))).toBe(false);
    expect(await hasUnexpectedBody(new Request("http://localhost", { method: "POST", body: " ".repeat(CONTROL_BODY_BYTES + 1) }))).toBe(true);
  });
  it("reservation preserves 400 for oversized and malformed JSON before reserving", async () => {
    const reserve = vi.fn(); const handler = createReservationPost({ verify: async () => user, reserve });
    for (const body of [" ".repeat(CONTROL_BODY_BYTES + 1), "{"]) {
      const response = await handler(new Request("http://localhost", { method: "POST", body }));
      expect(response.status).toBe(400); expect(await response.json()).toMatchObject({ errorCode: "INVALID_JSON" });
    }
    expect(reserve).not.toHaveBeenCalled();
  });
  it("reservation authenticates before reading an oversized stream", async () => {
    const reserve = vi.fn(); const { request, cancel } = streamed([new Uint8Array(CONTROL_BODY_BYTES + 1)]);
    const response = await createReservationPost({ verify: async () => { throw new AuthenticationRequiredError(); }, reserve })(request);
    expect(response.status).toBe(401); expect(request.bodyUsed).toBe(false); expect(cancel).not.toHaveBeenCalled(); expect(reserve).not.toHaveBeenCalled();
    await request.body!.cancel();
  });
  it("preset create and rename preserve their 400 codes without repository calls", async () => {
    const repository = { create: vi.fn(), rename: vi.fn() } as unknown as CaptionPresetRepository;
    const post = await createCaptionPresetPost({ verify: async () => user, repository })(new Request("http://localhost", { method: "POST", body: "x".repeat(CONTROL_BODY_BYTES + 1) }));
    expect(post.status).toBe(400); expect(await post.json()).toMatchObject({ errorCode: "PRESET_INVALID" });
    const patch = await createCaptionPresetPatch({ verify: async () => user, repository })(new Request("http://localhost", { method: "PATCH", body: "x".repeat(CONTROL_BODY_BYTES + 1) }), { params: Promise.resolve({ presetId: id }) });
    expect(patch.status).toBe(400); expect(await patch.json()).toMatchObject({ errorCode: "PRESET_NAME_INVALID" });
    expect(repository.create).not.toHaveBeenCalled(); expect(repository.rename).not.toHaveBeenCalled();
  });
  it("finalize preserves 422 for streamed oversized whitespace without executing", async () => {
    const execute = vi.fn(); const { request, cancel } = streamed([new TextEncoder().encode(" ".repeat(CONTROL_BODY_BYTES + 1))], "1");
    const response = await createFinalizePost({ verify: async () => user, execute })(request, { params: Promise.resolve({ jobId: id }) });
    expect(response.status).toBe(422); expect(cancel).toHaveBeenCalledOnce(); expect(execute).not.toHaveBeenCalled();
  });
});
