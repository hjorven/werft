// Ton: alles per Web Audio erzeugt (03-design.md Abschnitt 6). Keine Tondateien.
// Ohne AudioContext (Node, alte Browser) bleibt alles still und wirft nie.

export type Sound =
  | 'hammer' | 'hammerSoft' | 'figureHammer' | 'saw' | 'pluck' | 'bell' | 'bellSmall' | 'splash' | 'coins'
  | 'wind' | 'gull' | 'foghorn' | 'quill' | 'glass' | 'chord' | 'fanfare' | 'paper' | 'creak' | 'bottle';

export interface AudioApi {
  /** im click/touchend-Handler aufrufen: erzeugt bzw. resumed den AudioContext (iOS) */
  unlock(): void;
  play(s: Sound, o?: { pitch?: number; gain?: number }): void;
  /** Figuren-Hammer auf dem Sechzehntel-Raster bei 100 BPM (150 ms); gibt Verzoegerung in ms zurueck */
  playOnGrid(s: Sound): number;
  setVolumes(v: { master: number; fx: number; ambience: number }): void;
  setEnabled(on: boolean): void;
  setRhythmic(on: boolean): void;
  setAmbience(o: { on: boolean; coast: string; winter?: boolean }): void;
  suspend(): void;
  resume(): void;
  readonly ready: boolean;
}

const GRID = 0.15; // Sechzehntel bei 100 BPM
const PENTA = [0, 2, 5, 7, 9]; // D E G A H relativ zu D
const D4 = 293.66;
const HAMMER_MAX_PER_S = 12;

type Ctx = AudioContext;

