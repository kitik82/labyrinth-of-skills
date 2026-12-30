/**
 * Procedural WebAudio synthesizer for dark-medieval music, sector ambience, and SFX.
 * Uses dual stone/cavern impulse-response convolution reverbs and zero external audio files.
 */

interface ActiveLayer {
  sector: string;
  gain: GainNode;
  wetGain: GainNode;
  sources: AudioScheduledSourceNode[];
  nodes: AudioNode[];
  intervals: number[];
  timeouts: number[];
  disposed: boolean;
}

interface SectorProfile {
  kind: 'village' | 'dungeon' | 'shop' | 'life_spring' | 'boss' | 'stairs';
  wetRatio: number;
  // Dungeon subtle color variations
  droneCutoff?: number;
  droneLevel?: number;
  windCutoff?: number;
  windLevel?: number;
  dripMinMs?: number;
  dripMaxMs?: number;
  chimeChance?: number;
  subWeight?: number;
  // Boss variations
  arena?: boolean;
}

const VILLAGE_SCALE = [146.83, 174.61, 196.0, 220.0, 261.63, 293.66, 329.63, 349.23]; // D3, F3, G3, A3, C4, D4, E4, F4
const LYDIAN_CHIMES = [349.23, 392.0, 440.0, 493.88, 523.25, 659.25]; // F4, G4, A4, B4, C5, E5
const DUNGEON_CHIMES = [220.0, 261.63, 293.66, 311.13, 329.63, 349.23, 440.0]; // A3, C4, D4, Eb4, E4, F4, A4
const STAIRS_CHIMES = [261.63, 293.66, 311.13, 329.63, 392.0, 440.0];

// Village lute/harp arpeggio phrases (indices into VILLAGE_SCALE)
const VILLAGE_PHRASES: number[][] = [
  [0, 3, 5, 7, 6, 5, 4, 3],
  [1, 4, 6, 7, 5, 4, 3, 1],
  [0, 1, 3, 4, 5, 6, 7, 6],
  [2, 3, 4, 5, 3, 2, 1, 0],
];

// Shop cozy slower motif (indices into VILLAGE_SCALE)
const SHOP_PHRASES: number[][] = [
  [0, 3, 4, 3, 5, 4, 3, 1],
  [1, 3, 5, 4, 2, 3, 1, 0],
  [0, 2, 3, 5, 7, 5, 3, 4],
];

