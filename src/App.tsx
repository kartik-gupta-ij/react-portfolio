import { Suspense, useEffect, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import Lenis from 'lenis';
import { Analytics } from '@vercel/analytics/react';
import { Run } from './scene/Run';
import { GATE_T, FINISH_T } from './scene/terrain';
import { scroll } from './scroll';
import { ScreenSnow } from './ui/ScreenSnow';
import { debug } from './scene/state';
import { setSound } from './ui/sound';
import { chapters, profile, projects, skills, stats } from './content';

/** Which overlay to show for a given run progress. */
function stageFor(t: number): { kind: 'intro' } | { kind: 'chapter'; index: number } | { kind: 'finish' } | { kind: 'none' } {
  if (t < 0.07) return { kind: 'intro' };
  if (t > FINISH_T - 0.06) return { kind: 'finish' };
  for (let i = 0; i < GATE_T.length; i++) {
    if (t > GATE_T[i] - 0.075 && t < GATE_T[i] + 0.04) return { kind: 'chapter', index: i };
  }
  return { kind: 'none' };
}

function useRunProgress(trackRef: React.RefObject<HTMLElement>) {
  const [t, setT] = useState(0);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const el = trackRef.current;
      if (el) {
        const rect = el.getBoundingClientRect();
        const total = el.offsetHeight - window.innerHeight;
        const p = Math.min(1, Math.max(0, -rect.top / total));
        scroll.target = p;
        setT((prev) => (Math.abs(prev - p) > 0.002 ? p : prev));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [trackRef]);
  return t;
}

/** Phones, small windows and low-core devices get fewer particles and no shadows. Re-checked on resize. */
function useLowPower() {
  const query = '(max-width: 760px), (max-height: 520px)';
  const weak = typeof navigator !== 'undefined' && (navigator.hardwareConcurrency ?? 8) <= 4;
  const [small, setSmall] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setSmall(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return small || weak;
}

/** True while the element is on screen; the 3D scene stops rendering when it isn't. */
function useInView(ref: React.RefObject<HTMLElement>) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { rootMargin: '100px' });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  return visible;
}

