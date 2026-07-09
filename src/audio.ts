// Audio — synthesized with Web Audio API; no audio files.
// Sound is optional; the game runs without it.

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private muted = false;
  private unlocked = false;

  init() {
    if (this.ctx) return;
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.4;
    this.master.connect(this.ctx.destination);
  }

  unlock() {
    if (!this.ctx) this.init();
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    this.unlocked = true;
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.4;
  }

  isMuted(): boolean { return this.muted; }

  private blip(freq: number, dur: number, type: OscillatorType = 'sine', vol = 0.3) {
    if (!this.ctx || !this.master || this.muted) return;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, this.ctx.currentTime);
    g.gain.linearRampToValueAtTime(vol, this.ctx.currentTime + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + dur);
    o.connect(g);
    g.connect(this.master);
    o.start();
    o.stop(this.ctx.currentTime + dur);
  }

  private sweep(f0: number, f1: number, dur: number, vol = 0.2) {
    if (!this.ctx || !this.master || this.muted) return;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(f0, this.ctx.currentTime);
    o.frequency.exponentialRampToValueAtTime(f1, this.ctx.currentTime + dur);
    g.gain.setValueAtTime(0, this.ctx.currentTime);
    g.gain.linearRampToValueAtTime(vol, this.ctx.currentTime + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + dur);
    o.connect(g);
    g.connect(this.master);
    o.start();
    o.stop(this.ctx.currentTime + dur);
  }

  eat() { this.blip(620, 0.08, 'square', 0.18); }
  sonar() { this.sweep(880, 220, 0.5, 0.18); }
  ink() { this.sweep(180, 90, 0.4, 0.22); }
  caught() {
    this.sweep(440, 60, 0.6, 0.3);
    setTimeout(() => this.sweep(220, 40, 0.7, 0.25), 200);
  }
  descend() {
    if (!this.ctx || !this.master || this.muted) return;
    [330, 440, 550].forEach((f, i) => {
      setTimeout(() => this.blip(f, 0.18, 'triangle', 0.22), i * 120);
    });
  }
  flare() { this.sweep(120, 720, 0.5, 0.18); }
}
