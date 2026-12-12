// Захват микрофона: приводим звук браузера к 16 кГц 16 бит моно — формат для Vosk.
class Pcm16k extends AudioWorkletProcessor {
  constructor() {
    super();
    this.pending = new Float32Array(0);
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    let src;
    if (this.pending.length) {
      src = new Float32Array(this.pending.length + ch.length);
      src.set(this.pending, 0);
      src.set(ch, this.pending.length);
    } else src = ch;

    const step = sampleRate / 16000;
    const n = Math.floor((src.length - 1) / step);
    if (n > 0) {
      const out = new Int16Array(n);
      for (let i = 0; i < n; i++) {
        const idx = i * step;
        const i0 = Math.floor(idx);
        const f = idx - i0;
        let s = src[i0] + (src[i0 + 1] - src[i0]) * f;
        s = s < -1 ? -1 : (s > 1 ? 1 : s);
        out[i] = (s * 32767) | 0;
      }
      this.port.postMessage(out.buffer, [out.buffer]);
      this.pending = src.slice(Math.floor(n * step));
    } else {
      this.pending = src;
    }
    return true;
  }
}
registerProcessor('pcm16k', Pcm16k);
