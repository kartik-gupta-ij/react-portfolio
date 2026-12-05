import { useEffect, useState } from 'react';
import { ASSET_LABELS, loaded, onLoaded, type AssetKey } from '../scene/state';

const KEYS = Object.keys(ASSET_LABELS) as AssetKey[];
/** Never leave a visitor on the loading screen: show the page after this even if something is slow. */
const MAX_WAIT_MS = 20_000;

export function useAssetsReady() {
  const [ready, setReady] = useState(() => KEYS.every((k) => loaded[k]));
  useEffect(() => {
    const check = () => KEYS.every((k) => loaded[k]) && setReady(true);
    const off = onLoaded(check);
    check();
    const timer = window.setTimeout(() => setReady(true), MAX_WAIT_MS);
    return () => {
      off();
      window.clearTimeout(timer);
    };
  }, []);
  return ready;
}

/** Full-screen loading screen: progress across the real assets, then a fade into the scene. */
export function Loader({ ready }: { ready: boolean }) {
  const [, force] = useState(0);
  const [gone, setGone] = useState(false);
  useEffect(() => onLoaded(() => force((n) => n + 1)), []);
  useEffect(() => {
    if (!ready) return;
    const t = window.setTimeout(() => setGone(true), 900); // after the fade
    return () => window.clearTimeout(t);
  }, [ready]);
  if (gone) return null;

  const done = KEYS.filter((k) => loaded[k]).length;
  const next = KEYS.find((k) => !loaded[k]);
  const pct = Math.round((done / KEYS.length) * 100);
  return (
    <div className={`loader ${ready ? 'out' : ''}`} role="status" aria-live="polite" aria-label={ready ? 'Loaded' : `Loading ${pct}%`}>
      <div className="loader-inner">
        <svg aria-hidden="true" width="56" height="56" viewBox="0 0 32 32" className="loader-mark">
          <path d="M5 24 L16 7 L27 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" />
          <path d="M11 18 L16 15 L21 18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" opacity=".55" />
        </svg>
        <p className="loader-name">kartik gupta</p>
        <div className="loader-bar" aria-hidden="true">
          <span style={{ transform: `scaleX(${done / KEYS.length})` }} />
        </div>
        <p className="loader-step">{ready ? 'Ready' : next ? `${ASSET_LABELS[next]}…` : 'Almost there…'}</p>
      </div>
    </div>
  );
}