function getSectorProfile(sector: string): SectorProfile {
  switch (sector) {
    case 'village':
      return { kind: 'village', wetRatio: 0.44 };
    case 'shop':
      return { kind: 'shop', wetRatio: 0.34 };
    case 'life_spring':
      return { kind: 'life_spring', wetRatio: 0.68 };
    case 'boss_antechamber':
      return { kind: 'boss', wetRatio: 0.5, arena: false };
    case 'boss_arena':
      return { kind: 'boss', wetRatio: 0.42, arena: true };
    case 'floor2_stairs':
      return { kind: 'stairs', wetRatio: 0.66 };
    case 'f2_entry_camp':
      return { kind: 'shop', wetRatio: 0.48 };
    case 'goblin_mines':
      return {
        kind: 'dungeon',
        wetRatio: 0.62,
        droneCutoff: 145,
        droneLevel: 0.17,
        windCutoff: 160,
        windLevel: 0.14,
        dripMinMs: 2100,
        dripMaxMs: 4900,
        chimeChance: 0.3,
        subWeight: 0.15,
      };
    case 'goblin_warrens':
      return {
        kind: 'dungeon',
        wetRatio: 0.56,
        droneCutoff: 150,
        droneLevel: 0.18,
        windCutoff: 190,
        windLevel: 0.15,
        dripMinMs: 2500,
        dripMaxMs: 5600,
        chimeChance: 0.35,
        subWeight: 0.16,
      };
    case 'miasma_drift':
      return {
        kind: 'dungeon',
        wetRatio: 0.68,
        droneCutoff: 125,
        droneLevel: 0.16,
        windCutoff: 230,
        windLevel: 0.17,
        dripMinMs: 3200,
        dripMaxMs: 7000,
        chimeChance: 0.25,
        subWeight: 0.18,
      };
    case 'lakiratas_altar':
      return { kind: 'boss', wetRatio: 0.62, arena: false };
    case 'buried_crypt':
      return {
        kind: 'dungeon',
        wetRatio: 0.72,
        droneCutoff: 130,
        droneLevel: 0.15,
        windCutoff: 175,
        windLevel: 0.12,
        dripMinMs: 3800,
        dripMaxMs: 8200,
        chimeChance: 0.62,
        subWeight: 0.14,
      };
    case 'f2_secret_vault':
      return {
        kind: 'dungeon',
        wetRatio: 0.7,
        droneCutoff: 140,
        droneLevel: 0.13,
        windCutoff: 210,
        windLevel: 0.11,
        dripMinMs: 3600,
        dripMaxMs: 7800,
        chimeChance: 0.68,
        subWeight: 0.1,
      };
    case 'f2_boss_sanctum':
      return { kind: 'boss', wetRatio: 0.54, arena: true };
    case 'floor3_stairs':
    case 'floor4_stairs':
      return { kind: 'stairs', wetRatio: 0.72 };
    case 'f3_entry_camp':
    case 'f3_mid_camp':
      return { kind: 'shop', wetRatio: 0.46 };
    case 'f3_barbican':
    case 'f3_barracks':
      return {
        kind: 'dungeon',
        wetRatio: 0.58,
        droneCutoff: 142,
        droneLevel: 0.19,
        windCutoff: 185,
        windLevel: 0.14,
        dripMinMs: 2600,
        dripMaxMs: 6000,
        chimeChance: 0.28,
        subWeight: 0.2,
      };
    case 'f3_trap_gauntlet':
      return {
        kind: 'dungeon',
        wetRatio: 0.64,
        droneCutoff: 130,
        droneLevel: 0.17,
        windCutoff: 240,
        windLevel: 0.16,
        dripMinMs: 3000,
        dripMaxMs: 6800,
        chimeChance: 0.2,
        subWeight: 0.22,
      };
    case 'f3_slag_forge':
      return {
        kind: 'dungeon',
        wetRatio: 0.52,
        droneCutoff: 175,
        droneLevel: 0.21,
        windCutoff: 260,
        windLevel: 0.18,
        dripMinMs: 4200,
        dripMaxMs: 9000,
        chimeChance: 0.15,
        subWeight: 0.24,
      };
    case 'f3_secret_armory':
      return {
        kind: 'dungeon',
        wetRatio: 0.7,
        droneCutoff: 145,
        droneLevel: 0.14,
        windCutoff: 195,
        windLevel: 0.11,
        dripMinMs: 3800,
        dripMaxMs: 8200,
        chimeChance: 0.58,
        subWeight: 0.1,
      };
    case 'f3_throne_hall':
      return { kind: 'boss', wetRatio: 0.58, arena: true };
    case 'storerooms':
      return {
        kind: 'dungeon',
        wetRatio: 0.46,
        droneCutoff: 195,
        droneLevel: 0.14,
        windCutoff: 185,
        windLevel: 0.1,
        dripMinMs: 4200,
        dripMaxMs: 8500,
        chimeChance: 0.35,
        subWeight: 0.05,
      };
    case 'secret_corridor':
      return {
        kind: 'dungeon',
        wetRatio: 0.64,
        droneCutoff: 170,
        droneLevel: 0.13,
        windCutoff: 240,
        windLevel: 0.12,
        dripMinMs: 3600,
        dripMaxMs: 7400,
        chimeChance: 0.55,
        subWeight: 0.06,
      };
    case 'long_corridor':
      return {
        kind: 'dungeon',
        wetRatio: 0.6,
        droneCutoff: 185,
        droneLevel: 0.15,
        windCutoff: 290,
        windLevel: 0.16,
        dripMinMs: 2800,
        dripMaxMs: 6200,
        chimeChance: 0.45,
        subWeight: 0.07,
      };
    case 'deep_warrens':
      return {
        kind: 'dungeon',
        wetRatio: 0.58,
        droneCutoff: 155,
        droneLevel: 0.18,
        windCutoff: 165,
        windLevel: 0.13,
        dripMinMs: 2300,
        dripMaxMs: 5400,
        chimeChance: 0.5,
        subWeight: 0.14,
      };
    case 'f4_entry_camp':
    case 'f4_mid_camp':
      return {
        kind: 'dungeon',
        wetRatio: 0.42,
        droneCutoff: 170,
        droneLevel: 0.14,
        windCutoff: 230,
        windLevel: 0.15,
        dripMinMs: 5200,
        dripMaxMs: 9200,
        chimeChance: 0.25,
        subWeight: 0.08,
      };
    case 'f4_ash_gallery':
    case 'f4_guard_hall':
    case 'f4_warlord_gate':
    case 'f4_secret_sanctum':
      return {
        kind: 'dungeon',
        wetRatio: 0.54,
        droneCutoff: 145,
        droneLevel: 0.19,
        windCutoff: 260,
        windLevel: 0.18,
        dripMinMs: 4200,
        dripMaxMs: 8000,
        chimeChance: 0.35,
        subWeight: 0.15,
      };
    case 'f4_ember_hearth':
    case 'f4_boss_arena':
      return {
        kind: 'dungeon',
        wetRatio: 0.5,
        droneCutoff: 132,
        droneLevel: 0.21,
        windCutoff: 310,
        windLevel: 0.2,
        dripMinMs: 3600,
        dripMaxMs: 6800,
        chimeChance: 0.3,
        subWeight: 0.18,
      };
    case 'f4_balthazar_arena':
      return {
        kind: 'dungeon',
        wetRatio: 0.62,
        droneCutoff: 165,
        droneLevel: 0.18,
        windCutoff: 220,
        windLevel: 0.12,
        dripMinMs: 4800,
        dripMaxMs: 8600,
        chimeChance: 0.65,
        subWeight: 0.14,
      };
    case 'floor5_stairs':
      return {
        kind: 'dungeon',
        wetRatio: 0.58,
        droneCutoff: 180,
        droneLevel: 0.15,
        windCutoff: 210,
        windLevel: 0.11,
        dripMinMs: 4500,
        dripMaxMs: 8200,
        chimeChance: 0.5,
        subWeight: 0.08,
      };
    case 'f5_entry_camp':
    case 'f5_mid_camp':
      return {
        kind: 'dungeon',
        wetRatio: 0.44,
        droneCutoff: 168,
        droneLevel: 0.14,
        windCutoff: 240,
        windLevel: 0.15,
        dripMinMs: 4800,
        dripMaxMs: 8600,
        chimeChance: 0.25,
        subWeight: 0.09,
      };
    case 'f5_outer_palisade':
    case 'f5_drum_courtyard':
    case 'f5_war_bastion':
      return {
        kind: 'dungeon',
        wetRatio: 0.52,
        droneCutoff: 138,
        droneLevel: 0.2,
        windCutoff: 270,
        windLevel: 0.19,
        dripMinMs: 3600,
        dripMaxMs: 7000,
        chimeChance: 0.3,
        subWeight: 0.18,
      };
    case 'f5_blood_sanctum':
    case 'f5_plateau_gate':
    case 'f5_blood_plateau':
      return {
        kind: 'dungeon',
        wetRatio: 0.58,
        droneCutoff: 122,
        droneLevel: 0.22,
        windCutoff: 290,
        windLevel: 0.18,
        dripMinMs: 3200,
        dripMaxMs: 6200,
        chimeChance: 0.45,
        subWeight: 0.22,
      };
    case 'f5_secret_chapel':
      return {
        kind: 'dungeon',
        wetRatio: 0.68,
        droneCutoff: 162,
        droneLevel: 0.17,
        windCutoff: 195,
        windLevel: 0.1,
        dripMinMs: 5000,
        dripMaxMs: 9000,
        chimeChance: 0.72,
        subWeight: 0.13,
      };
    case 'floor6_stairs':
      return {
        kind: 'dungeon',
        wetRatio: 0.6,
        droneCutoff: 182,
        droneLevel: 0.14,
        windCutoff: 205,
        windLevel: 0.1,
        dripMinMs: 4600,
        dripMaxMs: 8400,
        chimeChance: 0.55,
        subWeight: 0.08,
      };
    case 'outer_corridors':
    default:
      return {
        kind: 'dungeon',
        wetRatio: 0.56,
        droneCutoff: 185,
        droneLevel: 0.15,
        windCutoff: 210,
        windLevel: 0.12,
        dripMinMs: 2600,
        dripMaxMs: 6000,
        chimeChance: 0.45,
        subWeight: 0.08,
      };
  }
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private sfxReverb: ConvolverNode | null = null;
  private sfxReverbSend: GainNode | null = null;
  private cavernReverb: ConvolverNode | null = null;
  private cavernReverbSend: GainNode | null = null;

  private whiteNoiseBuf: AudioBuffer | null = null;
  private pinkNoiseBuf: AudioBuffer | null = null;
  private brownNoiseBuf: AudioBuffer | null = null;

  private currentSector: string | null = null;
  private musicDesired = false;
  private activeLayer: ActiveLayer | null = null;
  private pendingDisposals = new Set<number>();
  private heartbeatInterval: number | null = null;
  private heartbeatActive = false;

  public muted = false;

  private readonly MASTER_LEVEL = 0.6;
  private readonly MUSIC_LEVEL = 0.42;
  private readonly SFX_LEVEL = 0.74;

  private createImpulseResponse(ctx: AudioContext, duration: number, decay: number, earlyMs: number[], damp: number): AudioBuffer {
    const rate = ctx.sampleRate;
    const len = Math.max(1, Math.floor(rate * duration));
    const ir = ctx.createBuffer(2, len, rate);

    for (let c = 0; c < 2; c++) {
      const ch = ir.getChannelData(c);
      // Discrete early stone reflections
      earlyMs.forEach((ms, idx) => {
        const offset = Math.floor((ms + (c === 1 ? 3.5 : 0)) * 0.001 * rate);
        if (offset < len) {
          ch[offset] = (ch[offset] ?? 0) + (idx % 2 === 0 ? 1 : -1) * (0.42 / (idx * 0.55 + 1));
        }
      });
      // Lowpass-damped diffuse tail for realistic stone absorption
      let prev = 0;
      for (let i = 0; i < len; i++) {
        const env = Math.pow(1 - i / len, decay);
        const white = Math.random() * 2 - 1;
        prev = prev * damp + white * (1 - damp);
        ch[i] = (ch[i] ?? 0) + prev * env * 0.48;
      }
    }
    return ir;
  }

  private createNoiseBuffers(ctx: AudioContext) {
    const rate = ctx.sampleRate;

    // White noise (2.5s)
    const wLen = Math.floor(rate * 2.5);
    const wBuf = ctx.createBuffer(1, wLen, rate);
    const wd = wBuf.getChannelData(0);
    for (let i = 0; i < wLen; i++) wd[i] = Math.random() * 2 - 1;
    this.whiteNoiseBuf = wBuf;

    // Pink noise (3.0s, Paul Kellet approximation)
    const pLen = Math.floor(rate * 3.0);
    const pBuf = ctx.createBuffer(1, pLen, rate);
    const pd = pBuf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < pLen; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      pd[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.14;
      b6 = white * 0.115926;
    }
    this.pinkNoiseBuf = pBuf;

    // Brown noise (4.0s, leaky integrator)
    const brLen = Math.floor(rate * 4.0);
    const brBuf = ctx.createBuffer(1, brLen, rate);
    const brd = brBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < brLen; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.022 * white) / 1.022;
      brd[i] = Math.max(-1, Math.min(1, last * 3.1));
    }
    this.brownNoiseBuf = brBuf;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const win = window as unknown as {
        AudioContext?: typeof AudioContext;
        webkitAudioContext?: typeof AudioContext;
      };
      const AC = win.AudioContext || win.webkitAudioContext;
      if (!AC) return null;

      try {
        this.ctx = new AC();
      } catch {
        return null;
      }

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -10;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 4;
      this.compressor.attack.value = 0.008;
      this.compressor.release.value = 0.18;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.MASTER_LEVEL;

      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      // Separate SFX and Music buses
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.SFX_LEVEL;
      this.sfxGain.connect(this.compressor);

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.MUSIC_LEVEL;
      this.musicGain.connect(this.compressor);

      // Short crisp stone chamber reverb for SFX
      this.sfxReverb = this.ctx.createConvolver();
      this.sfxReverb.buffer = this.createImpulseResponse(this.ctx, 1.05, 2.9, [11, 19, 27, 39, 54], 0.45);
      this.sfxReverbSend = this.ctx.createGain();
      this.sfxReverbSend.gain.value = 0.3;
      this.sfxReverbSend.connect(this.sfxReverb);
      this.sfxReverb.connect(this.compressor);

      // Deep cavernous hall reverb for music & echoing sounds (water drips, chat_send, death bell)
      this.cavernReverb = this.ctx.createConvolver();
      this.cavernReverb.buffer = this.createImpulseResponse(this.ctx, 2.35, 2.4, [23, 41, 67, 94, 131], 0.62);
      this.cavernReverbSend = this.ctx.createGain();
      this.cavernReverbSend.gain.value = 0.44;
      this.cavernReverbSend.connect(this.cavernReverb);
      this.cavernReverb.connect(this.compressor);

      this.createNoiseBuffers(this.ctx);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public setMuted(m: boolean) {
    this.muted = m;
    if (m) this.clearHeartbeatTimer();
    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(m ? 0 : this.MASTER_LEVEL, now, 0.035);
    }
    if (!m && typeof window !== 'undefined') {
      const ctx = this.ensureContext();
      if (ctx && this.musicDesired && this.currentSector && !this.activeLayer) {
        this.spawnSectorLayer(this.currentSector);
      }
      if (ctx && this.heartbeatActive) this.setDangerHeartbeat(true);
    }
  }

  public startAmbient() {
    this.musicDesired = true;
    const sector = this.currentSector ?? 'outer_corridors';
    this.currentSector = sector;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (!this.activeLayer) {
      this.spawnSectorLayer(sector);
    }
  }

  public setSector(sector: string) {
    const normalized = sector || 'outer_corridors';
    // Safe no-op if already playing the exact same sector
    if (this.musicDesired && this.currentSector === normalized && this.activeLayer && !this.activeLayer.disposed) {
      return;
    }

    this.currentSector = normalized;
    this.musicDesired = true;

    const ctx = this.ensureContext();
    if (!ctx) return;

    const oldLayer = this.activeLayer;
    this.activeLayer = null;
    if (oldLayer) {
      this.fadeOutLayer(oldLayer, 1.35);
    }
    this.spawnSectorLayer(normalized);
  }

  public stopMusic() {
    this.musicDesired = false;
    this.currentSector = null;
    this.setDangerHeartbeat(false);
    const oldLayer = this.activeLayer;
    this.activeLayer = null;
    if (oldLayer) {
      this.fadeOutLayer(oldLayer, 0.85);
    }
  }

  private clearHeartbeatTimer() {
    if (this.heartbeatInterval !== null && typeof window !== 'undefined') {
      window.clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
  }

  public setDangerHeartbeat(active: boolean) {
    this.heartbeatActive = active;
    if (!active || this.muted || typeof window === 'undefined') {
      this.clearHeartbeatTimer();
      return;
    }
    if (this.heartbeatInterval !== null) return;
    const thump = () => {
      const ctx = this.ensureContext();
      if (!ctx || !this.sfxGain) return;
      // Subtle low double-thump (lub-dub)
      this.tone(58, 34, 0.14, 'sine', 0.14, 0, 0.012, 'none');
      this.tone(52, 30, 0.18, 'sine', 0.1, 0.22, 0.014, 'none');
    };
    thump();
    this.heartbeatInterval = window.setInterval(thump, 1150);
  }

  private clearLayerTimers(layer: ActiveLayer) {
    if (typeof window === 'undefined') return;
    for (const id of layer.intervals) window.clearInterval(id);
    for (const id of layer.timeouts) window.clearTimeout(id);
    layer.intervals.length = 0;
    layer.timeouts.length = 0;
  }

  private scheduleLayerTimeout(layer: ActiveLayer, fn: () => void, ms: number) {
    if (typeof window === 'undefined' || layer.disposed) return;
    const id = window.setTimeout(() => {
      const idx = layer.timeouts.indexOf(id);
      if (idx !== -1) layer.timeouts.splice(idx, 1);
      if (!layer.disposed) fn();
    }, ms);
    layer.timeouts.push(id);
  }

  private scheduleLayerInterval(layer: ActiveLayer, fn: () => void, ms: number) {
    if (typeof window === 'undefined' || layer.disposed) return;
    const id = window.setInterval(() => {
      if (!layer.disposed) fn();
    }, ms);
    layer.intervals.push(id);
  }

  private fadeOutLayer(layer: ActiveLayer, fadeSec: number) {
    if (layer.disposed) return;
    layer.disposed = true;
    this.clearLayerTimers(layer);

    const ctx = this.ctx;
    if (ctx) {
      const now = ctx.currentTime;
      try {
        layer.gain.gain.cancelScheduledValues(now);
        const current = Math.max(0.0001, layer.gain.gain.value);
        layer.gain.gain.setValueAtTime(current, now);
        layer.gain.gain.exponentialRampToValueAtTime(0.0001, now + fadeSec);
      } catch {
        // Ignore if node already detached
      }
    }

    if (typeof window !== 'undefined') {
      const cleanupId = window.setTimeout(() => {
        this.pendingDisposals.delete(cleanupId);
        for (const src of layer.sources) {
          try {
            src.stop();
          } catch {
            // Already stopped
          }
          try {
            src.disconnect();
          } catch {
            // Already disconnected
          }
        }
        for (const node of layer.nodes) {
          try {
            node.disconnect();
          } catch {
            // Already disconnected
          }
        }
        try {
          layer.wetGain.disconnect();
          layer.gain.disconnect();
        } catch {
          // Already disconnected
        }
        layer.sources.length = 0;
        layer.nodes.length = 0;
      }, Math.ceil((fadeSec + 0.3) * 1000));
      this.pendingDisposals.add(cleanupId);
    }
  }

  private spawnSectorLayer(sector: string) {
    const ctx = this.ctx;
    if (!ctx || !this.musicGain || !this.cavernReverbSend) return;

    const profile = getSectorProfile(sector);
    const now = ctx.currentTime;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(1.0, now + 1.45);
    gain.connect(this.musicGain);

    const wetGain = ctx.createGain();
    wetGain.gain.value = profile.wetRatio;
    gain.connect(wetGain);
    wetGain.connect(this.cavernReverbSend);

    const layer: ActiveLayer = {
      sector,
      gain,
      wetGain,
      sources: [],
      nodes: [],
      intervals: [],
      timeouts: [],
      disposed: false,
    };
    this.activeLayer = layer;

    switch (profile.kind) {
      case 'village':
        this.buildVillageLayer(ctx, layer);
        break;
      case 'shop':
        this.buildShopLayer(ctx, layer);
        break;
      case 'life_spring':
        this.buildLifeSpringLayer(ctx, layer);
        break;
      case 'boss':
        this.buildBossLayer(ctx, layer, Boolean(profile.arena));
        break;
      case 'stairs':
        this.buildStairsLayer(ctx, layer);
        break;
      case 'dungeon':
      default:
        this.buildDungeonLayer(ctx, layer, profile);
        break;
    }
  }

  // ---- Shared Ambient / Musical Layer Builders ----

  private addNoiseBed(
    ctx: AudioContext,
    layer: ActiveLayer,
    buf: AudioBuffer | null,
    filterType: BiquadFilterType,
    baseFreq: number,
    lfoDepth: number,
    lfoRate: number,
    q: number,
    level: number,
  ) {
    if (!buf) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = baseFreq;
    filter.Q.value = q;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = lfoRate;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = lfoDepth;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);

    const g = ctx.createGain();
    g.gain.value = level;

    src.connect(filter);
    filter.connect(g);
    g.connect(layer.gain);

    src.start(ctx.currentTime, Math.random() * buf.duration);
    lfo.start();

    layer.sources.push(src, lfo);
    layer.nodes.push(filter, lfoGain, g);
  }

  private addDroneTone(
    ctx: AudioContext,
    layer: ActiveLayer,
    freqs: number[],
    wave: OscillatorType,
    detuneCents: number,
    cutoffBase: number,
    lfoDepth: number,
    lfoRate: number,
    level: number,
  ) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoffBase;
    filter.Q.value = 1.4;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = lfoRate;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = lfoDepth;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);

    const g = ctx.createGain();
    g.gain.value = level / Math.max(1, freqs.length);

    filter.connect(g);
    g.connect(layer.gain);
    lfo.start();

    layer.sources.push(lfo);
    layer.nodes.push(filter, lfoGain, g);

    for (const f of freqs) {
      for (const side of [-1, 1]) {
        const osc = ctx.createOscillator();
        osc.type = wave;
        osc.frequency.value = f;
        osc.detune.value = side * detuneCents;
        const og = ctx.createGain();
        og.gain.value = 0.5;
        osc.connect(og);
        og.connect(filter);
        osc.start();
        layer.sources.push(osc);
        layer.nodes.push(og);
      }
    }
  }

  private playLutePluck(
    ctx: AudioContext,
    dest: AudioNode,
    freq: number,
    duration: number,
    gainPeak: number,
    brightness = 4.2,
    warmth = false,
  ) {
    const now = ctx.currentTime;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(4800, freq * brightness), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(160, freq * (warmth ? 1.1 : 1.35)), now + Math.min(0.6, duration * 0.55));
    filter.Q.value = warmth ? 0.9 : 1.6;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gainPeak, now + (warmth ? 0.018 : 0.01));
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    const body = ctx.createOscillator();
    body.type = 'triangle';
    body.frequency.setValueAtTime(freq, now);

    const string = ctx.createOscillator();
    string.type = 'sawtooth';
    string.frequency.setValueAtTime(freq * 1.0018, now);
    const stringGain = ctx.createGain();
    stringGain.gain.value = warmth ? 0.16 : 0.28;

    // Subtle medieval harp harmonic sparkle
    const shimmer = ctx.createOscillator();
    shimmer.type = 'sine';
    shimmer.frequency.setValueAtTime(freq * 2, now);
    const shimmerGain = ctx.createGain();
    shimmerGain.gain.setValueAtTime(warmth ? 0.05 : 0.09, now);
    shimmerGain.gain.exponentialRampToValueAtTime(0.0001, now + duration * 0.45);

    body.connect(filter);
    string.connect(stringGain);
    stringGain.connect(filter);
    shimmer.connect(shimmerGain);
    shimmerGain.connect(filter);
    filter.connect(env);
    env.connect(dest);

    // Tiny finger pluck transient
    if (this.whiteNoiseBuf) {
      const n = ctx.createBufferSource();
      n.buffer = this.whiteNoiseBuf;
      const nf = ctx.createBiquadFilter();
      nf.type = 'bandpass';
      nf.frequency.value = Math.min(3500, freq * 3.1);
      nf.Q.value = 2.0;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(gainPeak * (warmth ? 0.12 : 0.2), now);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.022);
      n.connect(nf);
      nf.connect(ng);
      ng.connect(dest);
      n.start(now, Math.random() * 1.5, 0.03);
      n.onended = () => {
        n.disconnect();
        nf.disconnect();
        ng.disconnect();
      };
    }

    const stopAt = now + duration + 0.06;
    body.start(now);
    string.start(now);
    shimmer.start(now);
    body.stop(stopAt);
    string.stop(stopAt);
    shimmer.stop(stopAt);

    body.onended = () => {
      body.disconnect();
      string.disconnect();
      stringGain.disconnect();
      shimmer.disconnect();
      shimmerGain.disconnect();
      filter.disconnect();
      env.disconnect();
    };
  }

  private playChimeTone(
    ctx: AudioContext,
    dest: AudioNode,
    freq: number,
    duration: number,
    gainPeak: number,
    crystal = false,
    delay = 0,
  ) {
    const start = ctx.currentTime + delay;
    const ratios = crystal ? [1, 2.002, 3.0, 4.006] : [1, 2.0, 2.756, 4.07];
    const weights = crystal ? [0.55, 0.28, 0.12, 0.07] : [0.55, 0.24, 0.13, 0.06];

    const out = ctx.createGain();
    out.gain.value = 1;
    out.connect(dest);

    ratios.forEach((ratio, idx) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq * ratio, start);
      const decay = duration / (1 + idx * (crystal ? 0.38 : 0.6));
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(gainPeak * (weights[idx] ?? 0.25), start + (crystal ? 0.018 : 0.012));
      g.gain.exponentialRampToValueAtTime(0.0001, start + decay);
      osc.connect(g);
      g.connect(out);
      osc.start(start);
      osc.stop(start + decay + 0.06);
      osc.onended = () => {
        osc.disconnect();
        g.disconnect();
        if (idx === 0) out.disconnect();
      };
    });
  }

  private playWaterDrip(ctx: AudioContext, dest: AudioNode, gainPeak: number, delay = 0, baseFreq?: number) {
    const start = ctx.currentTime + delay;
    const f0 = baseFreq ?? 680 + Math.random() * 680;
    const f1 = f0 * (1.85 + Math.random() * 0.55);
    const dur = 0.055 + Math.random() * 0.03;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f0, start);
    osc.frequency.exponentialRampToValueAtTime(f1, start + dur);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(gainPeak, start + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur + 0.06);

    osc.connect(g);
    g.connect(dest);
    osc.start(start);
    osc.stop(start + dur + 0.08);
    osc.onended = () => {
      osc.disconnect();
      g.disconnect();
    };
  }

  private playWarDrum(ctx: AudioContext, dest: AudioNode, pitchStart: number, pitchEnd: number, dur: number, gainPeak: number, delay = 0) {
    const start = ctx.currentTime + delay;

    // Deep resonant membrane
    const body = ctx.createOscillator();
    body.type = 'sine';
    body.frequency.setValueAtTime(pitchStart, start);
    body.frequency.exponentialRampToValueAtTime(Math.max(24, pitchEnd), start + dur * 0.65);

    const bodyEnv = ctx.createGain();
    bodyEnv.gain.setValueAtTime(0.0001, start);
    bodyEnv.gain.linearRampToValueAtTime(gainPeak, start + 0.012);
    bodyEnv.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    // Subtle warm harmonic punch
    const sub = ctx.createOscillator();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(pitchStart * 0.85, start);
    sub.frequency.exponentialRampToValueAtTime(Math.max(22, pitchEnd * 0.9), start + dur * 0.45);
    const subFilter = ctx.createBiquadFilter();
    subFilter.type = 'lowpass';
    subFilter.frequency.value = 180;
    const subEnv = ctx.createGain();
    subEnv.gain.setValueAtTime(0.0001, start);
    subEnv.gain.linearRampToValueAtTime(gainPeak * 0.36, start + 0.01);
    subEnv.gain.exponentialRampToValueAtTime(0.0001, start + dur * 0.55);

    body.connect(bodyEnv);
    bodyEnv.connect(dest);
    sub.connect(subFilter);
    subFilter.connect(subEnv);
    subEnv.connect(dest);

    body.start(start);
    sub.start(start);
    body.stop(start + dur + 0.05);
    sub.stop(start + dur * 0.6 + 0.05);
    body.onended = () => {
      body.disconnect();
      bodyEnv.disconnect();
      sub.disconnect();
      subFilter.disconnect();
      subEnv.disconnect();
    };

    // Leather mallet skin hit
    if (this.brownNoiseBuf) {
      const n = ctx.createBufferSource();
      n.buffer = this.brownNoiseBuf;
      const nf = ctx.createBiquadFilter();
      nf.type = 'bandpass';
      nf.frequency.setValueAtTime(220, start);
      nf.Q.value = 1.4;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, start);
      ng.gain.linearRampToValueAtTime(gainPeak * 0.55, start + 0.008);
      ng.gain.exponentialRampToValueAtTime(0.0001, start + 0.14);
      n.connect(nf);
      nf.connect(ng);
      ng.connect(dest);
      n.start(start, Math.random() * 2.0, 0.16);
      n.onended = () => {
        n.disconnect();
        nf.disconnect();
        ng.disconnect();
      };
    }
  }

  private playDistantSwell(ctx: AudioContext, dest: AudioNode, gainPeak: number) {
    if (!this.pinkNoiseBuf) return;
    const now = ctx.currentTime;
    const dur = 4.5 + Math.random() * 3.0;

    const src = ctx.createBufferSource();
    src.buffer = this.pinkNoiseBuf;
    src.loop = true;

    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    const startFreq = 260 + Math.random() * 220;
    f.frequency.setValueAtTime(startFreq, now);
    f.frequency.exponentialRampToValueAtTime(startFreq * (1.8 + Math.random() * 0.6), now + dur * 0.45);
    f.frequency.exponentialRampToValueAtTime(startFreq * 0.85, now + dur);
    f.Q.value = 4.8;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gainPeak, now + dur * 0.4);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(f);
    f.connect(g);
    g.connect(dest);

    src.start(now, Math.random() * 2.0);
    src.stop(now + dur + 0.1);
    src.onended = () => {
      src.disconnect();
      f.disconnect();
      g.disconnect();
    };
  }

  private playHearthCracklePop(ctx: AudioContext, dest: AudioNode, gainPeak: number) {
    if (!this.whiteNoiseBuf) return;
    const now = ctx.currentTime;
    const dur = 0.012 + Math.random() * 0.022;
    const src = ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuf;

    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1400 + Math.random() * 2800;
    f.Q.value = 2.6 + Math.random() * 2.0;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gainPeak, now + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(f);
    f.connect(g);
    g.connect(dest);
    src.start(now, Math.random() * 1.8, dur + 0.01);
    src.onended = () => {
      src.disconnect();
      f.disconnect();
      g.disconnect();
    };
  }

  // ---- Individual Sector Scores ----

  private buildVillageLayer(ctx: AudioContext, layer: ActiveLayer) {
    // Gentle evening wind pad with subtle lowpass breathing
    this.addNoiseBed(ctx, layer, this.pinkNoiseBuf, 'lowpass', 240, 110, 0.065, 0.7, 0.13);
    // Very soft melancholic D2+A2 dusk pedal drone
    this.addDroneTone(ctx, layer, [73.42, 110.0], 'sine', 2.0, 175, 45, 0.045, 0.09);

    let phraseIdx = 0;
    let noteIdx = 0;

    const playNext = () => {
      if (layer.disposed) return;
      const phrase = VILLAGE_PHRASES[phraseIdx] ?? VILLAGE_PHRASES[0]!;
      const scaleIdx = phrase[noteIdx] ?? 0;
      const freq = VILLAGE_SCALE[scaleIdx] ?? 293.66;
      const isDownbeat = noteIdx === 0;
      const dur = isDownbeat ? 2.6 : 1.7 + Math.random() * 0.45;
      const vel = (isDownbeat ? 0.19 : 0.13) * (0.9 + Math.random() * 0.2);

      this.playLutePluck(ctx, layer.gain, freq, dur, vel, 3.8, false);
      // Warm soft fifth/octave bass pluck on phrase start
      if (isDownbeat) {
        this.playLutePluck(ctx, layer.gain, freq * 0.5, 3.4, 0.11, 2.6, true);
      } else if (noteIdx === 4 && Math.random() < 0.7) {
        // Gentle melancholic harmonic answer
        const harmFreq = VILLAGE_SCALE[Math.max(0, scaleIdx - 2)] ?? 220;
        this.playLutePluck(ctx, layer.gain, harmFreq, 2.2, 0.075, 2.8, true);
      }

      noteIdx++;
      let nextMs = 660 + Math.random() * 140;
      if (noteIdx >= phrase.length) {
        noteIdx = 0;
        phraseIdx = (phraseIdx + 1 + (Math.random() < 0.35 ? 1 : 0)) % VILLAGE_PHRASES.length;
        nextMs = 1700 + Math.random() * 900; // Wistful breath between phrases
      }
      this.scheduleLayerTimeout(layer, playNext, nextMs);
    };

    this.scheduleLayerTimeout(layer, playNext, 550);
  }

  private buildDungeonLayer(ctx: AudioContext, layer: ActiveLayer, profile: SectorProfile) {
    // Brooding cavernous stone drone: detuned low fifths D2 + A2 with slow LFO lowpass sweep
    this.addDroneTone(
      ctx,
      layer,
      [73.42, 110.0],
      'sawtooth',
      4.2,
      profile.droneCutoff ?? 185,
      62,
      0.048,
      profile.droneLevel ?? 0.15,
    );
    // Subtle dark sub-weight (deep_warrens hits deeper)
    this.addDroneTone(ctx, layer, [36.71], 'sine', 1.2, 95, 20, 0.032, profile.subWeight ?? 0.08);
    // Cavernous low wind
    this.addNoiseBed(
      ctx,
      layer,
      this.brownNoiseBuf,
      'lowpass',
      profile.windCutoff ?? 210,
      75,
      0.07,
      0.8,
      profile.windLevel ?? 0.12,
    );

    // Echoing resonant water drips
    const dripMin = profile.dripMinMs ?? 2600;
    const dripMax = profile.dripMaxMs ?? 6000;
    const scheduleDrip = () => {
      if (layer.disposed) return;
      const baseF = 650 + Math.random() * 680;
      const vol = 0.075 + Math.random() * 0.055;
      this.playWaterDrip(ctx, layer.gain, vol, 0, baseF);
      // Stone echo repeats
      this.playWaterDrip(ctx, layer.gain, vol * 0.42, 0.24 + Math.random() * 0.1, baseF * 0.985);
      if (Math.random() < 0.6) {
        this.playWaterDrip(ctx, layer.gain, vol * 0.18, 0.56 + Math.random() * 0.18, baseF * 0.97);
      }
      this.scheduleLayerTimeout(layer, scheduleDrip, dripMin + Math.random() * (dripMax - dripMin));
    };
    this.scheduleLayerTimeout(layer, scheduleDrip, 1100 + Math.random() * 1400);

    // Occasional distant metallic/wind swells
    const scheduleSwell = () => {
      if (layer.disposed) return;
      this.playDistantSwell(ctx, layer.gain, 0.085 + Math.random() * 0.05);
      if (Math.random() < 0.55) {
        // Faint distant hollow iron/stone moan tone
        const moan = DUNGEON_CHIMES[Math.floor(Math.random() * 3)] ?? 220;
        this.playChimeTone(ctx, layer.gain, moan * 0.5, 4.8, 0.04, false, 0.4);
      }
      this.scheduleLayerTimeout(layer, scheduleSwell, 9500 + Math.random() * 9000);
    };
    this.scheduleLayerTimeout(layer, scheduleSwell, 4200 + Math.random() * 4500);

    // Sparse minor chimes
    const chimeChance = profile.chimeChance ?? 0.45;
    const scheduleChime = () => {
      if (layer.disposed) return;
      if (Math.random() < chimeChance) {
        const f = DUNGEON_CHIMES[Math.floor(Math.random() * DUNGEON_CHIMES.length)] ?? 293.66;
        this.playChimeTone(ctx, layer.gain, f, 4.2 + Math.random() * 1.4, 0.055 + Math.random() * 0.025, false);
        if (Math.random() < 0.35) {
          this.playChimeTone(ctx, layer.gain, f * 0.75, 3.8, 0.032, false, 0.9 + Math.random() * 0.4);
        }
      }
      this.scheduleLayerTimeout(layer, scheduleChime, 6500 + Math.random() * 6500);
    };
    this.scheduleLayerTimeout(layer, scheduleChime, 3200 + Math.random() * 2500);
  }

  private buildShopLayer(ctx: AudioContext, layer: ActiveLayer) {
    // Warm hearth rumble + soft ember bed
    this.addNoiseBed(ctx, layer, this.brownNoiseBuf, 'lowpass', 240, 65, 0.22, 0.8, 0.14);
    this.addNoiseBed(ctx, layer, this.pinkNoiseBuf, 'bandpass', 950, 260, 0.18, 0.9, 0.035);
    // Warm cozy low drone pad
    this.addDroneTone(ctx, layer, [110.0, 146.83], 'sine', 1.6, 200, 35, 0.04, 0.075);

    // Gentle filtered hearth crackle pops
    const scheduleCrackle = () => {
      if (layer.disposed) return;
      this.playHearthCracklePop(ctx, layer.gain, 0.045 + Math.random() * 0.07);
      if (Math.random() < 0.32) {
        this.scheduleLayerTimeout(
          layer,
          () => this.playHearthCracklePop(ctx, layer.gain, 0.03 + Math.random() * 0.04),
          45 + Math.random() * 110,
        );
      }
      this.scheduleLayerTimeout(layer, scheduleCrackle, 240 + Math.random() * 880);
    };
    this.scheduleLayerTimeout(layer, scheduleCrackle, 320);

    // Slower, warmer cozy medieval lute motif
    let phraseIdx = 0;
    let noteIdx = 0;
    const playNext = () => {
      if (layer.disposed) return;
      const phrase = SHOP_PHRASES[phraseIdx] ?? SHOP_PHRASES[0]!;
      const freq = VILLAGE_SCALE[phrase[noteIdx] ?? 0] ?? 293.66;
      const isStart = noteIdx === 0;
      const dur = isStart ? 3.1 : 2.3 + Math.random() * 0.4;
      this.playLutePluck(ctx, layer.gain, freq, dur, isStart ? 0.14 : 0.105, 2.55, true);
      if (isStart) {
        this.playLutePluck(ctx, layer.gain, freq * 0.5, 3.8, 0.09, 2.0, true);
      }

      noteIdx++;
      let nextMs = 1020 + Math.random() * 240;
      if (noteIdx >= phrase.length) {
        noteIdx = 0;
        phraseIdx = (phraseIdx + 1) % SHOP_PHRASES.length;
        nextMs = 2600 + Math.random() * 1200;
      }
      this.scheduleLayerTimeout(layer, playNext, nextMs);
    };
    this.scheduleLayerTimeout(layer, playNext, 750);
  }

  private buildLifeSpringLayer(ctx: AudioContext, layer: ActiveLayer) {
    // Soft shimmering water bed (low lapping + airy sparkle)
    this.addNoiseBed(ctx, layer, this.pinkNoiseBuf, 'bandpass', 480, 170, 0.13, 1.1, 0.085);
    this.addNoiseBed(ctx, layer, this.pinkNoiseBuf, 'bandpass', 2250, 620, 0.09, 1.8, 0.042);
    // Warm radiant F-Lydian sanctuary pad (F3 + C4 + A4)
    this.addDroneTone(ctx, layer, [174.61, 261.63], 'sine', 2.2, 420, 110, 0.05, 0.11);

    let lastIdx = -1;
    const scheduleShimmer = () => {
      if (layer.disposed) return;
      let idx = Math.floor(Math.random() * LYDIAN_CHIMES.length);
      if (idx === lastIdx) idx = (idx + 1) % LYDIAN_CHIMES.length;
      lastIdx = idx;
      const f = LYDIAN_CHIMES[idx] ?? 349.23;
      this.playChimeTone(ctx, layer.gain, f, 3.8 + Math.random() * 1.4, 0.095 + Math.random() * 0.03, true);

      // Occasional shimmering two-note crystal cascade
      if (Math.random() < 0.48) {
        const idx2 = Math.min(LYDIAN_CHIMES.length - 1, idx + 1 + Math.floor(Math.random() * 2));
        this.playChimeTone(ctx, layer.gain, LYDIAN_CHIMES[idx2] ?? f, 3.4, 0.07, true, 0.34 + Math.random() * 0.16);
      }
      // Subtle spring water droplet
      if (Math.random() < 0.5) {
        this.playWaterDrip(ctx, layer.gain, 0.055, 0.15 + Math.random() * 0.5, 920 + Math.random() * 680);
      }
      this.scheduleLayerTimeout(layer, scheduleShimmer, 1450 + Math.random() * 1650);
    };
    this.scheduleLayerTimeout(layer, scheduleShimmer, 350);
  }

  private buildBossLayer(ctx: AudioContext, layer: ActiveLayer, arena: boolean) {
    // Ominous low Phrygian drone: D2, Eb2 (tense minor second), A2
    this.addDroneTone(
      ctx,
      layer,
      [73.42, 77.78, 110.0],
      'sawtooth',
      arena ? 5.5 : 3.8,
      arena ? 225 : 165,
      arena ? 90 : 55,
      arena ? 0.11 : 0.06,
      arena ? 0.22 : 0.17,
    );
    // Low threatening wind rumble
    this.addNoiseBed(ctx, layer, this.brownNoiseBuf, 'lowpass', arena ? 230 : 170, 65, 0.09, 0.9, arena ? 0.14 : 0.11);

    // War-drum heartbeat pulse (faster & deeper in boss_arena)
    const cycleMs = arena ? 1120 : 1880;
    const dubDelay = arena ? 0.23 : 0.29;
    let beatCount = 0;

    const triggerHeartbeat = () => {
      if (layer.disposed) return;
      beatCount++;
      if (arena) {
        this.playWarDrum(ctx, layer.gain, 84, 33, 0.42, 0.34, 0);
        this.playWarDrum(ctx, layer.gain, 76, 30, 0.34, 0.25, dubDelay);
        if (beatCount % 4 === 0) {
          this.playDistantSwell(ctx, layer.gain, 0.11);
        }
        if (beatCount % 8 === 0) {
          // Distant ominous Phrygian iron chime toll
          this.playChimeTone(ctx, layer.gain, 155.56, 3.6, 0.07, false, 0.1);
        }
      } else {
        this.playWarDrum(ctx, layer.gain, 92, 42, 0.46, 0.22, 0);
        this.playWarDrum(ctx, layer.gain, 82, 38, 0.34, 0.14, dubDelay);
        if (beatCount % 5 === 0) {
          this.playDistantSwell(ctx, layer.gain, 0.08);
        }
      }
    };

    triggerHeartbeat();
    this.scheduleLayerInterval(layer, triggerHeartbeat, cycleMs);
  }

  private buildStairsLayer(ctx: AudioContext, layer: ActiveLayer) {
    // Hushed eerie hollow wind
    this.addNoiseBed(ctx, layer, this.brownNoiseBuf, 'lowpass', 180, 60, 0.055, 0.85, 0.13);
    this.addNoiseBed(ctx, layer, this.pinkNoiseBuf, 'bandpass', 560, 260, 0.075, 4.5, 0.055);
    this.addDroneTone(ctx, layer, [73.42, 110.0], 'sine', 2.8, 130, 32, 0.035, 0.08);

    // Faint distant stone echo chimes
    const scheduleEcho = () => {
      if (layer.disposed) return;
      const f = STAIRS_CHIMES[Math.floor(Math.random() * STAIRS_CHIMES.length)] ?? 220;
      this.playChimeTone(ctx, layer.gain, f, 4.8, 0.058, false, 0);
      this.playChimeTone(ctx, layer.gain, f, 4.0, 0.03, false, 0.72);
      this.playChimeTone(ctx, layer.gain, f * 0.996, 3.2, 0.015, false, 1.55);
      this.scheduleLayerTimeout(layer, scheduleEcho, 4600 + Math.random() * 4400);
    };
    this.scheduleLayerTimeout(layer, scheduleEcho, 1200 + Math.random() * 1400);
  }

  // ---- SFX Helpers ----

  private noiseBurst(
    dur: number,
    freq: number,
    q: number,
    gainPeak: number,
    type: BiquadFilterType = 'bandpass',
    freqEnd?: number,
    delay = 0,
    attack = 0.006,
    reverbMode: 'sfx' | 'cavern' | 'none' = 'sfx',
    bufferKind: 'white' | 'pink' | 'brown' = 'white',
  ) {
    const ctx = this.ctx;
    if (!ctx || !this.sfxGain) return;
    const buf =
      bufferKind === 'brown'
        ? this.brownNoiseBuf
        : bufferKind === 'pink'
          ? this.pinkNoiseBuf
          : this.whiteNoiseBuf;
    if (!buf) return;

    const now = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = buf;

    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(Math.max(25, freq), now);
    if (freqEnd !== undefined) {
      f.frequency.exponentialRampToValueAtTime(Math.max(25, freqEnd), now + dur);
    }
    f.Q.value = q;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gainPeak, now + Math.min(attack, dur * 0.45));
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(f);
    f.connect(g);
    g.connect(this.sfxGain);
    if (reverbMode === 'sfx' && this.sfxReverbSend) g.connect(this.sfxReverbSend);
    if (reverbMode === 'cavern' && this.cavernReverbSend) g.connect(this.cavernReverbSend);

    const offset = Math.random() * Math.max(0.05, buf.duration - Math.min(dur + 0.05, buf.duration * 0.8));
    src.loop = dur + 0.05 > buf.duration;
    src.start(now, offset);
    src.stop(now + dur + 0.04);
    src.onended = () => {
      src.disconnect();
      f.disconnect();
      g.disconnect();
    };
  }

  private tone(
    freqStart: number,
    freqEnd: number,
    dur: number,
    type: OscillatorType,
    gainPeak: number,
    delay = 0,
    attack = 0.008,
    reverbMode: 'sfx' | 'cavern' | 'none' = 'sfx',
    filterFreq?: number,
  ) {
    const ctx = this.ctx;
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime + delay;

    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + dur);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gainPeak, now + Math.min(attack, dur * 0.45));
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    let filter: BiquadFilterNode | null = null;
    if (filterFreq) {
      filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = filterFreq;
      osc.connect(filter);
      filter.connect(g);
    } else {
      osc.connect(g);
    }

    g.connect(this.sfxGain);
    if (reverbMode === 'sfx' && this.sfxReverbSend) g.connect(this.sfxReverbSend);
    if (reverbMode === 'cavern' && this.cavernReverbSend) g.connect(this.cavernReverbSend);

    osc.start(now);
    osc.stop(now + dur + 0.04);
    osc.onended = () => {
      osc.disconnect();
      if (filter) filter.disconnect();
      g.disconnect();
    };
  }

  public play(sfx: string) {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;

    // If music was requested while suspended/muted before the first gesture, start it now
    if (this.musicDesired && this.currentSector && !this.activeLayer) {
      this.spawnSectorLayer(this.currentSector);
    }

    const jitter = 0.91 + Math.random() * 0.18;

    switch (sfx) {
      case 'step_stone':
        this.noiseBurst(0.048, 920 * jitter, 2.4, 0.09, 'bandpass', 540 * jitter, 0, 0.004, 'sfx', 'white');
        this.tone(112 * jitter, 46, 0.052, 'sine', 0.095, 0, 0.004, 'sfx');
        this.noiseBurst(0.025, 2200 * jitter, 3.2, 0.035, 'highpass', undefined, 0.012, 0.003, 'sfx');
        break;

      case 'step_sand':
        this.noiseBurst(0.11, 2400 * jitter, 1.3, 0.058, 'bandpass', 1500 * jitter, 0, 0.022, 'sfx', 'pink');
        this.noiseBurst(0.085, 3400 * jitter, 1.1, 0.032, 'highpass', undefined, 0.015, 0.02, 'none', 'white');
        break;

      case 'hit_enemy':
        // Meaty layered melee impact
        this.noiseBurst(0.09, 580 * jitter, 1.1, 0.24, 'bandpass', 240, 0, 0.004, 'sfx', 'white');
        this.noiseBurst(0.045, 2100 * jitter, 1.8, 0.12, 'highpass', undefined, 0, 0.002, 'sfx');
        this.tone(175 * jitter, 52, 0.11, 'sawtooth', 0.14, 0, 0.004, 'sfx', 540);
        this.tone(115 * jitter, 42, 0.1, 'sine', 0.22, 0, 0.003, 'sfx');
        break;

      case 'hit_player':
        this.noiseBurst(0.13, 360 * jitter, 0.9, 0.26, 'bandpass', 160, 0, 0.004, 'sfx', 'brown');
        this.tone(132 * jitter, 38, 0.18, 'triangle', 0.26, 0, 0.005, 'sfx');
        this.tone(240 * jitter, 150, 0.12, 'sawtooth', 0.08, 0.01, 0.006, 'sfx', 480);
        break;

      case 'shield_clang':
        // Rich modal iron/steel ring + spark burst + leather thud
        [410, 668, 1142, 1695, 2340, 3120].forEach((f, idx) => {
          this.tone(f * jitter, f * jitter * 0.97, 0.22 + idx * 0.06, 'sine', 0.095 / (idx * 0.65 + 1), 0, 0.003, 'cavern');
        });
        this.noiseBurst(0.032, 3400 * jitter, 2.8, 0.18, 'highpass', 1900, 0, 0.002, 'sfx');
        this.tone(135, 58, 0.08, 'triangle', 0.16, 0, 0.003, 'sfx');
        break;

      case 'rat_squeak':
        this.tone(2550 * jitter, 4350 * jitter, 0.065, 'triangle', 0.068, 0, 0.005, 'sfx');
        this.tone(4200 * jitter, 2050 * jitter, 0.075, 'triangle', 0.056, 0.048, 0.005, 'sfx');
        this.noiseBurst(0.05, 3900 * jitter, 5, 0.028, 'bandpass', 2400, 0.01, 0.005, 'sfx');
        break;

      case 'rat_death':
        this.tone(2350 * jitter, 620, 0.26, 'sawtooth', 0.07, 0, 0.005, 'sfx', 3200);
        this.tone(1900 * jitter, 410, 0.22, 'triangle', 0.055, 0.03, 0.008, 'sfx');
        this.noiseBurst(0.08, 420, 1.4, 0.07, 'lowpass', 160, 0.14, 0.006, 'sfx', 'brown');
        break;

      case 'whoosh':
        this.noiseBurst(0.16, 1650 * jitter, 2.4, 0.15, 'bandpass', 420 * jitter, 0, 0.028, 'sfx', 'pink');
        this.noiseBurst(0.11, 3100 * jitter, 4.2, 0.08, 'bandpass', 1100, 0.018, 0.018, 'sfx', 'white');
        break;

      case 'bow_twang':
        this.tone(186 * jitter, 98 * jitter, 0.18, 'triangle', 0.16, 0, 0.003, 'sfx');
        this.tone(372 * jitter, 190 * jitter, 0.11, 'sawtooth', 0.07, 0, 0.002, 'sfx', 1100);
        this.noiseBurst(0.09, 2600 * jitter, 4.8, 0.11, 'bandpass', 880, 0.01, 0.005, 'sfx');
        break;

      case 'arrow_hit':
        this.noiseBurst(0.055, 1650 * jitter, 2.2, 0.18, 'bandpass', 720, 0, 0.003, 'sfx');
        this.tone(260 * jitter, 82, 0.075, 'square', 0.07, 0, 0.002, 'sfx', 950);
        this.tone(130 * jitter, 58, 0.06, 'triangle', 0.14, 0, 0.003, 'sfx');
        break;

      case 'fire':
        this.noiseBurst(0.42, 340, 0.85, 0.25, 'lowpass', 1350, 0, 0.045, 'sfx', 'brown');
        this.noiseBurst(0.36, 980, 1.3, 0.14, 'bandpass', 2100, 0.02, 0.04, 'sfx', 'pink');
        this.tone(135, 56, 0.28, 'sawtooth', 0.08, 0, 0.02, 'sfx', 380);
        this.noiseBurst(0.025, 2900, 3.0, 0.07, 'bandpass', undefined, 0.08, 0.003, 'sfx');
        this.noiseBurst(0.022, 3400, 3.2, 0.055, 'bandpass', undefined, 0.17, 0.003, 'sfx');
        break;

      case 'splash':
        this.noiseBurst(0.3, 1150, 1.0, 0.16, 'bandpass', 360, 0, 0.014, 'cavern', 'pink');
        this.noiseBurst(0.18, 2600, 1.6, 0.08, 'highpass', 900, 0.01, 0.01, 'sfx');
        if (this.sfxGain) {
          this.playWaterDrip(ctx, this.sfxGain, 0.07, 0.05, 520);
          this.playWaterDrip(ctx, this.sfxGain, 0.055, 0.13, 760);
          this.playWaterDrip(ctx, this.sfxGain, 0.04, 0.21, 980);
        }
        break;

      case 'trap_click':
        this.tone(940 * jitter, 240, 0.036, 'square', 0.12, 0, 0.002, 'sfx', 2400);
        this.noiseBurst(0.032, 3100, 4.2, 0.14, 'bandpass', 1800, 0, 0.002, 'sfx');
        this.tone(1420 * jitter, 420, 0.028, 'triangle', 0.09, 0.042, 0.002, 'sfx');
        this.noiseBurst(0.04, 2400, 3.4, 0.1, 'bandpass', 1200, 0.042, 0.002, 'sfx');
        break;

      case 'secret_open':
        // Ancient grinding stone slab + dust settle + subtle mysterious chime
        this.noiseBurst(0.95, 165, 0.75, 0.3, 'lowpass', 82, 0, 0.08, 'cavern', 'brown');
        this.noiseBurst(0.75, 420, 1.8, 0.11, 'bandpass', 210, 0.05, 0.06, 'cavern', 'pink');
        this.tone(110, 68, 0.85, 'triangle', 0.14, 0, 0.06, 'cavern', 260);
        if (this.sfxGain) {
          this.playChimeTone(ctx, this.sfxGain, 293.66, 1.6, 0.08, false, 0.22);
          this.playChimeTone(ctx, this.sfxGain, 440.0, 2.0, 0.075, false, 0.44);
        }
        break;

      case 'spring_chime':
        if (this.sfxGain) {
          [349.23, 440.0, 493.88, 523.25, 659.25].forEach((f, idx) => {
            this.playChimeTone(ctx, this.sfxGain!, f, 1.4 + idx * 0.2, 0.11 - idx * 0.01, true, idx * 0.075);
          });
        }
        this.noiseBurst(0.45, 2200, 1.6, 0.04, 'bandpass', 3400, 0.02, 0.08, 'cavern', 'pink');
        break;

      case 'heal':
        if (this.sfxGain) {
          this.playChimeTone(ctx, this.sfxGain, 293.66, 0.9, 0.1, true, 0);
          this.playChimeTone(ctx, this.sfxGain, 349.23, 1.0, 0.09, true, 0.08);
          this.playChimeTone(ctx, this.sfxGain, 440.0, 1.2, 0.095, true, 0.16);
          this.playChimeTone(ctx, this.sfxGain, 587.33, 1.45, 0.085, true, 0.25);
        }
        this.tone(293.66, 293.66, 0.7, 'sine', 0.06, 0, 0.12, 'cavern');
        break;

      case 'skill':
        if (this.sfxGain) {
          this.playChimeTone(ctx, this.sfxGain, 440.0, 0.95, 0.1, true, 0);
          this.playChimeTone(ctx, this.sfxGain, 659.25, 1.2, 0.105, true, 0.07);
        }
        this.tone(220, 440, 0.35, 'triangle', 0.065, 0, 0.04, 'cavern', 900);
        break;

      case 'levelup':
        // Heroic dark-medieval D Dorian ascending bell + fifth horn pad
        this.tone(146.83, 146.83, 1.15, 'sawtooth', 0.065, 0, 0.08, 'cavern', 420);
        this.tone(220.0, 220.0, 1.15, 'triangle', 0.075, 0.02, 0.08, 'cavern', 580);
        if (this.sfxGain) {
          [293.66, 440.0, 587.33, 698.46, 880.0].forEach((f, idx) => {
            this.playChimeTone(ctx, this.sfxGain!, f, 1.3 + idx * 0.22, 0.11 - idx * 0.01, true, idx * 0.09);
          });
        }
        break;

      case 'system':
        if (this.sfxGain) {
          this.playChimeTone(ctx, this.sfxGain, 587.33, 0.65, 0.075, false, 0);
          this.playChimeTone(ctx, this.sfxGain, 440.0, 0.85, 0.065, false, 0.08);
        }
        break;

      case 'gold':
        this.tone(1560 * jitter, 1590 * jitter, 0.14, 'sine', 0.085, 0, 0.002, 'sfx');
        this.tone(2180 * jitter, 2205 * jitter, 0.18, 'sine', 0.08, 0.045, 0.002, 'sfx');
        this.tone(2640 * jitter, 2675 * jitter, 0.22, 'sine', 0.062, 0.095, 0.002, 'cavern');
        this.noiseBurst(0.02, 4200, 3.5, 0.055, 'highpass', undefined, 0, 0.002, 'sfx');
        break;

      case 'equip':
        this.noiseBurst(0.085, 1100 * jitter, 1.2, 0.095, 'bandpass', 620, 0, 0.014, 'sfx', 'pink');
        this.tone(520 * jitter, 240, 0.055, 'triangle', 0.09, 0.035, 0.003, 'sfx');
        this.tone(1820 * jitter, 1760 * jitter, 0.16, 'sine', 0.045, 0.045, 0.002, 'sfx');
        break;

      case 'door':
        this.noiseBurst(0.18, 320, 1.1, 0.18, 'bandpass', 140, 0, 0.018, 'cavern', 'brown');
        this.tone(128, 54, 0.2, 'triangle', 0.18, 0.06, 0.005, 'cavern');
        this.tone(360, 290, 0.14, 'sawtooth', 0.035, 0.01, 0.02, 'sfx', 720);
        break;

      case 'boss_roar':
        this.noiseBurst(0.85, 240, 1.0, 0.34, 'lowpass', 88, 0, 0.055, 'cavern', 'brown');
        this.noiseBurst(0.7, 520, 2.2, 0.16, 'bandpass', 190, 0.04, 0.06, 'cavern', 'pink');
        this.tone(112, 38, 0.82, 'sawtooth', 0.19, 0, 0.045, 'cavern', 360);
        this.tone(116, 41, 0.8, 'sawtooth', 0.15, 0.02, 0.045, 'cavern', 340);
        this.tone(62, 28, 0.9, 'sine', 0.24, 0, 0.05, 'cavern');
        break;

      case 'danger':
        // Ominous Phrygian low horn warning (D3 + Eb3)
        this.tone(146.83, 138.59, 0.45, 'sawtooth', 0.11, 0, 0.035, 'cavern', 520);
        this.tone(155.56, 146.83, 0.48, 'sawtooth', 0.085, 0.04, 0.045, 'cavern', 460);
        break;

      case 'death':
        // Solemn funeral iron bell toll (low D2 with inharmonic partials) + fading wind sigh
        if (this.sfxGain) {
          this.playChimeTone(ctx, this.sfxGain, 73.42, 3.2, 0.28, false, 0);
          this.playChimeTone(ctx, this.sfxGain, 146.83, 2.4, 0.16, false, 0);
        }
        this.tone(185, 48, 1.35, 'sawtooth', 0.12, 0.05, 0.04, 'cavern', 340);
        this.noiseBurst(1.15, 340, 0.75, 0.22, 'lowpass', 72, 0.05, 0.09, 'cavern', 'brown');
        break;

      case 'chat_send':
        // Soft hollow echoing quill/stone-tap ping that emphasizes emptiness/silence
        this.noiseBurst(0.022, 2100 * jitter, 3.4, 0.042, 'bandpass', 1200, 0, 0.002, 'cavern');
        this.tone(523.25 * jitter, 493.88 * jitter, 0.58, 'sine', 0.068, 0.004, 0.006, 'cavern');
        this.tone(783.99 * jitter, 760 * jitter, 0.34, 'sine', 0.025, 0.012, 0.006, 'cavern');
        break;

      case 'ui_click':
        // Subtle crisp wooden/iron click
        this.noiseBurst(0.018, 1750 * jitter, 3.8, 0.065, 'bandpass', 950, 0, 0.002, 'none');
        this.tone(240 * jitter, 110, 0.028, 'triangle', 0.055, 0, 0.002, 'none');
        break;

      case 'war_horn':
        // Low brassy sawtooth/triangle fifth swell (220Hz -> 293Hz)
        this.tone(220 * jitter, 293.66 * jitter, 0.72, 'sawtooth', 0.095, 0, 0.14, 'cavern', 680);
        this.tone(110 * jitter, 146.83 * jitter, 0.8, 'triangle', 0.12, 0.02, 0.16, 'cavern', 420);
        this.tone(329.63 * jitter, 440.0 * jitter, 0.65, 'triangle', 0.048, 0.06, 0.14, 'cavern', 920);
        this.noiseBurst(0.55, 540 * jitter, 2.2, 0.045, 'bandpass', 880, 0.04, 0.12, 'cavern', 'pink');
        break;

      case 'arcane_cast':
        // Shimmering high-pass + sine/triangle sweep (620Hz -> 240Hz)
        this.noiseBurst(0.32, 2600 * jitter, 2.8, 0.085, 'highpass', 1400, 0, 0.025, 'cavern', 'pink');
        this.tone(620 * jitter, 240 * jitter, 0.34, 'sine', 0.11, 0, 0.018, 'cavern');
        this.tone(930 * jitter, 360 * jitter, 0.28, 'triangle', 0.065, 0.02, 0.015, 'cavern', 1900);
        break;

      case 'spirit_burst':
        // Crystalline dual-detuned chime burst
        if (this.sfxGain) {
          const base = 659.25 * jitter;
          this.playChimeTone(ctx, this.sfxGain, base, 0.75, 0.085, true, 0);
          this.playChimeTone(ctx, this.sfxGain, base * 1.008, 0.72, 0.065, true, 0.025);
          this.playChimeTone(ctx, this.sfxGain, base * 1.5, 0.82, 0.07, true, 0.055);
          this.playChimeTone(ctx, this.sfxGain, base * 1.512, 0.78, 0.055, true, 0.08);
        }
        this.noiseBurst(0.18, 3400 * jitter, 3.2, 0.04, 'highpass', 1800, 0.01, 0.015, 'cavern', 'white');
        break;

      case 'anvil_clang':
        // Metallic FM/harmonic smithing strike ring
        [587, 1178, 1790, 2620, 3540].forEach((f, idx) => {
          this.tone(f * jitter, f * jitter * 0.992, 0.42 + idx * 0.1, 'sine', 0.09 / (idx * 0.55 + 1), 0, 0.002, 'cavern');
        });
        this.tone(1480 * jitter, 880 * jitter, 0.065, 'square', 0.055, 0, 0.002, 'sfx', 2400);
        this.noiseBurst(0.035, 3800 * jitter, 3.6, 0.14, 'highpass', 2000, 0, 0.001, 'sfx', 'white');
        break;

      case 'altar_pulse':
        // Ominous sub-bass crimson thrum
        this.tone(68 * jitter, 42, 0.78, 'sine', 0.22, 0, 0.09, 'cavern');
        this.tone(102 * jitter, 73.42, 0.68, 'sawtooth', 0.075, 0.02, 0.12, 'cavern', 260);
        this.noiseBurst(0.62, 180, 1.2, 0.11, 'lowpass', 72, 0, 0.12, 'cavern', 'brown');
        break;

      case 'brazier_ignite':
        // Warm filtered noise whoosh + ember crackle
        this.noiseBurst(0.46, 260, 0.9, 0.2, 'lowpass', 1150, 0, 0.05, 'sfx', 'brown');
        this.noiseBurst(0.32, 920 * jitter, 1.4, 0.1, 'bandpass', 1900, 0.03, 0.04, 'sfx', 'pink');
        if (this.sfxGain) {
          this.playHearthCracklePop(ctx, this.sfxGain, 0.08);
          this.playHearthCracklePop(ctx, this.sfxGain, 0.06);
        }
        break;

      case 'disarm_clang':
        // Sharp high metallic parry/clatter
        this.tone(1920 * jitter, 1480 * jitter, 0.16, 'triangle', 0.09, 0, 0.002, 'sfx');
        this.tone(2840 * jitter, 2410 * jitter, 0.22, 'sine', 0.075, 0.015, 0.002, 'cavern');
        this.tone(1140 * jitter, 760 * jitter, 0.12, 'sine', 0.065, 0.06, 0.002, 'sfx');
        this.noiseBurst(0.045, 4200 * jitter, 4.0, 0.14, 'highpass', 2400, 0, 0.001, 'sfx', 'white');
        break;

      case 'bow_draw':
        // Taut wood/bowstring creak riser: filtered friction noise + rising triangle bend
        this.tone(142 * jitter, 315 * jitter, 0.22, 'triangle', 0.1, 0, 0.035, 'sfx');
        this.tone(285 * jitter, 435 * jitter, 0.18, 'sawtooth', 0.04, 0.03, 0.03, 'sfx', 780);
        this.noiseBurst(0.2, 920 * jitter, 4.2, 0.075, 'bandpass', 1880 * jitter, 0, 0.03, 'sfx', 'pink');
        this.noiseBurst(0.09, 2400 * jitter, 2.8, 0.04, 'highpass', 1600, 0.1, 0.02, 'none', 'white');
        break;

      case 'trap_disarm':
        // Delicate mechanical pin click + crisp latch snap
        this.tone(2180 * jitter, 1180 * jitter, 0.026, 'triangle', 0.085, 0, 0.001, 'sfx');
        this.noiseBurst(0.02, 3450 * jitter, 4.8, 0.1, 'bandpass', 2200, 0, 0.001, 'sfx', 'white');
        this.tone(1640 * jitter, 640 * jitter, 0.032, 'square', 0.07, 0.085, 0.001, 'sfx', 2800);
        this.tone(2860 * jitter, 2080 * jitter, 0.042, 'sine', 0.065, 0.088, 0.001, 'cavern');
        this.noiseBurst(0.028, 2900 * jitter, 3.8, 0.11, 'bandpass', 1450, 0.085, 0.001, 'sfx', 'white');
        this.tone(840 * jitter, 580 * jitter, 0.075, 'sine', 0.045, 0.095, 0.003, 'sfx');
        break;

      case 'item_destroy':
        // Low tear/crumble noise + dull thud
        this.tone(118 * jitter, 42, 0.14, 'sine', 0.19, 0, 0.006, 'sfx');
        this.tone(168 * jitter, 66, 0.1, 'triangle', 0.1, 0.008, 0.005, 'sfx', 420);
        this.noiseBurst(0.17, 1220 * jitter, 1.5, 0.14, 'bandpass', 360, 0, 0.012, 'sfx', 'pink');
        this.noiseBurst(0.22, 480 * jitter, 1.1, 0.16, 'lowpass', 140, 0.025, 0.014, 'sfx', 'brown');
        break;

      case 'barricade_break':
        // Woody crackle + heavy crunch burst
        this.tone(132 * jitter, 36, 0.19, 'sine', 0.24, 0, 0.004, 'cavern');
        this.noiseBurst(0.28, 540 * jitter, 1.0, 0.26, 'lowpass', 120, 0, 0.004, 'cavern', 'brown');
        this.noiseBurst(0.085, 1460 * jitter, 2.2, 0.18, 'bandpass', 620, 0, 0.002, 'sfx', 'white');
        this.noiseBurst(0.075, 2120 * jitter, 2.6, 0.15, 'bandpass', 940, 0.042, 0.002, 'sfx', 'white');
        this.noiseBurst(0.095, 1080 * jitter, 2.0, 0.14, 'bandpass', 420, 0.088, 0.003, 'sfx', 'pink');
        this.tone(360 * jitter, 105, 0.09, 'sawtooth', 0.09, 0.012, 0.003, 'sfx', 880);
        this.tone(255 * jitter, 78, 0.11, 'square', 0.06, 0.055, 0.003, 'sfx', 680);
        break;

      case 'barrel_burst':
        // Wet oil splash + booming fiery whoosh
        this.noiseBurst(0.2, 1620 * jitter, 1.3, 0.19, 'bandpass', 460, 0, 0.006, 'cavern', 'pink');
        this.tone(620 * jitter, 980 * jitter, 0.055, 'sine', 0.075, 0.012, 0.004, 'sfx');
        this.tone(116 * jitter, 30, 0.42, 'sine', 0.29, 0.018, 0.008, 'cavern');
        this.tone(92 * jitter, 34, 0.34, 'sawtooth', 0.14, 0.018, 0.008, 'cavern', 280);
        this.noiseBurst(0.58, 220, 0.85, 0.3, 'lowpass', 1420, 0.015, 0.032, 'cavern', 'brown');
        this.noiseBurst(0.48, 860 * jitter, 1.15, 0.2, 'bandpass', 2250, 0.035, 0.028, 'cavern', 'pink');
        if (this.sfxGain) {
          this.playHearthCracklePop(ctx, this.sfxGain, 0.1);
          this.playHearthCracklePop(ctx, this.sfxGain, 0.08);
        }
        break;

      case 'lever_pull':
        // Heavy iron clunk + stone grind resonance
        this.tone(220 * jitter, 82, 0.095, 'triangle', 0.2, 0, 0.003, 'sfx');
        this.noiseBurst(0.052, 1880 * jitter, 2.4, 0.16, 'bandpass', 820, 0, 0.002, 'sfx', 'white');
        this.tone(620 * jitter, 595 * jitter, 0.16, 'sine', 0.06, 0.002, 0.002, 'cavern');
        this.tone(1180 * jitter, 1120 * jitter, 0.12, 'sine', 0.04, 0.004, 0.002, 'sfx');
        this.noiseBurst(0.46, 190 * jitter, 0.85, 0.24, 'lowpass', 86, 0.055, 0.045, 'cavern', 'brown');
        this.noiseBurst(0.38, 385 * jitter, 1.7, 0.11, 'bandpass', 195, 0.065, 0.04, 'cavern', 'pink');
        this.tone(142 * jitter, 52, 0.11, 'sine', 0.17, 0.28, 0.004, 'cavern');
        this.tone(1320 * jitter, 620 * jitter, 0.032, 'triangle', 0.075, 0.282, 0.002, 'sfx');
        break;

      case 'deflect':
        // Crisp parrying steel ring + quick air sweep
        this.noiseBurst(0.06, 2800 * jitter, 2.2, 0.14, 'bandpass', 1400, 0, 0.002, 'sfx', 'white');
        this.tone(1480 * jitter, 1180 * jitter, 0.22, 'sine', 0.11, 0, 0.002, 'cavern');
        this.tone(2420 * jitter, 2120 * jitter, 0.16, 'triangle', 0.08, 0.004, 0.002, 'sfx');
        break;

      case 'eat':
        // Soft bite/crunch bursts
        this.noiseBurst(0.065, 920 * jitter, 1.8, 0.14, 'bandpass', 480, 0, 0.004, 'sfx', 'pink');
        this.noiseBurst(0.055, 1280 * jitter, 2.0, 0.12, 'bandpass', 620, 0.085, 0.004, 'sfx', 'pink');
        this.tone(160 * jitter, 90, 0.05, 'triangle', 0.08, 0.01, 0.004, 'sfx');
        break;

      case 'stomp_slam':
      case 'pillar_slam':
        // Deep seismic stone thud + ash rubble crunch
        this.tone(92 * jitter, 26, 0.36, 'sine', 0.3, 0, 0.004, 'cavern');
        this.tone(134 * jitter, 42, 0.24, 'triangle', 0.16, 0.01, 0.004, 'cavern', 320);
        this.noiseBurst(0.32, 340 * jitter, 0.9, 0.24, 'lowpass', 120, 0, 0.012, 'cavern', 'brown');
        this.noiseBurst(0.18, 980 * jitter, 1.6, 0.14, 'bandpass', 380, 0.025, 0.008, 'sfx', 'pink');
        break;

      case 'orc_grunt':
        // Low guttural orc war-grunt
        this.tone(108 * jitter, 62 * jitter, 0.22, 'sawtooth', 0.13, 0, 0.02, 'cavern', 320);
        this.tone(152 * jitter, 88 * jitter, 0.16, 'triangle', 0.09, 0.02, 0.02, 'sfx', 480);
        this.noiseBurst(0.18, 420 * jitter, 1.4, 0.12, 'bandpass', 190, 0.01, 0.02, 'cavern', 'brown');
        break;

      case 'war_drum_boom':
        // Deep booming siege drum resonance
        this.tone(86 * jitter, 40, 0.44, 'sine', 0.3, 0, 0.004, 'cavern');
        this.tone(128 * jitter, 58, 0.26, 'triangle', 0.14, 0.006, 0.005, 'cavern', 260);
        this.noiseBurst(0.12, 340 * jitter, 1.2, 0.14, 'lowpass', 160, 0, 0.005, 'sfx', 'brown');
        break;

      case 'dash_step':
        // Quick crisp tactical sidestep whoosh
        this.noiseBurst(0.11, 1450 * jitter, 2.0, 0.16, 'bandpass', 580, 0, 0.004, 'sfx', 'pink');
        this.tone(240 * jitter, 140 * jitter, 0.08, 'triangle', 0.07, 0.01, 0.003, 'sfx');
        break;

      case 'dash_whoosh':
        // Fast airy dodge whoosh (swept bandpass noise + subtle low thump)
        this.noiseBurst(0.16, 2200 * jitter, 1.9, 0.2, 'bandpass', 480 * jitter, 0, 0.018, 'sfx', 'pink');
        this.noiseBurst(0.11, 4200 * jitter, 2.8, 0.09, 'bandpass', 1400 * jitter, 0.015, 0.012, 'sfx', 'white');
        this.tone(125 * jitter, 48, 0.09, 'sine', 0.14, 0, 0.005, 'sfx');
        break;

      case 'parry_clang':
        // Exhilarating metallic perfect-parry ring + crisp spark transient
        this.noiseBurst(0.038, 4600 * jitter, 3.4, 0.2, 'highpass', 2400, 0, 0.001, 'sfx', 'white');
        this.tone(2650 * jitter, 1820 * jitter, 0.055, 'triangle', 0.11, 0, 0.001, 'sfx');
        this.tone(190 * jitter, 72, 0.075, 'triangle', 0.15, 0, 0.002, 'sfx');
        this.tone(1046.5 * jitter, 1038 * jitter, 0.62, 'sine', 0.13, 0, 0.002, 'cavern');
        this.tone(1584 * jitter, 1568 * jitter, 0.56, 'sine', 0.11, 0.004, 0.002, 'cavern');
        this.tone(2210 * jitter, 2180 * jitter, 0.42, 'sine', 0.068, 0.002, 0.002, 'cavern');
        this.tone(2940 * jitter, 2890 * jitter, 0.34, 'sine', 0.045, 0.003, 0.002, 'cavern');
        this.tone(3820 * jitter, 3720 * jitter, 0.24, 'sine', 0.028, 0.004, 0.002, 'sfx');
        break;

      case 'combo_1':
        // Snappy light slash swoosh
        this.noiseBurst(0.12, 2400 * jitter, 2.4, 0.18, 'bandpass', 680 * jitter, 0, 0.012, 'sfx', 'pink');
        this.noiseBurst(0.075, 3800 * jitter, 3.6, 0.1, 'bandpass', 1500 * jitter, 0.008, 0.006, 'sfx', 'white');
        this.tone(680 * jitter, 340 * jitter, 0.065, 'triangle', 0.05, 0.01, 0.006, 'sfx', 1400);
        break;

      case 'combo_2':
        // Slightly higher crisp reverse slash
        this.noiseBurst(0.13, 1150 * jitter, 2.6, 0.19, 'bandpass', 3250 * jitter, 0, 0.016, 'sfx', 'pink');
        this.noiseBurst(0.085, 2100 * jitter, 3.8, 0.11, 'bandpass', 4600 * jitter, 0.01, 0.008, 'sfx', 'white');
        this.tone(520 * jitter, 960 * jitter, 0.075, 'triangle', 0.055, 0.012, 0.008, 'sfx', 1800);
        break;

      case 'combo_3':
        // Chunky heavy finisher swoosh + bass thump
        this.noiseBurst(0.24, 820 * jitter, 1.3, 0.26, 'bandpass', 210 * jitter, 0, 0.022, 'cavern', 'brown');
        this.noiseBurst(0.2, 1950 * jitter, 1.9, 0.2, 'bandpass', 380 * jitter, 0.01, 0.018, 'sfx', 'pink');
        this.noiseBurst(0.12, 3300 * jitter, 2.8, 0.12, 'bandpass', 980 * jitter, 0.032, 0.005, 'sfx', 'white');
        this.tone(138 * jitter, 38, 0.2, 'sine', 0.28, 0.038, 0.004, 'cavern');
        this.tone(165 * jitter, 52, 0.15, 'sawtooth', 0.1, 0.038, 0.004, 'sfx', 420);
        break;

      case 'heavy_slam':
        // Massive impact shockwave: brown noise boom + sub sine drop + metallic crunch
        this.tone(118 * jitter, 24, 0.56, 'sine', 0.34, 0, 0.004, 'cavern');
        this.tone(170 * jitter, 42, 0.34, 'triangle', 0.18, 0.005, 0.004, 'cavern', 380);
        this.noiseBurst(0.62, 420 * jitter, 0.85, 0.34, 'lowpass', 78, 0, 0.006, 'cavern', 'brown');
        this.noiseBurst(0.14, 1650 * jitter, 2.2, 0.22, 'bandpass', 520, 0, 0.002, 'sfx', 'white');
        this.tone(760 * jitter, 380 * jitter, 0.11, 'sawtooth', 0.09, 0, 0.002, 'sfx', 2100);
        this.tone(1920 * jitter, 1360 * jitter, 0.16, 'triangle', 0.075, 0.012, 0.002, 'cavern');
        break;

      case 'boss_charge_warn':
        // Menacing deep guttural screech/growl telegraph warning
        this.tone(78 * jitter, 136 * jitter, 0.52, 'sawtooth', 0.16, 0, 0.08, 'cavern', 420);
        this.tone(83 * jitter, 149 * jitter, 0.5, 'sawtooth', 0.13, 0.015, 0.08, 'cavern', 390);
        this.tone(690 * jitter, 1180 * jitter, 0.34, 'sawtooth', 0.065, 0.08, 0.05, 'cavern', 1900);
        this.tone(920 * jitter, 1460 * jitter, 0.28, 'triangle', 0.055, 0.1, 0.04, 'cavern');
        this.noiseBurst(0.48, 380 * jitter, 1.8, 0.18, 'bandpass', 960 * jitter, 0, 0.07, 'cavern', 'brown');
        break;

      case 'pillar_crash':
        // Shattering stone crunch + echoing cavern boom
        this.tone(88 * jitter, 24, 0.72, 'sine', 0.34, 0, 0.004, 'cavern');
        this.noiseBurst(0.85, 320 * jitter, 0.8, 0.36, 'lowpass', 64, 0, 0.008, 'cavern', 'brown');
        this.noiseBurst(0.14, 1480 * jitter, 1.8, 0.24, 'bandpass', 440, 0, 0.002, 'sfx', 'white');
        this.tone(240 * jitter, 68, 0.12, 'square', 0.09, 0, 0.002, 'sfx', 620);
        this.noiseBurst(0.18, 2150 * jitter, 2.1, 0.16, 'bandpass', 680, 0.055, 0.004, 'cavern', 'pink');
        this.noiseBurst(0.22, 1120 * jitter, 1.7, 0.14, 'bandpass', 340, 0.12, 0.006, 'cavern', 'white');
        this.noiseBurst(0.32, 760 * jitter, 1.5, 0.11, 'bandpass', 220, 0.24, 0.01, 'cavern', 'pink');
        this.noiseBurst(0.42, 1800 * jitter, 1.4, 0.06, 'highpass', 900, 0.16, 0.04, 'cavern', 'pink');
        break;

      case 'rat_spit':
        // Wet acidic hiss/squelch launch
        this.tone(320 * jitter, 1120 * jitter, 0.07, 'sine', 0.09, 0, 0.006, 'sfx');
        this.tone(820 * jitter, 460 * jitter, 0.06, 'sine', 0.07, 0.028, 0.004, 'sfx');
        this.tone(440 * jitter, 190 * jitter, 0.08, 'sawtooth', 0.065, 0, 0.005, 'sfx', 980);
        this.noiseBurst(0.18, 2800 * jitter, 2.8, 0.15, 'bandpass', 4600 * jitter, 0, 0.012, 'sfx', 'white');
        this.noiseBurst(0.22, 3400 * jitter, 2.0, 0.11, 'highpass', 1600, 0.02, 0.01, 'sfx', 'pink');
        break;

      case 'guard_break':
        // Resonant shattering crack (breaking armored rat shell)
        this.noiseBurst(0.095, 2850 * jitter, 2.0, 0.24, 'bandpass', 820, 0, 0.002, 'sfx', 'white');
        this.tone(410 * jitter, 96, 0.09, 'square', 0.11, 0, 0.002, 'sfx', 1200);
        this.tone(1940 * jitter, 1120 * jitter, 0.08, 'triangle', 0.085, 0.018, 0.002, 'cavern');
        this.tone(2680 * jitter, 1620 * jitter, 0.09, 'triangle', 0.07, 0.042, 0.002, 'cavern');
        this.tone(1420 * jitter, 780 * jitter, 0.12, 'sine', 0.065, 0.075, 0.002, 'cavern');
        this.tone(146 * jitter, 42, 0.34, 'sine', 0.26, 0, 0.004, 'cavern');
        this.tone(523.25 * jitter, 493.88 * jitter, 0.42, 'sine', 0.1, 0, 0.004, 'cavern');
        this.tone(783.99 * jitter, 740 * jitter, 0.38, 'sine', 0.06, 0.004, 0.004, 'cavern');
        break;

      case 'stamina_low':
        // Subtle dull soft heartbeat/exhaustion double-thud
        this.tone(64, 36, 0.14, 'sine', 0.11, 0, 0.016, 'none');
        this.noiseBurst(0.11, 150, 0.9, 0.06, 'lowpass', 80, 0, 0.018, 'none', 'brown');
        this.tone(54, 32, 0.16, 'sine', 0.08, 0.21, 0.018, 'none');
        this.noiseBurst(0.12, 130, 0.9, 0.045, 'lowpass', 70, 0.21, 0.02, 'none', 'brown');
        break;

      case 'perfect_dodge':
        // Crisp glassy air-shimmer chime (dodging through attack with i-frames)
        this.noiseBurst(0.18, 2900 * jitter, 2.2, 0.1, 'highpass', 4800, 0, 0.01, 'cavern', 'white');
        this.noiseBurst(0.22, 1800 * jitter, 3.2, 0.08, 'bandpass', 3400, 0.008, 0.014, 'cavern', 'pink');
        if (this.sfxGain) {
          this.playChimeTone(ctx, this.sfxGain, 880.0, 0.52, 0.085, true, 0);
          this.playChimeTone(ctx, this.sfxGain, 1318.51, 0.58, 0.075, true, 0.032);
          this.playChimeTone(ctx, this.sfxGain, 1760.0, 0.68, 0.065, true, 0.068);
        }
        break;

      case 'ainshar_charge':
        // Dramatic sacred-blade tension swell (rising fifth chord hum)
        this.tone(146.83, 220.0, 0.78, 'sawtooth', 0.11, 0, 0.34, 'cavern', 680);
        this.tone(220.0, 329.63, 0.78, 'triangle', 0.12, 0, 0.34, 'cavern', 960);
        this.tone(293.66, 440.0, 0.76, 'sine', 0.095, 0.02, 0.32, 'cavern');
        this.tone(440.0, 659.25, 0.74, 'sine', 0.07, 0.04, 0.32, 'cavern');
        this.noiseBurst(0.72, 1100, 3.6, 0.085, 'bandpass', 3600, 0.02, 0.32, 'cavern', 'pink');
        if (this.sfxGain) {
          this.playChimeTone(ctx, this.sfxGain, 587.33, 0.65, 0.07, true, 0.42);
          this.playChimeTone(ctx, this.sfxGain, 880.0, 0.75, 0.06, true, 0.48);
        }
        break;

      case 'hit_crit':
        // Razor-sharp crunch + bright high ring transient
        this.noiseBurst(0.06, 3400 * jitter, 2.4, 0.22, 'highpass', 1800, 0, 0.001, 'sfx', 'white');
        this.noiseBurst(0.11, 960 * jitter, 1.3, 0.26, 'bandpass', 280, 0, 0.002, 'sfx', 'white');
        this.tone(240 * jitter, 58, 0.12, 'sawtooth', 0.15, 0, 0.002, 'sfx', 900);
        this.tone(145 * jitter, 40, 0.14, 'sine', 0.26, 0, 0.002, 'sfx');
        this.tone(1760 * jitter, 1180 * jitter, 0.08, 'triangle', 0.08, 0, 0.001, 'sfx');
        this.tone(2349 * jitter, 2260 * jitter, 0.32, 'sine', 0.095, 0, 0.001, 'cavern');
        this.tone(3520 * jitter, 3420 * jitter, 0.26, 'sine', 0.06, 0.002, 0.001, 'cavern');
        break;

      case 'interact_chime':
        // Subtle warm wooden/brass click-chime
        this.noiseBurst(0.028, 1180 * jitter, 3.2, 0.085, 'bandpass', 640 * jitter, 0, 0.002, 'sfx', 'pink');
        this.tone(340 * jitter, 165 * jitter, 0.036, 'triangle', 0.08, 0, 0.002, 'none');
        this.tone(587.33, 580, 0.28, 'sine', 0.065, 0.008, 0.004, 'sfx');
        this.tone(880, 868, 0.22, 'sine', 0.035, 0.016, 0.004, 'cavern');
        break;
    }
  }
}

export const soundEngine = new SoundEngine();
