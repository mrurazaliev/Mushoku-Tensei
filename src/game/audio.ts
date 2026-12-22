/** Tiny procedural sound bank: filtered noise + swept oscillators, no assets. */
export class Sfx {
  private ctx?: AudioContext; private out?: GainNode; private noise?: AudioBuffer;
  muted = false;
  private last: Record<string, number> = {};
  unlock() {
    if (this.ctx) { void this.ctx.resume(); return; }
    try {
      const c = (this.ctx = new AudioContext());
      const comp = c.createDynamicsCompressor();
      this.out = c.createGain(); this.out.gain.value = this.muted ? 0 : 0.5;
      this.out.connect(comp).connect(c.destination);
      this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    } catch { /* silent play is fine */ }
  }
  setMuted(m: boolean) { this.muted = m; if (this.out) this.out.gain.value = m ? 0 : 0.5; }
  private n(dur: number, f0: number, f1: number, vol: number, type: BiquadFilterType = 'lowpass', delay = 0, attack = 0.005) {
    const c = this.ctx; if (!c || this.muted) return;
    const t = c.currentTime + delay, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise!; s.loop = true; f.type = type; f.Q.value = type === 'bandpass' ? 1.4 : 0.5;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.out!); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  private o(dur: number, f0: number, f1: number, vol: number, type: OscillatorType = 'sine', delay = 0, attack = 0.005) {
    const c = this.ctx; if (!c || this.muted) return;
    const t = c.currentTime + delay, s = c.createOscillator(), g = c.createGain();
    s.type = type; s.frequency.setValueAtTime(f0, t); s.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(g).connect(this.out!); s.start(t); s.stop(t + dur + 0.05);
  }
  play(k: string, v = 1) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - (this.last[k] ?? -1) < 0.045) return;
    this.last[k] = now;
    switch (k) {
      case 'fire': this.n(0.4, 900, 3200, 0.35, 'bandpass'); this.o(0.25, 320, 120, 0.25, 'triangle'); break;
      case 'boom': this.n(0.9 + v * 0.7, 1800, 60, 0.75 * Math.min(1.3, v), 'lowpass'); this.o(0.7 + v * 0.4, 110, 28, 0.9 * Math.min(1.2, v)); break;
      case 'thunder': this.n(0.14, 7000, 2500, 0.55, 'highpass'); this.n(1.3, 1100, 50, 0.7); this.o(0.5, 90, 30, 0.6); break;
      case 'charge': this.o(0.95, 70, 620, 0.22, 'sawtooth', 0, 0.7); this.o(0.95, 74, 930, 0.16, 'sine', 0, 0.7); this.n(0.95, 200, 4000, 0.2, 'bandpass', 0, 0.8); break;
      case 'void': this.o(1.6, 240, 32, 0.8, 'sine'); this.n(1.8, 3500, 90, 0.45, 'bandpass'); this.o(1.2, 57, 40, 0.5, 'sawtooth'); break;
      case 'ray': this.o(1.5, 720, 640, 0.13, 'sawtooth', 0, 0.05); this.o(1.5, 1440, 1210, 0.09, 'square', 0, 0.05); this.n(1.5, 5200, 3000, 0.16, 'bandpass', 0, 0.05); break;
      case 'slash': this.n(0.2, 1800, 8500, 0.5, 'bandpass'); this.o(0.3, 2600, 1500, 0.07, 'triangle', 0.02); break;
      case 'meteor': this.n(1.7, 300, 1600, 0.5, 'bandpass', 0, 1.4); this.o(1.7, 900, 90, 0.2, 'sine', 0, 1.2); break;
      case 'thud': this.n(0.16 + v * 0.2, 500 + v * 300, 70, 0.32 * v); break;
      case 'mend': [523, 659, 784, 1047, 1319].forEach((f, i) => this.o(1.1, f, f, 0.12, 'sine', i * 0.11, 0.03)); this.n(1.6, 900, 5000, 0.08, 'bandpass', 0, 0.9); break;
      case 'dash': this.n(0.26, 700, 3800, 0.24, 'bandpass'); break;
      case 'pick': this.o(0.12, 880, 1180, 0.09, 'triangle'); break;
      case 'growl': this.o(0.7, 95, 52, 0.4, 'sawtooth', 0, 0.12); this.n(0.7, 420, 160, 0.28, 'bandpass', 0, 0.1); break;
      case 'snarl': this.o(0.32, 210, 120, 0.2, 'sawtooth', 0, 0.04); this.n(0.34, 1300, 500, 0.24, 'bandpass', 0, 0.03); break;
      case 'grind': this.n(0.9, 260, 90, 0.5, 'lowpass', 0, 0.2); this.o(0.8, 62, 40, 0.35, 'square', 0, 0.2); break;
      case 'hex': this.o(0.8, 180, 760, 0.12, 'sawtooth', 0, 0.5); this.o(0.8, 186, 790, 0.1, 'triangle', 0, 0.5); break;
      case 'smash': this.n(0.45, 900, 60, 0.6 * v); this.o(0.4, 90, 30, 0.7 * v); break;
      case 'hurt': this.n(0.18, 1500, 200, 0.4, 'bandpass'); this.o(0.22, 260, 90, 0.3, 'triangle'); break;
      case 'slay': this.n(0.5, 5200, 500, 0.3, 'bandpass'); this.o(0.6, 700, 70, 0.3, 'triangle'); this.o(0.9, 1320, 1318, 0.07, 'sine', 0.05); break;
      case 'deny': this.o(0.16, 210, 150, 0.12, 'triangle'); break;
    }
  }
}
