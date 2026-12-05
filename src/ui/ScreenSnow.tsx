import { useEffect, useRef } from 'react';
import { ski, debug, lens } from '../scene/state';
import { snowImpact } from './sound';

/**
 * Snow thrown onto the camera lens, modelled on what snow does on cold glass:
 *
 * 1. Impact: a packed clump flattens into an irregular, crystalline core, and fine
 *    spatter streaks radiate out along the direction it was travelling.
 * 2. Adhesion: it sticks (cohesion plus a thin melt layer), opaque white with
 *    translucent, faintly blue edges where light passes through the ice.
 * 3. Melting: the core shrinks; its edge turns to clear water beads.
 * 4. Sliding: a bead stays pinned (contact-angle hysteresis) until it has gathered
 *    enough water for gravity to win, then slips down in jerks, merges with beads it
 *    touches, and leaves a thin wet trail that evaporates.
 */

type Spatter = { x: number; y: number; len: number; w: number; ang: number; a: number };
type Core = { x: number; y: number; size: number; rot: number; sprite: HTMLCanvasElement; age: number; life: number; shed: number };
type Bead = { x: number; y: number; r: number; vy: number; pinned: number; trail: { x: number; y: number; t: number }[]; wander: number };
type Splat = { core: Core; spatter: Spatter[]; age: number };

const MAX_SPLATS = 30;
const THREE_CLAMP = (v: number) => Math.min(1, Math.max(0, v));
const MAX_BEADS = 140;

/** Irregular packed-snow sprites, generated once: overlapping grains, crystal glints, soft translucent rim. */
function makeCoreSprites(n: number, px: number) {
  const out: HTMLCanvasElement[] = [];
  for (let k = 0; k < n; k++) {
    const c = document.createElement('canvas');
    c.width = c.height = px;
    const g = c.getContext('2d')!;
    const R = px / 2;
    // outer translucent ice rim
    for (let i = 0; i < 70; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.pow(Math.random(), 0.7) * R * 0.78;
      const r = R * (0.06 + Math.random() * 0.12);
      const grad = g.createRadialGradient(R + Math.cos(a) * d, R + Math.sin(a) * d, 0, R + Math.cos(a) * d, R + Math.sin(a) * d, r);
      grad.addColorStop(0, 'rgba(235,243,255,0.55)');
      grad.addColorStop(1, 'rgba(200,220,245,0)');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(R + Math.cos(a) * d, R + Math.sin(a) * d, r, 0, Math.PI * 2);
      g.fill();
    }
    // dense packed core of grains
    for (let i = 0; i < 260; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.pow(Math.random(), 1.4) * R * 0.55;
      const r = R * (0.015 + Math.random() * 0.06);
      g.fillStyle = `rgba(255,255,255,${0.55 + Math.random() * 0.45})`;
      g.beginPath();
      g.ellipse(R + Math.cos(a) * d, R + Math.sin(a) * d, r, r * (0.5 + Math.random() * 0.6), Math.random() * Math.PI, 0, Math.PI * 2);
      g.fill();
    }
    // faint grey-blue shading in the gaps between grains
    g.globalCompositeOperation = 'source-atop';
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.random() * R * 0.6;
      g.fillStyle = 'rgba(150,170,200,0.12)';
      g.beginPath();
      g.arc(R + Math.cos(a) * d, R + Math.sin(a) * d, R * (0.02 + Math.random() * 0.05), 0, Math.PI * 2);
      g.fill();
    }
    // tiny crystal glints
    g.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 30; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.random() * R * 0.6;
      g.fillStyle = 'rgba(255,255,255,1)';
      g.fillRect(R + Math.cos(a) * d, R + Math.sin(a) * d, 1.2, 1.2);
    }
    out.push(c);
  }
  return out;
}

