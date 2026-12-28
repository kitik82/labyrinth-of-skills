/**
 * Procedural WebAudio synthesizer with stone dungeon impulse-response reverb.
 * Zero external audio files needed.
 */
class SoundEngine {
  private ctx: AudioContext | null = null;
  private reverb: ConvolverNode | null = null;
  private masterGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private ambientStarted = false;
  public muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.55;
      this.masterGain.connect(this.ctx.destination);

      // Procedural short stone impulse response
      const rate = this.ctx.sampleRate;
      const len = Math.floor(rate * 0.65);
      const ir = this.ctx.createBuffer(2, len, rate);
      for (let c = 0; c < 2; c++) {
        const ch = ir.getChannelData(c);
        for (let i = 0; i < len; i++) {
          ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2) * 0.45;
        }
      }
      this.reverb = this.ctx.createConvolver();
      this.reverb.buffer = ir;
      const revGain = this.ctx.createGain();
      revGain.gain.value = 0.28;
      this.reverb.connect(revGain);
      revGain.connect(this.masterGain);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public setMuted(m: boolean) {
    this.muted = m;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(m ? 0 : 0.55, this.ctx.currentTime, 0.05);
    }
  }

  public startAmbient() {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.ambientStarted) return;
    this.ambientStarted = true;

    // Low dungeon wind drone (filtered brown-ish noise)
    const bufSize = ctx.sampleRate * 4;
    const noise = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data = noise.getChannelData(0);
    let last = 0;
    for (let i = 0; i < bufSize; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.0;
    }
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 145;

    this.ambientGain = ctx.createGain();
    this.ambientGain.gain.value = 0.16;

    src.connect(filter);
    filter.connect(this.ambientGain);
    this.ambientGain.connect(this.masterGain);
    src.start();
  }

  private noiseBurst(dur: number, freq: number, q: number, gainPeak: number, type: BiquadFilterType = 'bandpass', freqEnd?: number) {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, now);
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, now + dur);
    f.Q.value = q;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(gainPeak, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0008, now + dur);

    src.connect(f);
    f.connect(g);
    g.connect(this.masterGain);
    if (this.reverb) g.connect(this.reverb);
    src.start(now);
    src.stop(now + dur + 0.02);
  }

  private tone(freqStart: number, freqEnd: number, dur: number, type: OscillatorType, gainPeak: number, delay = 0) {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + dur);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(gainPeak, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0008, now + dur);

    osc.connect(g);
    g.connect(this.masterGain);
    if (this.reverb) g.connect(this.reverb);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  public play(sfx: string) {
    if (this.muted) return;
    this.startAmbient();
    const jitter = 0.9 + Math.random() * 0.2;

    switch (sfx) {
      case 'step_stone':
        this.noiseBurst(0.045, 950 * jitter, 2.5, 0.09);
        this.tone(110 * jitter, 52, 0.04, 'sine', 0.08);
        break;
      case 'step_sand':
        this.noiseBurst(0.1, 2900 * jitter, 1.4, 0.06, 'highpass');
        break;
      case 'hit_enemy':
        this.noiseBurst(0.08, 600 * jitter, 1.2, 0.22);
        this.tone(160 * jitter, 58, 0.09, 'sawtooth', 0.14);
        break;
      case 'hit_player':
        this.noiseBurst(0.11, 380, 1.0, 0.25);
        this.tone(120, 42, 0.14, 'triangle', 0.2);
        break;
      case 'shield_clang':
        // Modal metallic ring
        [420, 675, 1180, 1890].forEach((f, idx) => {
          this.tone(f * jitter, f * jitter * 0.96, 0.18 + idx * 0.05, 'sine', 0.08 / (idx + 1));
        });
        this.noiseBurst(0.025, 3200, 3, 0.16, 'highpass');
        break;
      case 'rat_squeak':
        this.tone(2600 * jitter, 4200 * jitter, 0.06, 'triangle', 0.06);
        this.tone(4100 * jitter, 2100 * jitter, 0.07, 'triangle', 0.05, 0.05);
        break;
      case 'rat_death':
        this.tone(2200, 650, 0.22, 'sawtooth', 0.06);
        break;
      case 'whoosh':
      case 'bow_twang':
        this.noiseBurst(0.12, 2400 * jitter, 6, 0.14, 'bandpass', 780);
        if (sfx === 'bow_twang') this.tone(190, 90, 0.12, 'triangle', 0.11);
        break;
      case 'arrow_hit':
        this.noiseBurst(0.06, 1500, 2.2, 0.18);
        this.tone(220, 80, 0.07, 'square', 0.08);
        break;
      case 'fire':
        this.noiseBurst(0.32, 420, 0.9, 0.22, 'lowpass', 1400);
        this.tone(140, 60, 0.25, 'sawtooth', 0.07);
        break;
      case 'splash':
        this.noiseBurst(0.24, 900, 1.1, 0.14, 'bandpass', 420);
        this.tone(520, 1300, 0.06, 'sine', 0.05, 0.06);
        break;
      case 'trap_click':
        this.tone(900, 220, 0.04, 'square', 0.14);
        this.noiseBurst(0.04, 2800, 4, 0.12);
        break;
      case 'secret_open':
        this.noiseBurst(0.6, 180, 0.8, 0.25, 'lowpass', 90);
        this.tone(180, 110, 0.55, 'triangle', 0.12);
        break;
      case 'spring_chime':
      case 'heal':
        this.tone(523.25, 523.25, 0.35, 'sine', 0.1);
        this.tone(659.25, 659.25, 0.4, 'sine', 0.09, 0.08);
        this.tone(783.99, 783.99, 0.5, 'sine', 0.08, 0.16);
        break;
      case 'skill':
      case 'levelup':
      case 'system':
        this.tone(587.33, 587.33, 0.28, 'sine', 0.09);
        this.tone(880, 880, 0.42, 'sine', 0.1, 0.07);
        break;
      case 'gold':
        this.tone(1480, 1520, 0.12, 'sine', 0.09);
        this.tone(2093, 2110, 0.18, 'sine', 0.08, 0.06);
        break;
      case 'equip':
      case 'door':
        this.noiseBurst(0.09, 700, 1.5, 0.14);
        this.tone(150, 95, 0.09, 'triangle', 0.11);
        break;
      case 'boss_roar':
        this.noiseBurst(0.55, 220, 1.1, 0.3, 'lowpass', 95);
        this.tone(110, 42, 0.6, 'sawtooth', 0.18);
        break;
      case 'danger':
        this.tone(220, 165, 0.3, 'sawtooth', 0.1);
        break;
      case 'death':
        this.tone(220, 55, 0.9, 'sawtooth', 0.18);
        this.noiseBurst(0.6, 300, 0.7, 0.18, 'lowpass', 80);
        break;
    }
  }
}

export const soundEngine = new SoundEngine();
