export const CONTROL_BODY_BYTES = 16 * 1024;
// Count actual bytes as they arrive. Content-Length is deliberately irrelevant.
export async function readControlText(request: Request): Promise<string> {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > CONTROL_BODY_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new Error("CONTROL_BODY_TOO_LARGE");
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}
export async function readControlJson(request: Request): Promise<unknown> {
  return JSON.parse(await readControlText(request));
}
