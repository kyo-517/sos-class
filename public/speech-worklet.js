// The graph runs at 16 kHz. Flush on pauses or every 14 seconds.
class LectureRecorder extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Float32Array(sampleRate * 15);
    this.n = 0;
    this.total = 0;
    this.quiet = 0;
    this.port.onmessage = () => {
      this.flush();
      this.port.postMessage({ done: true });
    };
  }
  flush() {
    if (this.n > sampleRate * 0.18) {
      const samples = this.buf.slice(0, this.n);
      this.port.postMessage(
        {
          samples,
          time: Math.round(((this.total - this.n) * 1000) / sampleRate),
        },
        [samples.buffer],
      );
    }
    this.n = 0;
    this.quiet = 0;
  }
  process(inputs) {
    const audio = inputs[0][0];
    if (!audio) return true;
    this.buf.set(audio, this.n);
    this.n += audio.length;
    this.total += audio.length;
    this.quiet = audio.some((x) => Math.abs(x) > 0.009)
      ? 0
      : this.quiet + audio.length;
    if (
      this.n >= sampleRate * 14 ||
      (this.n > sampleRate * 5 && this.quiet > sampleRate * 0.42)
    )
      this.flush();
    return true;
  }
}
registerProcessor("lecture-recorder", LectureRecorder);