function SoundToggle() {
  const [on, setOn] = useState(false);
  return (
    <button
      type="button"
      className={`sound-toggle ${on ? 'on' : ''}`}
      aria-pressed={on}
      aria-label={on ? 'Turn sound off' : 'Turn sound on'}
      onClick={() => {
        const next = !on;
        setOn(next);
        void setSound(next);
      }}
    >
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M11 5 6 9H2v6h4l5 4V5z" />
        {on ? <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" /> : <path d="m22 9-6 6M16 9l6 6" />}
      </svg>
      <span>Sound</span>
    </button>
  );
}

function Nav() {
  return (
    <nav className="nav">
      <a href="#top" className="brand">kartik gupta</a>
      <div className="nav-links">
        <a href="#work">Work</a>
        <a href="#skills">Skills</a>
        <a href={profile.blog}>Blog</a>
        <a href="/Kartik_Gupta.pdf" target="_blank" rel="noreferrer" className="keep">Resume</a>
        <SoundToggle />
        <a href={`mailto:${profile.email}`} className="nav-cta">Contact</a>
      </div>
    </nav>
  );
}

function Overlay({ t, lap }: { t: number; lap: number }) {
  const stage = stageFor(t);
  return (
    <div className="overlay" aria-live="polite">
      <section className={`intro ${stage.kind === 'intro' ? 'show' : ''}`}>
        <p className="eyebrow">{profile.role} · {profile.company}</p>
        <h1>
          I ship AI into
          <br />
          <span className="serif">the real world.</span>
        </h1>
        <p className="lede">Scroll to ride the run: five gates, five chapters, from Google Summer of Code to production.</p>
        <div className="scroll-hint" aria-hidden="true">Scroll <span /></div>
      </section>

      {chapters.map((c, i) => (
        <article key={c.org} className={`card ${stage.kind === 'chapter' && stage.index === i ? 'show' : ''}`}>
          <div className="card-top"><span>Gate {i + 1} / {chapters.length}</span><span>{c.year}</span></div>
          <h2>{c.org}</h2>
          <p className="card-role">{c.title}</p>
          <p>{c.body}</p>
          <ul>{c.points.map((p) => <li key={p}>{p}</li>)}</ul>
        </article>
      ))}

      <section className={`finish ${stage.kind === 'finish' ? 'show' : ''}`}>
        <p className="eyebrow">Finish line · in production at Great American Insurance Group</p>
        <div className="stats">
          {stats.map((s) => (
            <div key={s.label} className="stat"><strong>{s.value}</strong><span>{s.label}</span></div>
          ))}
        </div>
      </section>

      <ol className="rail" aria-label="Run progress">
        {lap > 1 && <li className="lap">Lap {lap}</li>}
        {chapters.map((c, i) => (
          <li key={c.org} className={t >= GATE_T[i] - 0.075 ? 'passed' : ''}>
            <span className="dot" />
            <span className="rail-label">{c.org.split(' · ')[0]}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export default function App() {
  const trackRef = useRef<HTMLElement>(null);
  const t = useRunProgress(trackRef);
  const lowPower = useLowPower();
  const stageVisible = useInView(trackRef);
  const [reduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const [lap, setLap] = useState(1);
  const [whiteout, setWhiteout] = useState(0);
  const [rewinding, setRewinding] = useState(false);

  useEffect(() => {
    if (reduced) return;
    // Endless run: the page wraps from the bottom back to the top (and the other way),
    // so the run starts again as the next lap on the same layout. No new content is
    // created, so the page never grows or slows down.
    const lenis = new Lenis({ lerp: 0.12, infinite: true, syncTouch: true });
    let last = window.scrollY;
    let rewindTimer = 0;
    lenis.on('scroll', (l: Lenis) => {
      const jump = l.scroll - last;
      if (Math.abs(jump) > l.limit * 0.5) {
        // wrapped: through a snow whiteout into the next (or previous) lap
        setLap((n) => {
          const next = Math.max(1, n + (jump < 0 ? 1 : -1));
          debug.lap = next;
          return next;
        });
        setWhiteout((k) => k + 1);
      } else if (jump < -0.5) {
        // going back up the hill: rewind look while the visitor scrolls upward
        setRewinding(true);
        window.clearTimeout(rewindTimer);
        rewindTimer = window.setTimeout(() => setRewinding(false), 220);
      }
      last = l.scroll;
    });
    let raf = 0;
    const loop = (time: number) => {
      lenis.raf(time);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(rewindTimer);
      lenis.destroy();
    };
  }, [reduced]);

  return (
    <>
      <Nav />
      {whiteout > 0 && <div key={whiteout} className="whiteout" aria-hidden="true" />}
      <main id="top">
        <section ref={trackRef} className="track" aria-label="Career run">
          <div className={`stage ${rewinding ? 'rewinding' : ''}`}>
            <Canvas
              shadows
              frameloop={stageVisible ? 'always' : 'never'}
              dpr={lowPower ? [1, 1.5] : [1, 2]}
              gl={{ antialias: !lowPower, powerPreference: 'high-performance' }}
              camera={{ fov: 50, near: 0.1, far: 6000, position: [0, 8, 12] }}
            >
              <Suspense fallback={null}>
                <Run lowPower={lowPower} />
              </Suspense>
            </Canvas>
            <ScreenSnow active={stageVisible && !reduced} />
            <div className="rewind-overlay" aria-hidden="true"><span>◀◀ Rewind</span></div>
            <Overlay t={t} lap={lap} />
          </div>
        </section>

        <section id="work" className="section">
          <p className="eyebrow">Selected work</p>
          <h2 className="section-title">Deployments, debugging and open source</h2>
          <div className="grid">
            {projects.map((p) => (
              <article key={p.title} className="project">
                <span className="tag">{p.tag}</span>
                <h3>{p.link ? <a href={p.link} target="_blank" rel="noreferrer">{p.title} ↗</a> : p.title}</h3>
                <p>{p.body}</p>
                <div className="chips">{p.stack.map((s) => <span key={s}>{s}</span>)}</div>
              </article>
            ))}
          </div>
        </section>

        <section id="skills" className="section">
          <p className="eyebrow">Toolkit</p>
          <h2 className="section-title">What I work with</h2>
          <dl className="skills">
            {skills.map((s) => (
              <div key={s.group}><dt>{s.group}</dt><dd>{s.items}</dd></div>
            ))}
          </dl>
        </section>

        <section id="contact" className="section contact">
          <h2 className="section-title">Let&apos;s build something that holds up in the field.</h2>
          <div className="contact-links">
            <a className="btn" href={`mailto:${profile.email}`}>{profile.email}</a>
            <a className="btn ghost" href={profile.linkedin} target="_blank" rel="noreferrer">LinkedIn ↗</a>
            <a className="btn ghost" href={profile.github} target="_blank" rel="noreferrer">GitHub ↗</a>
            <a className="btn ghost" href="/Kartik_Gupta.pdf" target="_blank" rel="noreferrer">Resume (PDF)</a>
          </div>
          <p className="foot">{profile.name} · {profile.location}</p>
          <p className="credits">
            Skier: <a href="https://sketchfab.com/3d-models/skiing-lady-52aabb1e0773487b93a6e56d0f0b875b" target="_blank" rel="noreferrer">“Skiing Lady” by lancehuang526</a>,{' '}
            <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>. Terrain: Gulmarg elevation from{' '}
            <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noreferrer">AWS Terrain Tiles</a>. Snow textures and sky lighting:{' '}
            <a href="https://polyhaven.com" target="_blank" rel="noreferrer">Poly Haven</a> (CC0). Trees:{' '}
            <a href="https://github.com/dgreenheck/ez-tree" target="_blank" rel="noreferrer">EZ-Tree</a> (MIT).
          </p>
        </section>
      </main>
      {/* Vercel's analytics script only exists on Vercel; loading it locally 404s. */}
      {/\.vercel\.app$/.test(window.location.hostname) && <Analytics />}
    </>
  );
}