export function ScreenSnow({ active }: { active: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !active) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let dpr = 1;
    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(canvas.clientWidth * dpr);
      canvas.height = Math.floor(canvas.clientHeight * dpr);
    };
    resize();
    window.addEventListener('resize', resize);

    const sprites = makeCoreSprites(6, 192);
    const splats: Splat[] = [];
    const beads: Bead[] = [];
    let raf = 0;
    let last = performance.now();
    let cooldown = 0;
    let exposure = 0;
    let nextHit = 0.15;

    const addBead = (x: number, y: number, r: number) => {
      if (beads.length >= MAX_BEADS) beads.shift();
      beads.push({ x, y, r, vy: 0, pinned: 0.4 + Math.random() * 1.2, trail: [], wander: (Math.random() - 0.5) * 0.6 });
    };

    const spawn = () => {
      const w = canvas.width;
      const h = canvas.height;
      // A sprinkle of fine powder, not a thrown clump: a scatter of tiny crystals with
      // a few small clusters where grains piled up. It lands on the outside of the turn
      // and spreads in the direction it was travelling.
      const side = Math.sign(ski.lean) || (Math.random() < 0.5 ? -1 : 1);
      const x = w * (0.5 + side * (0.08 + Math.random() * 0.36));
      const y = h * (0.25 + Math.random() * 0.6);
      const dirAng = Math.atan2(y - h * 0.55, x - w * 0.5) + (Math.random() - 0.5) * 0.8;
      const spread = (60 + Math.random() * 120) * dpr;
      const clusters = 2 + Math.floor(Math.random() * 3);
      for (let k = 0; k < clusters; k++) {
        const a = dirAng + (Math.random() - 0.5) * 1.6;
        const d = Math.random() * spread * 0.5;
        const size = (14 + Math.random() * 30) * dpr;
        const spatter: Spatter[] = [];
        const n = 30 + Math.floor(Math.random() * 50);
        for (let i = 0; i < n; i++) {
          const aa = dirAng + (Math.random() - 0.5) * (Math.random() < 0.7 ? 1.4 : 4.5);
          const dd = Math.pow(Math.random(), 1.3) * spread;
          spatter.push({
            x: x + Math.cos(a) * d + Math.cos(aa) * dd,
            y: y + Math.sin(a) * d + Math.sin(aa) * dd,
            len: (0.6 + Math.random() * 3.5) * dpr,
            w: (0.7 + Math.random() * 1.6) * dpr,
            ang: aa,
            a: 0.55 + Math.random() * 0.45,
          });
        }
        const core: Core = {
          x: x + Math.cos(a) * d,
          y: y + Math.sin(a) * d,
          size,
          rot: Math.random() * Math.PI * 2,
          sprite: sprites[Math.floor(Math.random() * sprites.length)],
          age: 0,
          life: 5 + Math.random() * 3,
          shed: 0,
        };
        splats.push({ core, spatter, age: 0 });
        if (splats.length > MAX_SPLATS) splats.shift();
      }
      snowImpact(Math.min(1, spread / (180 * dpr)), (x / w) * 2 - 1);
      debug.splatsTotal++;
    };

    const drawBead = (b: Bead) => {
      const r = b.r;
      // water bead on glass: mostly clear, bright refracted highlight up-left,
      // darker meniscus rim at the bottom
      const body = ctx.createRadialGradient(b.x, b.y, r * 0.1, b.x, b.y, r);
      body.addColorStop(0, 'rgba(255,255,255,0.06)');
      body.addColorStop(0.7, 'rgba(200,215,240,0.22)');
      body.addColorStop(1, 'rgba(30,50,85,0.55)');
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.ellipse(b.x, b.y, r * 0.92, r, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.beginPath();
      ctx.ellipse(b.x - r * 0.32, b.y - r * 0.38, r * 0.22, r * 0.16, -0.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.25)';
      ctx.lineWidth = Math.max(0.6, r * 0.12);
      ctx.beginPath();
      ctx.arc(b.x, b.y, r * 0.86, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    };

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      cooldown -= dt;
      // Only hard, fast carves throw snow far enough to reach the camera.
      // Snow reaching the lens accumulates with sustained hard carving close to the
      // camera; once enough has been thrown, a clump lands. Gentle skiing throws none.
      const reach = THREE_CLAMP(1 - (ski.camDistance - 10) / 16);
      exposure += Math.pow(ski.carve, 1.5) * reach * dt;
      if (cooldown <= 0 && exposure > nextHit) {
        spawn();
        exposure = 0;
        nextHit = 0.12 + Math.random() * 0.25;
        cooldown = 0.35;
      }
      while (lens.forced > 0) {
        lens.forced--;
        spawn();
      }

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // Wet trails first, so beads sit on top of them: one smooth stroke per bead,
      // fading as the film of water left behind evaporates.
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const b of beads) {
        if (b.trail.length < 2) continue;
        const nowS = now / 1000;
        while (b.trail.length > 1 && nowS - b.trail[0].t > 4) b.trail.shift();
        const age = nowS - b.trail[Math.floor(b.trail.length / 2)].t;
        const fade = Math.max(0, 1 - age / 4);
        ctx.strokeStyle = `rgba(70,95,135,${0.14 * fade})`;
        ctx.lineWidth = b.r * 0.5;
        ctx.beginPath();
        ctx.moveTo(b.trail[0].x, b.trail[0].y);
        for (let i = 1; i < b.trail.length; i++) ctx.lineTo(b.trail[i].x, b.trail[i].y);
        ctx.stroke();
        ctx.strokeStyle = `rgba(255,255,255,${0.22 * fade})`;
        ctx.lineWidth = b.r * 0.18;
        ctx.stroke();
      }

      for (let s = splats.length - 1; s >= 0; s--) {
        const sp = splats[s];
        sp.age += dt;
        const c = sp.core;
        c.age += dt;
        const k = c.age / c.life;
        if (k >= 1) {
          splats.splice(s, 1);
          continue;
        }
        const melt = Math.max(0, (k - 0.35) / 0.65);
        // spatter: fine streaks, the first thing to melt into specks
        for (const p of sp.spatter) {
          const a = p.a * (1 - Math.min(1, melt * 1.6));
          if (a <= 0.02) continue;
          ctx.strokeStyle = `rgba(40,60,95,${a * 0.28})`;
          ctx.lineWidth = p.w * (1 - melt * 0.5) + 1.2 * dpr;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(p.x - Math.cos(p.ang) * p.len * 0.5, p.y - Math.sin(p.ang) * p.len * 0.5 + dpr);
          ctx.lineTo(p.x + Math.cos(p.ang) * p.len * 0.5, p.y + Math.sin(p.ang) * p.len * 0.5 + dpr);
          ctx.stroke();
          ctx.strokeStyle = `rgba(255,255,255,${a})`;
          ctx.lineWidth = p.w * (1 - melt * 0.5);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(p.x - Math.cos(p.ang) * p.len * 0.5, p.y - Math.sin(p.ang) * p.len * 0.5);
          ctx.lineTo(p.x + Math.cos(p.ang) * p.len * 0.5, p.y + Math.sin(p.ang) * p.len * 0.5);
          ctx.stroke();
        }
        // packed core: shrinks as it melts, shedding water beads from its lower edge
        const size = c.size * (1 - melt * 0.55);
        ctx.save();
        ctx.globalAlpha = 1 - Math.pow(melt, 1.6);
        // the glass behind packed snow is shadowed and slightly blurred: a soft dark
        // halo makes white snow readable against white slopes, as it is on a real lens
        ctx.shadowColor = 'rgba(25,45,80,0.45)';
        ctx.shadowBlur = 10 * dpr;
        ctx.shadowOffsetY = 2 * dpr;
        ctx.translate(c.x, c.y);
        ctx.rotate(c.rot);
        ctx.drawImage(c.sprite, -size / 2, -size / 2, size, size);
        ctx.restore();
        if (melt > 0) {
          c.shed += dt * (0.8 + c.size / (30 * dpr));
          while (c.shed >= 1) {
            c.shed -= 1;
            const a = Math.PI * (0.15 + Math.random() * 0.7); // lower half
            addBead(c.x + Math.cos(a) * size * 0.35, c.y + Math.sin(a) * size * 0.3, (1.2 + Math.random() * 2.4) * dpr);
          }
        }
      }

      // Beads: pinned until heavy enough, then stick-slip down the glass.
      const g = 260 * dpr; // px/s² scale for "gravity" on the lens
      for (let i = beads.length - 1; i >= 0; i--) {
        const b = beads[i];
        b.r -= dt * 0.08 * dpr; // slow evaporation
        if (b.r < 0.8 * dpr || b.y > canvas.height + 20) {
          beads.splice(i, 1);
          continue;
        }
        const heavy = b.r > 3.2 * dpr;
        if (b.pinned > 0) {
          b.pinned -= dt * (heavy ? 1.4 : 0.35);
          b.vy = 0;
        } else {
          b.vy = Math.min(b.vy + g * (b.r / (6 * dpr)) * dt, 120 * dpr);
          // friction spikes re-pin it briefly, giving the jerky run of real drops
          if (Math.random() < dt * 1.8) {
            b.pinned = 0.15 + Math.random() * 0.5;
            b.vy *= 0.2;
          }
          b.y += b.vy * dt;
          b.x += b.wander * b.vy * dt * 0.15;
          b.r -= dt * 0.15 * dpr; // leaves water behind in its trail
          b.trail.push({ x: b.x, y: b.y, t: now / 1000 });
          if (b.trail.length > 90) b.trail.shift();
        }
        // merge with a bead it runs into
        for (let j = i - 1; j >= Math.max(0, i - 25); j--) {
          const o = beads[j];
          const dx = o.x - b.x;
          const dy = o.y - b.y;
          if (dx * dx + dy * dy < (o.r + b.r) * (o.r + b.r) * 0.6) {
            b.r = Math.cbrt(b.r ** 3 + o.r ** 3); // volume is conserved
            b.trail = b.trail.concat(o.trail).slice(-90);
            beads.splice(j, 1);
            i--;
            break;
          }
        }
        drawBead(b);
      }

      debug.splats = splats.length + beads.length;
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [active]);

  return <canvas ref={ref} className="screen-snow" aria-hidden="true" />;
}
