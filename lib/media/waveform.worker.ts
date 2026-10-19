/// <reference lib="webworker" />

import { ALL_FORMATS, AudioSampleSink, BlobSource, Input } from "mediabunny";

import { WAVEFORM_SAMPLE_RATE } from "./waveform";
import type { WaveformWorkerRequest, WaveformWorkerResponse } from "./waveformClient";

const worker = self as DedicatedWorkerGlobalScope;
const cancelled = new Set<string>();

function post(message: WaveformWorkerResponse, transfer: Transferable[] = []) {
  worker.postMessage(message, transfer);
}

async function decode(
  request: Extract<WaveformWorkerRequest, { type: "decode" }>,
): Promise<void> {
  try {
    const input = new Input({ source: new BlobSource(request.file), formats: ALL_FORMATS });
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw new Error("missing audio track");
    const values = new Float32Array(request.bucketCount * 2);
    values.fill(Number.NaN);
    let lastProgress = -1;

    for await (const sample of new AudioSampleSink(track).samples()) {
      try {
        if (cancelled.has(request.requestId)) {
          post({ type: "cancelled", requestId: request.requestId });
          return;
        }
        const channels = Array.from(
          { length: sample.numberOfChannels },
          () => new Float32Array(sample.numberOfFrames),
        );
        channels.forEach((channel, planeIndex) => {
          sample.copyTo(channel, { planeIndex, format: "f32-planar" });
        });
        const stride = Math.max(1, Math.round(sample.sampleRate / WAVEFORM_SAMPLE_RATE));
        for (let frame = 0; frame < sample.numberOfFrames; frame += stride) {
          let mono = 0;
          for (const channel of channels) mono += channel[frame] / channels.length;
          const timeMs = (sample.timestamp + frame / sample.sampleRate) * 1_000;
          const bucket = Math.max(
            0,
            Math.min(request.bucketCount - 1, Math.floor(timeMs / request.durationMs * request.bucketCount)),
          );
          const offset = bucket * 2;
          values[offset] = Number.isNaN(values[offset]) ? mono : Math.min(values[offset], mono);
          values[offset + 1] = Number.isNaN(values[offset + 1]) ? mono : Math.max(values[offset + 1], mono);
        }
        const progress = Math.min(1, Math.max(0, (sample.timestamp + sample.duration) * 1_000 / request.durationMs));
        const percent = Math.floor(progress * 20) / 20;
        if (percent > lastProgress) {
          lastProgress = percent;
          post({ type: "progress", requestId: request.requestId, progress: percent });
        }
      } finally {
        sample.close();
      }
    }
    for (let index = 0; index < values.length; index += 1) {
      if (Number.isNaN(values[index])) values[index] = 0;
    }
    post({
      type: "complete",
      requestId: request.requestId,
      durationMs: request.durationMs,
      bucketCount: request.bucketCount,
      values: values.buffer,
    }, [values.buffer]);
  } catch {
    post({ type: "error", requestId: request.requestId, code: "WAVEFORM_DECODE_FAILED" });
  } finally {
    cancelled.delete(request.requestId);
  }
}

worker.addEventListener("message", (event: MessageEvent<WaveformWorkerRequest>) => {
  if (event.data.type === "cancel") {
    cancelled.add(event.data.requestId);
    return;
  }
  void decode(event.data);
});

export {};

