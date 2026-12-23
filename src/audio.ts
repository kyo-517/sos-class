import { api } from "./core";
import type { Cue } from "./replay";

export async function listen(
  stream: MediaStream,
  space: string,
  emit: (cue: Cue) => void,
  fail: (reason: string) => void,
) {
  const ctx = new AudioContext({ sampleRate: 16000 });
  try {
    await ctx.audioWorklet.addModule("/speech-worklet.js");
    await ctx.resume();
    const input = ctx.createMediaStreamSource(stream);
    const worklet = new AudioWorkletNode(ctx, "lecture-recorder", {
      channelCount: 1,
      channelCountMode: "explicit",
    });
    let pending = Promise.resolve();
    let resolve!: () => void;
    const drained = new Promise<void>((r) => {
      resolve = r;
    });
    worklet.port.onmessage = ({ data }) => {
      if (data.done) {
        resolve();
        return;
      }
      pending = pending
        .then(async () => {
          const { segments } = await api(
            "speech?space=" + space,
            new Blob([data.samples]),
          );
          for (const segment of segments)
            emit({
              ...segment,
              time: data.time + segment.time,
              end: data.time + segment.end,
            });
        })
        .catch((e) => fail(e.message));
    };
    input.connect(worklet).connect(ctx.destination);
    return async () => {
      input.disconnect();
      worklet.port.postMessage("flush");
      await Promise.race([drained, new Promise((r) => setTimeout(r, 2000))]);
      await ctx.close();
      await pending;
    };
  } catch (e) {
    await ctx.close();
    throw e;
  }
}
