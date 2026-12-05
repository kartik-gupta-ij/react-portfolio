import { useEffect, useRef } from 'react';
import { ski, debug } from '../scene/state';

type Drop = { x: number; y: number; r: number };
type Splat = { drops: Drop[]; age: number; life: number; slide: number; melt: number };

const MAX_SPLATS = 36;

/**
 * Snow that hits the camera lens during hard carves, sticks for a few seconds,
 * then melts and slides down the glass. Drawn on a cheap 2D canvas over the scene.
 */
export function ScreenSnow({ active }: { active: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !active) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const splats: Splat[] = [];
    let raf = 0;
    let last = performance.now();
    let cooldown = 0;
    let dpr = 1;

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(canvas.clientWidth * dpr);
      canvas.height = Math.floor(canvas.clientHeight * dpr);
    };
    resize();
    window.addEventListener('resize', resize);

    const spawn = () => {
      const w = canvas.width;
      const h = canvas.height;
      // Spray leaves the outside of the turn, so it lands on that side of the lens.
      const side = Math.sign(ski.lean) || (Math.random() < 0.5 ? -1 : 1);
      const cx = w * (0.5 + side * (0.12 + Math.random() * 0.33));
      const cy = h * (0.35 + Math.random() * 0.55);
      const spread = (14 + Math.random() * 46) * dpr;
      const n = 6 + Math.floor(Math.random() * 18);
      const drops: Drop[] = [];
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const d = Math.pow(Math.random(), 1.6) * spread;
        drops.push({ x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d * 0.8, r: (1.2 + Math.random() * (i === 0 ? 9 : 4.5)) * dpr });
      }
      splats.push({ drops, age: 0, life: 3.5 + Math.random() * 3, slide: (3 + Math.random() * 9) * dpr, melt: 0 });
      if (splats.length > MAX_SPLATS) splats.shift();
      debug.splatsTotal++;
    };

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      // Only hard, fast carves throw snow far enough to reach the camera.
      cooldown -= dt;
      const reach = Math.max(0, 1 - (ski.camDistance - 8) / 10);
      const chance = Math.pow(ski.carve, 2.2) * reach * 9 * dt;
      if (cooldown <= 0 && Math.random() < chance) {
        spawn();
        cooldown = 0.18;
      }

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (let s = splats.length - 1; s >= 0; s--) {
        const sp = splats[s];
        sp.age += dt;
        if (sp.age > sp.life) {
          splats.splice(s, 1);
          continue;
        }
        const k = sp.age / sp.life;
        // fresh snow is opaque white; as it melts it turns to clear water and runs down
        const melt = Math.max(0, (k - 0.35) / 0.65);
        const alpha = 1 - Math.pow(k, 3);
        for (const d of sp.drops) {
          d.y += sp.slide * melt * dt * (d.r / (4 * dpr));
          const r = d.r * (1 - melt * 0.35);
          const g = ctx.createRadialGradient(d.x - r * 0.3, d.y - r * 0.3, r * 0.1, d.x, d.y, r);
          g.addColorStop(0, `rgba(255,255,255,${0.95 * alpha * (1 - melt * 0.6)})`);
          g.addColorStop(0.7, `rgba(240,246,255,${0.75 * alpha * (1 - melt * 0.5)})`);
          g.addColorStop(1, `rgba(170,195,230,${0.35 * alpha})`);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.ellipse(d.x, d.y, r, r * (1 + melt * 0.5), 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      debug.splats = splats.length;
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [active]);

  return <canvas ref={ref} className="screen-snow" aria-hidden="true" />;
}
