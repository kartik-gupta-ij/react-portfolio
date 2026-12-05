import { test, expect, type Page } from '@playwright/test';
import { PNG } from 'pngjs';
import fs from 'node:fs';

/**
 * Realism pipeline. Rides the skier to sample points along the run and scores each
 * sample out of 100 on measurable criteria (see WEIGHTS). Writes a JSON report to
 * e2e/realism-report-<project>.json and fails if the average is below the target.
 *
 * Desktop takes 50 samples; phones take 12 each (they are slower to emulate).
 */
const TARGET = 95;
const step = (m: string) => process.env.REALISM_DEBUG && console.log(`[realism:step] ${m}`);
const WEIGHTS = {
  contact: 20, // ski soles on the snow (measured gap)
  snowWhite: 15, // snow pixels bright and nearly neutral
  trail: 10, // carve grooves visible behind the skier
  shadow: 10, // skier's shadow darkens the snow at her feet
  powder: 10, // powder dust in the air while carving
  stable: 10, // pose does not move while the page is still
  fps: 10, // at least 30 fps
  sound: 5, // sound layers follow the motion
  layout: 5, // card on screen, no sideways scroll
  errors: 5, // no console errors
} as const;
type Key = keyof typeof WEIGHTS;

type Dbg = {
  ski: { t: number; carve: number; speed: number };
  debug: {
    skiGap: number;
    skiGapWorst: number;
    sprayAlive: number;
    skierPhase: number;
    skierModel: string;
    skierScreen: { x: number; y: number };
    soundLevels: { carve: number; wind: number; dust: number };
  };
};
const read = (page: Page) => page.evaluate(() => JSON.parse(JSON.stringify(window.__ski)) as Dbg);

function lum(png: PNG, x: number, y: number) {
  const i = (png.width * Math.round(y) + Math.round(x)) << 2;
  const r = png.data[i] / 255;
  const g = png.data[i + 1] / 255;
  const b = png.data[i + 2] / 255;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  return { l: 0.2126 * r + 0.7152 * g + 0.0722 * b, sat: mx === 0 ? 0 : (mx - mn) / mx };
}
function regionStats(png: PNG, x0: number, y0: number, x1: number, y1: number, step = 3) {
  let n = 0, sl = 0, ss = 0, min = 1;
  for (let y = Math.max(0, y0); y < Math.min(png.height, y1); y += step)
    for (let x = Math.max(0, x0); x < Math.min(png.width, x1); x += step) {
      const p = lum(png, x, y);
      sl += p.l;
      ss += p.sat;
      if (p.l < min) min = p.l;
      n++;
    }
  return { mean: sl / Math.max(1, n), sat: ss / Math.max(1, n), min };
}

async function setRun(page: Page, t: number) {
  await page.evaluate((f) => {
    const tr = document.querySelector('.track') as HTMLElement;
    window.scrollTo(0, tr.offsetTop + (tr.offsetHeight - window.innerHeight) * f);
  }, t);
}
/** Ride smoothly from a bit uphill to t, like a visitor scrolling. */
async function rideTo(page: Page, t: number) {
  await page.evaluate(async (target) => {
    const tr = document.querySelector('.track') as HTMLElement;
    const total = tr.offsetHeight - window.innerHeight;
    const from = Math.max(0.05, target - 0.03);
    await new Promise<void>((res) => {
      const start = performance.now();
      const step = () => {
        const k = Math.min(1, (performance.now() - start) / 700);
        window.scrollTo(0, tr.offsetTop + total * (from + (target - from) * k));
        if (k < 1) requestAnimationFrame(step);
        else res();
      };
      step();
    });
  }, t);
}