export function createAudio(): AudioApi {
  let ctx: Ctx | null = null;
  let master: GainNode | null = null, fx: GainNode | null = null, amb: GainNode | null = null;
  let noise: AudioBuffer | null = null, pink: AudioBuffer | null = null;
  let enabled = true, rhythmic = true;
  const vol = { master: 0.6, fx: 0.6, ambience: 0.6 };
  let hammerTimes: number[] = [];
  let pluckStep = 0, lastPluck = -10;
  let ambState = { on: false, coast: 'home', winter: false };
  let ambNodes: { src: AudioBufferSourceNode; gain: GainNode; lfo: OscillatorNode; lfoGain: GainNode } | null = null;
  let userSuspended = false;
  let hidden = false;

  const AC: (typeof AudioContext) | undefined = typeof window !== 'undefined'
    ? (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
    : undefined;

  function applyVolumes(): void {
    if (!ctx || !master || !fx || !amb) return;
    const t = ctx.currentTime;
    master.gain.setTargetAtTime(enabled ? vol.master : 0, t, 0.02);
    fx.gain.setTargetAtTime(vol.fx, t, 0.02);
    amb.gain.setTargetAtTime(vol.ambience, t, 0.05);
  }

  function makeNoise(c: Ctx): void {
    const len = Math.floor(c.sampleRate * 2);
    noise = c.createBuffer(1, len, c.sampleRate);
    const d = noise.getChannelData(0);
    let seed = 12345;
    const r = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296) * 2 - 1;
    for (let i = 0; i < len; i++) d[i] = r();
    // rosa Rauschen (Paul Kellet, vereinfacht), 4 s Schleife
    const plen = Math.floor(c.sampleRate * 4);
    pink = c.createBuffer(1, plen, c.sampleRate);
    const p = pink.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < plen; i++) {
      const w = r();
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      p[i] = (b0 + b1 + b2 + w * 0.1848) * 0.11;
    }
    // Uebergang glaetten
    const f = Math.floor(c.sampleRate * 0.05);
    for (let i = 0; i < f; i++) { const a = i / f; p[i] = p[i] * a + p[plen - f + i] * (1 - a); }
  }

  function ensure(): Ctx | null {
    if (ctx) return ctx;
    if (!AC) return null;
    try {
      ctx = new AC();
    } catch {
      ctx = null;
      return null;
    }
    master = ctx.createGain();
    fx = ctx.createGain();
    amb = ctx.createGain();
    fx.connect(master);
    amb.connect(master);
    master.connect(ctx.destination);
    makeNoise(ctx);
    applyVolumes();
    ctx.addEventListener?.('statechange', () => {
      // iOS: 'interrupted' (Anruf, Siri) -> bei naechster Gelegenheit fortsetzen
      if (ctx && (ctx.state as string) === 'interrupted' && !userSuspended && !hidden) ctx.resume().catch(() => {});
    });
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        hidden = document.visibilityState === 'hidden';
        if (!ctx) return;
        if (hidden) ctx.suspend().catch(() => {});
        else if (!userSuspended) ctx.resume().catch(() => {});
      });
    }
    if (ambState.on) startAmbience();
    return ctx;
  }

  function live(): Ctx | null {
    if (!ctx || !enabled || ctx.state !== 'running' || !fx || !noise) return null;
    return ctx;
  }

  // ---------- Bausteine ----------
  function env(c: Ctx, g: GainNode, t: number, a: number, peak: number, d: number): void {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    void c;
  }

  function noiseBurst(c: Ctx, t: number, o: { type: BiquadFilterType; f: number; q?: number; a?: number; d: number; gain: number; f2?: number; dest?: AudioNode; rate?: number }): void {
    const src = c.createBufferSource();
    src.buffer = noise;
    src.playbackRate.value = o.rate ?? 1;
    const bf = c.createBiquadFilter();
    bf.type = o.type;
    bf.frequency.setValueAtTime(o.f, t);
    if (o.f2 !== undefined) bf.frequency.exponentialRampToValueAtTime(Math.max(20, o.f2), t + (o.a ?? 0.002) + o.d);
    bf.Q.value = o.q ?? 1;
    const g = c.createGain();
    env(c, g, t, o.a ?? 0.002, o.gain, o.d);
    src.connect(bf).connect(g).connect(o.dest ?? fx!);
    const off = Math.random() * 1.5;
    src.start(t, off, (o.a ?? 0.002) + o.d + 0.05);
  }

  function tone(c: Ctx, t: number, o: { type: OscillatorType; f: number; f2?: number; a?: number; d: number; gain: number; dest?: AudioNode }): void {
    const osc = c.createOscillator();
    osc.type = o.type;
    osc.frequency.setValueAtTime(o.f, t);
    if (o.f2 !== undefined) osc.frequency.exponentialRampToValueAtTime(o.f2, t + (o.a ?? 0.005) + o.d);
    const g = c.createGain();
    env(c, g, t, o.a ?? 0.005, o.gain, o.d);
    osc.connect(g).connect(o.dest ?? fx!);
    osc.start(t);
    osc.stop(t + (o.a ?? 0.005) + o.d + 0.05);
  }

  function semis(n: number): number { return 2 ** (n / 12); }

  function hammer(c: Ctx, t: number, level: number, pitch: number): void {
    const v = Math.floor(Math.random() * 6); // 6 Varianten
    const p = semis((Math.random() * 6 - 3) + pitch);
    const f = (900 + v * 100) * p;
    noiseBurst(c, t, { type: 'bandpass', f, q: 2.5 + v * 0.3, d: 0.06 + v * 0.008, gain: 0.55 * level });
    tone(c, t, { type: 'sine', f: (180 + v * 22) * p, f2: (120 + v * 15) * p, a: 0.001, d: 0.07, gain: 0.35 * level });
  }

  function hammerAllowed(c: Ctx): boolean {
    const now = c.currentTime;
    hammerTimes = hammerTimes.filter((x) => now - x < 1);
    if (hammerTimes.length >= HAMMER_MAX_PER_S) return false;
    hammerTimes.push(now);
    return true;
  }

  function bell(c: Ctx, t: number, base: number, level: number, dur: number): void {
    for (const [ratio, g] of [[1, 1], [2.76, 0.5], [5.4, 0.25], [8.93, 0.12]] as const) {
      tone(c, t, { type: 'sine', f: base * ratio, a: 0.003, d: dur / ratio ** 0.3, gain: 0.22 * g * level });
    }
  }

  function render(c: Ctx, s: Sound, t: number, pitch: number, gain: number): void {
    switch (s) {
      case 'hammer':
        hammer(c, t, gain, pitch);
        hammer(c, t + 0.12, gain * 0.8, pitch); // zwei Schlaege
        break;
      case 'hammerSoft':
        hammer(c, t, 0.5 * gain, pitch);
        break;
      case 'figureHammer':
        hammer(c, t, 0.3 * gain, pitch - 2);
        break;
      case 'saw': {
        for (let i = 0; i < 4; i++) noiseBurst(c, t + i * 0.15, { type: 'bandpass', f: i % 2 ? 2600 : 1900, q: 3, a: 0.05, d: 0.1, gain: 0.12 * gain });
        break;
      }
      case 'pluck': {
        const now = c.currentTime;
        pluckStep = now - lastPluck < 2 ? Math.min(pluckStep + 1, 9) : 0;
        lastPluck = now;
        const n = PENTA[pluckStep % 5] + 12 * Math.floor(pluckStep / 5);
        tone(c, t, { type: 'triangle', f: D4 * semis(n + pitch), a: 0.003, d: 0.35, gain: 0.35 * gain });
        break;
      }
      case 'bell':
        bell(c, t, 392 * semis(pitch), gain, 2.5);
        break;
      case 'bellSmall':
        bell(c, t, 784 * semis(pitch), 0.5 * gain, 1.2);
        break;
      case 'splash':
        noiseBurst(c, t, { type: 'lowpass', f: 3500, f2: 200, a: 0.01, d: 0.5, gain: 0.6 * gain });
        noiseBurst(c, t + 0.05, { type: 'bandpass', f: 1200, f2: 300, q: 0.7, a: 0.02, d: 0.35, gain: 0.25 * gain });
        break;
      case 'coins': {
        const n = 3 + Math.floor(Math.random() * 6);
        for (let i = 0; i < n; i++) {
          tone(c, t + i * 0.045 + Math.random() * 0.03, { type: 'sine', f: 2400 + Math.random() * 1600, a: 0.001, d: 0.09, gain: 0.08 * gain });
        }
        break;
      }
      case 'wind':
        noiseBurst(c, t, { type: 'bandpass', f: 400, f2: 1800, q: 1.2, a: 0.15, d: 0.4, gain: 0.08 * gain });
        break;
      case 'gull': {
        const osc = c.createOscillator();
        const mod = c.createOscillator();
        const mg = c.createGain();
        const g = c.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(1500, t);
        osc.frequency.exponentialRampToValueAtTime(900, t + 0.35);
        mod.frequency.value = 38;
        mg.gain.value = 180;
        mod.connect(mg).connect(osc.frequency);
        env(c, g, t, 0.03, 0.05 * gain, 0.35);
        osc.connect(g).connect(fx!);
        osc.start(t); mod.start(t);
        osc.stop(t + 0.45); mod.stop(t + 0.45);
        break;
      }
      case 'foghorn': {
        const osc = c.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = 82 * semis(pitch);
        const lp = c.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 380;
        const g = c.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.18 * gain, t + 0.25);
        g.gain.setValueAtTime(0.18 * gain, t + 1.6);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 2);
        osc.connect(lp).connect(g).connect(fx!);
        osc.start(t); osc.stop(t + 2.05);
        break;
      }
      case 'quill':
        for (let i = 0; i < 6; i++) noiseBurst(c, t + i * 0.22 + Math.random() * 0.05, { type: 'highpass', f: 4500, q: 0.8, a: 0.01, d: 0.12, gain: 0.07 * gain });
        break;
      case 'glass':
        for (let i = 0; i < 5; i++) tone(c, t + i * 0.012, { type: 'sine', f: 2800 + Math.random() * 2600, a: 0.001, d: 0.25 + Math.random() * 0.2, gain: 0.07 * gain });
        noiseBurst(c, t, { type: 'highpass', f: 3000, a: 0.001, d: 0.12, gain: 0.2 * gain });
        break;
      case 'chord':
        for (const n of [0, 4, 7, 12]) tone(c, t + 0.08, { type: 'triangle', f: D4 * semis(n + pitch), a: 0.02, d: 0.9, gain: 0.09 * gain });
        break;
      case 'fanfare':
        [0, 4, 7].forEach((n, i) => tone(c, t + i * 0.13, { type: 'triangle', f: D4 * 2 * semis(n + pitch), a: 0.01, d: i === 2 ? 0.5 : 0.15, gain: 0.16 * gain }));
        break;
      case 'paper':
        for (let i = 0; i < 5; i++) noiseBurst(c, t + i * 0.09 + Math.random() * 0.04, { type: 'bandpass', f: 3000 + Math.random() * 3000, q: 0.6, a: 0.005, d: 0.07, gain: 0.08 * gain });
        break;
      case 'creak': {
        const osc = c.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(70 * semis(pitch), t);
        osc.frequency.linearRampToValueAtTime(55 * semis(pitch), t + 0.6);
        const bp = c.createBiquadFilter();
        bp.type = 'bandpass'; bp.frequency.value = 600; bp.Q.value = 4;
        const g = c.createGain();
        env(c, g, t, 0.08, 0.12 * gain, 0.55);
        osc.connect(bp).connect(g).connect(fx!);
        osc.start(t); osc.stop(t + 0.7);
        break;
      }
      case 'bottle':
        tone(c, t, { type: 'sine', f: 420, f2: 760, a: 0.01, d: 0.12, gain: 0.07 * gain });
        tone(c, t + 0.16, { type: 'sine', f: 500, f2: 880, a: 0.01, d: 0.1, gain: 0.05 * gain });
        break;
    }
  }

  // ---------- Klangbild ----------
  function stopAmbience(): void {
    if (!ambNodes || !ctx) return;
    const n = ambNodes;
    ambNodes = null;
    const t = ctx.currentTime;
    n.gain.gain.setTargetAtTime(0, t, 0.4);
    try { n.src.stop(t + 2); n.lfo.stop(t + 2); } catch { /* schon gestoppt */ }
  }

  function startAmbience(): void {
    if (!ctx || !pink || !amb || ambNodes) return;
    const c = ctx;
    const src = c.createBufferSource();
    src.buffer = pink;
    src.loop = true;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = ambState.coast === 'fjord' ? 500 : ambState.coast === 'ice' ? 900 : 650;
    const gain = c.createGain();
    const base = ambState.winter ? 0.14 : 0.1;
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(base, c.currentTime, 1);
    // langsame Schwankung 8 bis 12 s
    const lfo = c.createOscillator();
    lfo.frequency.value = 1 / (8 + Math.random() * 4);
    const lfoGain = c.createGain();
    lfoGain.gain.value = base * 0.5;
    lfo.connect(lfoGain).connect(gain.gain);
    src.connect(lp).connect(gain).connect(amb);
    src.start();
    lfo.start();
    ambNodes = { src, gain, lfo, lfoGain };
  }

  const api: AudioApi = {
    get ready() { return !!ctx && ctx.state === 'running'; },
    unlock() {
      const c = ensure();
      if (!c) return;
      try {
        const nav = navigator as unknown as { audioSession?: { type: string } };
        if (nav.audioSession) nav.audioSession.type = 'ambient';
      } catch { /* nicht unterstuetzt */ }
      if (c.state !== 'running' && !userSuspended) c.resume().catch(() => {});
      // stiller Puffer (iOS braucht einen Klang im Handler)
      try {
        const b = c.createBuffer(1, 1, c.sampleRate);
        const s = c.createBufferSource();
        s.buffer = b; s.connect(c.destination); s.start(0);
      } catch { /* egal */ }
    },
    play(s, o = {}) {
      const c = live();
      if (!c) return;
      if ((s === 'hammer' || s === 'hammerSoft' || s === 'figureHammer') && !hammerAllowed(c)) return;
      try { render(c, s, c.currentTime + 0.005, o.pitch ?? 0, o.gain ?? 1); } catch { /* still */ }
    },
    playOnGrid(s) {
      const c = live();
      if (!c) return 0;
      let t = c.currentTime + 0.005;
      if (rhythmic) t = Math.ceil(t / GRID) * GRID;
      if ((s === 'hammer' || s === 'hammerSoft' || s === 'figureHammer') && !hammerAllowed(c)) return Math.max(0, (t - c.currentTime) * 1000);
      try { render(c, s, t, 0, 1); } catch { /* still */ }
      return Math.max(0, (t - c.currentTime) * 1000);
    },
    setVolumes(v) {
      vol.master = clamp01(v.master); vol.fx = clamp01(v.fx); vol.ambience = clamp01(v.ambience);
      applyVolumes();
    },
    setEnabled(on) { enabled = on; applyVolumes(); },
    setRhythmic(on) { rhythmic = on; },
    setAmbience(o) {
      const changed = o.coast !== ambState.coast || !!o.winter !== ambState.winter;
      ambState = { on: o.on, coast: o.coast, winter: !!o.winter };
      if (!ctx) return;
      if (!o.on) { stopAmbience(); return; }
      if (changed) stopAmbience();
      startAmbience();
    },
    suspend() { userSuspended = true; ctx?.suspend().catch(() => {}); },
    resume() { userSuspended = false; if (!hidden) ctx?.resume().catch(() => {}); },
  };
  return api;
}

function clamp01(x: number): number {
  return Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0;
}
