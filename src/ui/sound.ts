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
let carveGain: GainNode | null = null;
let carveFilter: BiquadFilterNode | null = null;
let noise: AudioBuffer | null = null;
let raf = 0;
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

export async function setSound(on: boolean) {
  sound.enabled = on;
  if (on) {
    if (!ctx) {
      ctx = new AudioContext();
      noise = noiseBuffer(ctx);
      master = ctx.createGain();
      master.gain.value = 0.7;
      master.connect(ctx.destination);
      // continuous carve hiss
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      carveFilter = ctx.createBiquadFilter();
      carveFilter.type = 'bandpass';
      carveFilter.Q.value = 0.7;
      carveFilter.frequency.value = 1200;
      carveGain = ctx.createGain();
      carveGain.gain.value = 0;
      src.connect(carveFilter).connect(carveGain).connect(master);
      src.start();
    }
    await ctx.resume();
    debug.soundState = ctx.state;
    const tick = () => {
      if (!ctx || !carveGain || !carveFilter) return;
      const now = ctx.currentTime;
      const bite = sound.enabled ? ski.carve : 0;
      carveGain.gain.setTargetAtTime(bite * 0.22, now, 0.08);
      carveFilter.frequency.setTargetAtTime(700 + bite * 2600, now, 0.1);
      raf = requestAnimationFrame(tick);
    };
    cancelAnimationFrame(raf);
    tick();
  } else if (ctx) {
    carveGain?.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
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