test('realism score across the run', async ({ page }, info) => {
  test.setTimeout(15 * 60_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/');
  console.log('[realism] loaded');
  await page.waitForFunction(() => window.__ski?.debug && (window.__ski.debug as { skierModel: string }).skierModel === 'skiing-lady', null, { timeout: 40_000 });
  await page.waitForFunction(() => window.__ski?.loaded?.warm === true, null, { timeout: 40_000 });
  console.log('[realism] skier ready');
  await page.getByRole('button', { name: /turn sound on/i }).click();
  console.log('[realism] sound on');
  await page.waitForTimeout(1500);

  const samples = Number(process.env.REALISM_SAMPLES) || (info.project.name === 'desktop-chrome' ? 50 : 12);
  const vp = page.viewportSize()!;
  const results: { t: number; score: number; parts: Record<Key, number>; notes: Record<string, unknown> }[] = [];
  fs.mkdirSync('e2e/shots/realism', { recursive: true });

  for (let i = 0; i < samples; i++) {
    const t = 0.07 + (i / Math.max(1, samples - 1)) * 0.86;
    const parts = {} as Record<Key, number>;
    const notes: Record<string, unknown> = {};
    const errBefore = errors.length;
    step('setRun');
    await setRun(page, Math.max(0.05, t - 0.03));
    await page.waitForTimeout(250);
    await page.evaluate(() => ((window.__ski!.debug as { skiGapWorst: number }).skiGapWorst = 0));

    // --- while moving ---
    step('ride start');
    const ride = rideTo(page, t);
    await page.waitForTimeout(450);
    const moving = await read(page);
    step('read moving');
    await ride;
    step('ride done');
    parts.powder = moving.debug.sprayAlive > 60 || moving.ski.carve < 0.15 ? 1 : moving.debug.sprayAlive > 20 ? 0.5 : 0;
    parts.sound = moving.ski.speed > 1 ? (moving.debug.soundLevels.wind > 0.005 ? 1 : 0) : 1;
    notes.sprayAlive = moving.debug.sprayAlive;
    notes.carve = +moving.ski.carve.toFixed(2);

    // --- after settling ---
    await page.waitForTimeout(900);
    const a = await read(page);
    step('screenshot');
    const png = PNG.sync.read(await page.screenshot());
    step('decoded');
    const sx = png.width / vp.width;
    await page.waitForTimeout(600);
    const b = await read(page);
    parts.stable = Math.abs(b.debug.skierPhase - a.debug.skierPhase) < 1e-6 ? 1 : 0;
    // carve sound fades once the skier has stopped
    parts.sound *= b.debug.soundLevels.carve < 0.02 ? 1 : 0.5;

    const gap = Math.max(Math.abs(a.debug.skiGap), Math.abs(a.debug.skiGapWorst));
    parts.contact = gap <= 0.03 ? 1 : gap <= 0.06 ? 0.5 : 0;
    notes.gap = +gap.toFixed(3);

    // feet on screen, in screenshot pixels
    const fx = a.debug.skierScreen.x * png.width;
    const fy = a.debug.skierScreen.y * png.height;
    // snow: a patch beside the skier, clear of the card and the trees above the piste
    // open snow: the clearest of a few patches around the skier (one may hold a tree shadow)
    const snowPatch = [
      regionStats(png, fx - 260 * sx, fy + 40 * sx, fx - 120 * sx, fy + 160 * sx),
      regionStats(png, fx + 120 * sx, fy + 40 * sx, fx + 260 * sx, fy + 160 * sx),
      regionStats(png, fx - 300 * sx, fy + 180 * sx, fx - 140 * sx, fy + 300 * sx),
    ].sort((p, q) => q.mean - p.mean)[0];
    parts.snowWhite = snowPatch.mean >= 0.86 && snowPatch.sat <= 0.12 ? 1 : snowPatch.mean >= 0.8 ? 0.5 : 0;
    notes.snow = { l: +snowPatch.mean.toFixed(3), sat: +snowPatch.sat.toFixed(3) };
    // shadow: darkest snow right at the feet versus the plain snow beside
    const feet = regionStats(png, fx - 50 * sx, fy - 6 * sx, fx + 70 * sx, fy + 30 * sx, 2);
    parts.shadow = snowPatch.mean - feet.min > 0.12 ? 1 : snowPatch.mean - feet.min > 0.06 ? 0.5 : 0;
    // trail: a strip behind the skier (towards the camera) should contain darker grooves
    const trailStrip = regionStats(png, fx - 60 * sx, fy + 60 * sx, fx + 60 * sx, fy + 180 * sx, 2);
    parts.trail = snowPatch.mean - trailStrip.min > 0.06 ? 1 : snowPatch.mean - trailStrip.min > 0.03 ? 0.5 : 0;
    notes.trail = +(snowPatch.mean - trailStrip.min).toFixed(3);

    step('fps');
    const fps = await page.evaluate(
      () =>
        new Promise<number>((res) => {
          let n = 0;
          const s = performance.now();
          const f = () => (++n, performance.now() - s < 1000 ? requestAnimationFrame(f) : res(n));
          requestAnimationFrame(f);
        }),
    );
    parts.fps = fps >= 30 ? 1 : fps >= 24 ? 0.5 : 0;
    notes.fps = fps;

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    // boundingBox() waits for the element; between gates there is no card, so check first
    const card = (await page.locator('.card.show').count()) ? await page.locator('.card.show').first().boundingBox() : null;
    parts.layout = overflow <= 1 && (!card || (card.x >= 0 && card.x + card.width <= vp.width + 1 && card.y + card.height <= vp.height + 1)) ? 1 : 0;
    parts.errors = errors.length === errBefore ? 1 : 0;

    const score = (Object.keys(WEIGHTS) as Key[]).reduce((sum, k) => sum + WEIGHTS[k] * parts[k], 0);
    results.push({ t: +t.toFixed(3), score, parts, notes });
    console.log(`[realism] sample ${i} t=${t.toFixed(3)} score=${score}`);
    if (i % 10 === 0) fs.writeFileSync(`e2e/shots/realism/${info.project.name}-${String(i).padStart(2, '0')}.png`, PNG.sync.write(png));
  }

  const avg = results.reduce((s, r) => s + r.score, 0) / results.length;
  const perCriterion = Object.fromEntries((Object.keys(WEIGHTS) as Key[]).map((k) => [k, +(results.reduce((s, r) => s + r.parts[k], 0) / results.length).toFixed(3)]));
  const report = { project: info.project.name, samples: results.length, average: +avg.toFixed(1), min: Math.min(...results.map((r) => r.score)), perCriterion, results };
  fs.writeFileSync(`e2e/realism-report-${info.project.name}.json`, JSON.stringify(report, null, 2));
  console.log(`[realism] ${info.project.name}: ${report.average}/100 over ${results.length} samples (min ${report.min})`, JSON.stringify(perCriterion));
  expect(avg, JSON.stringify(perCriterion)).toBeGreaterThanOrEqual(TARGET);
});
