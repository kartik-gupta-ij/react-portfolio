import { ski, debug } from '../scene/state';

/**
 * Sound, synthesised with the Web Audio API (no audio files):
 *
 * - Snow hitting the lens: a soft low thud (the packed clump's mass), a short burst
 *   of band-passed noise (the clump breaking up), and a few high, quick ticks (ice
 *   crystals striking glass). Panned to where it landed on screen.
 * - Carving: the hiss of edges cutting snow, from filtered noise whose loudness and
 *   brightness follow how hard the skis are biting (speed × edge angle).
 *
 * Browsers only allow audio after a click, so this starts off and is switched on by
 * the visitor with the Sound button.
 */
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;
let raf = 0;
type Layer = { gain: GainNode; filter: BiquadFilterNode };
let carve: Layer | null = null; // edges cutting snow
let wind: Layer | null = null; // air rushing past at speed
let dust: Layer | null = null; // powder spray settling
let pan: StereoPannerNode | null = null;
export const sound = { enabled: false, impacts: 0 };

function noiseBuffer(c: AudioContext) {
  const b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
  const d = b.getChannelData(0);
  // pink-ish noise: snow sounds softer than white noise
  let last = 0;
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1;
    last = (last + 0.04 * w) / 1.04;
    d[i] = last * 3.5 + w * 0.12;
  }
  return b;
}

function layer(c: AudioContext, type: BiquadFilterType, freq: number, q: number, dest: AudioNode): Layer {
  const src = c.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  src.playbackRate.value = 0.9 + Math.random() * 0.2;
  const filter = c.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = freq;
  filter.Q.value = q;
  const gain = c.createGain();
  gain.gain.value = 0;
  src.connect(filter).connect(gain).connect(dest);
  src.start(0, Math.random() * 1.5);
  return { gain, filter };
}

export async function setSound(on: boolean) {
  sound.enabled = on;
  if (on) {
    if (!ctx) {
      ctx = new AudioContext();
      noise = noiseBuffer(ctx);
      master = ctx.createGain();
      master.gain.value = 0.7;
      master.connect(ctx.destination);
      pan = ctx.createStereoPanner();
      pan.connect(master);
      carve = layer(ctx, 'bandpass', 1400, 0.8, pan);
      dust = layer(ctx, 'highpass', 4500, 0.5, pan);
      wind = layer(ctx, 'lowpass', 500, 0.4, master);
    }
    await ctx.resume();
    debug.soundState = ctx.state;
    const tick = () => {
      if (!ctx || !carve || !wind || !dust || !pan) return;
      const now = ctx.currentTime;
      const on = sound.enabled ? 1 : 0;
      // Everything follows the skier: edge bite drives the carve hiss and its
      // brightness, ground speed drives the wind, and the amount of powder thrown
      // (bite x speed) drives the fine dusty swish. The carve sits on the side
      // the skis are tipped towards.
      const bite = ski.carve * on;
      const speed = Math.min(1, ski.speed / 25) * on;
      const powder = bite * speed;
      carve.gain.gain.setTargetAtTime(bite * 0.2, now, 0.06);
      carve.filter.frequency.setTargetAtTime(800 + bite * 2400 + speed * 600, now, 0.08);
      wind.gain.gain.setTargetAtTime(speed * 0.12, now, 0.25);
      wind.filter.frequency.setTargetAtTime(300 + speed * 900, now, 0.3);
      dust.gain.gain.setTargetAtTime(powder * 0.1, now, 0.15);
      pan.pan.setTargetAtTime(Math.max(-0.6, Math.min(0.6, -ski.lean * 0.8)), now, 0.1);
      debug.soundLevels = { carve: bite * 0.2, wind: speed * 0.12, dust: powder * 0.1 };
      raf = requestAnimationFrame(tick);
    };
    cancelAnimationFrame(raf);
    tick();
  } else if (ctx) {
    for (const l of [carve, wind, dust]) l?.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
    cancelAnimationFrame(raf);
    await ctx.suspend();
    debug.soundState = 'off';
  }
}

/** Snow striking the lens. size 0..1, pan -1 (left) .. 1 (right). */
export function snowImpact(size: number, pan: number) {
  if (!sound.enabled || !ctx || !master || !noise) return;
  sound.impacts++;
  debug.soundImpacts++;
  const t = ctx.currentTime;
  const out = ctx.createStereoPanner();
  out.pan.value = Math.max(-1, Math.min(1, pan));
  out.connect(master);

  // 1. thud: the clump's mass hitting the glass
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(140 + Math.random() * 40, t);
  osc.frequency.exponentialRampToValueAtTime(55, t + 0.12);
  const og = ctx.createGain();
  og.gain.setValueAtTime(0.0001, t);
  og.gain.exponentialRampToValueAtTime(0.35 * (0.5 + size), t + 0.008);
  og.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
  osc.connect(og).connect(out);
  osc.start(t);
  osc.stop(t + 0.2);

  // 2. crunch: the clump breaking up
  const n = ctx.createBufferSource();
  n.buffer = noise;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1800 + Math.random() * 1200;
  bp.Q.value = 0.9;
  const ng = ctx.createGain();
  ng.gain.setValueAtTime(0.0001, t);
  ng.gain.exponentialRampToValueAtTime(0.5 * (0.4 + size), t + 0.005);
  ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.09 + size * 0.12);
  n.connect(bp).connect(ng).connect(out);
  n.start(t, Math.random() * 1.5);
  n.stop(t + 0.3);

  // 3. ice crystals ticking on glass
  const ticks = 3 + Math.floor(Math.random() * 5);
  for (let i = 0; i < ticks; i++) {
    const at = t + 0.01 + Math.random() * 0.12;
    const s = ctx.createBufferSource();
    s.buffer = noise;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 5000 + Math.random() * 4000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.12 + Math.random() * 0.1, at + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.025);
    s.connect(hp).connect(g).connect(out);
    s.start(at, Math.random() * 1.5);
    s.stop(at + 0.05);
  }
}
