import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';

type SkiDebug = {
  ski: { t: number; speed: number; lean: number; carve: number };
  debug: { frames: number; trailSegments: number; sprayAlive: number; sprayEmitted: number; splats: number; splatsTotal: number; lowPower: boolean };
};

const read = (page: Page) => page.evaluate(() => JSON.parse(JSON.stringify(window.__ski)) as SkiDebug);
const shots = 'e2e/shots';
fs.mkdirSync(shots, { recursive: true });

/** Scroll the page by a fraction of the run, the way a visitor would (wheel or touch-style). */
async function scrollRunTo(page: Page, fraction: number) {
  await page.evaluate((f) => {
    const track = document.querySelector('.track') as HTMLElement;
    const total = track.offsetHeight - window.innerHeight;
    window.scrollTo({ top: track.offsetTop + total * f, behavior: 'instant' as ScrollBehavior });
  }, fraction);
}

/** Ride the run continuously with wheel events, like a real fast scroll. */
async function rideWithWheel(page: Page, steps: number, delta: number, pauseMs = 16) {
  await page.mouse.move(400, 400);
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, delta);
    await page.waitForTimeout(pauseMs);
  }
}

test.describe('ski run portfolio', () => {
  let errors: string[] = [];

  test.beforeEach(async ({ page }) => {
    errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.goto('/');
    // the loading screen holds until every real asset is in and shaders are compiled
    await page.waitForFunction(() => window.__ski?.loaded?.warm === true, null, { timeout: 40_000 });
    await expect(page.locator('.loader')).toHaveCount(0, { timeout: 5000 });
    await page.waitForFunction(() => (window.__ski?.debug.frames ?? 0) > 20, null, { timeout: 30_000 });
  });

  test.afterEach(() => {
    expect(errors, `console errors: ${errors.join(' | ')}`).toEqual([]);
  });

  test('loading screen: shown first, then removed; no stand-in assets', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.loader')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.classList.contains('is-loading'))).toBe(true);
    await page.waitForFunction(() => window.__ski?.loaded?.warm === true, null, { timeout: 40_000 });
    await expect(page.locator('.loader')).toHaveCount(0, { timeout: 5000 });
    expect(await page.evaluate(() => document.documentElement.classList.contains('is-loading'))).toBe(false);
    const res = await page.request.get('/assets/snow_diff.jpg');
    expect(res.status() === 404 || !(res.headers()['content-type'] ?? '').includes('image')).toBe(true);
  });

  test('loads, renders the 3D scene and shows the intro', async ({ page }, info) => {
    await expect(page.locator('.stage canvas').first()).toBeVisible();
    await expect(page.locator('.intro')).toHaveClass(/show/);
    await expect(page.locator('h1')).toContainText('I ship AI into');
    const buf = await page.screenshot({ path: `${shots}/${info.project.name}-01-intro.png` });
    // A blank or single-colour frame compresses to almost nothing; a rendered scene does not.
    expect(buf.length).toBeGreaterThan(60_000);
    const d = await read(page);
    expect(d.debug.frames).toBeGreaterThan(20);
    expect(d.debug.trailSegments).toBe(0); // no trail before the skier has moved
    // the realistic skier model (and the Gulmarg terrain) load and replace the stand-ins
    await page.waitForFunction(() => (window.__ski!.debug as { skierModel: string }).skierModel === 'skiing-lady', null, { timeout: 30_000 });
  });

  test('scrolling drives the skier: gates, cards, rail, trail and finish', async ({ page }, info) => {
    const gates = [0.14, 0.3, 0.46, 0.62, 0.78];
    let lastTrail = 0;
    for (let i = 0; i < gates.length; i++) {
      await scrollRunTo(page, gates[i] - 0.02);
      await page.waitForFunction((g) => Math.abs(window.__ski!.ski.t - g) < 0.01, gates[i] - 0.02, { timeout: 10_000 });
      await expect(page.locator('.card.show')).toHaveCount(1);
      await expect(page.locator('.card.show .card-top')).toContainText(`Gate ${i + 1} / 5`);
      await expect(page.locator('.rail li.passed')).toHaveCount(i + 1);
      const d = await read(page);
      expect(d.debug.trailSegments, 'trail grows as the skier goes').toBeGreaterThan(lastTrail);
      lastTrail = d.debug.trailSegments;
      await page.screenshot({ path: `${shots}/${info.project.name}-02-gate${i + 1}.png` });
    }
    await scrollRunTo(page, 0.97);
    await page.waitForFunction(() => window.__ski!.ski.t > 0.95, null, { timeout: 10_000 });
    await expect(page.locator('.finish')).toHaveClass(/show/);
    await expect(page.locator('.stat')).toHaveCount(4);
    await expect(page.locator('.stat').first()).toContainText('0.72 s');
    await page.screenshot({ path: `${shots}/${info.project.name}-03-finish.png` });

    // Scrolling back up shortens the trail again: it only exists where the skier has been.
    await scrollRunTo(page, 0.2);
    await page.waitForFunction(() => window.__ski!.ski.t < 0.22, null, { timeout: 10_000 });
    const back = await read(page);
    expect(back.debug.trailSegments).toBeLessThan(lastTrail);
  });

  test('fast carving throws snow spray and splats snow on the lens', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-chrome', 'wheel-driven riding is desktop input');
    const before = await read(page);
    // Ride hard through several turns.
    await rideWithWheel(page, 140, 70);
    const mid = await read(page);
    await page.screenshot({ path: `${shots}/${info.project.name}-04-spray.png` });
    expect(mid.ski.t).toBeGreaterThan(before.ski.t + 0.1);
    expect(mid.debug.sprayEmitted, 'spray particles were thrown').toBeGreaterThan(before.debug.sprayEmitted + 50);
    await rideWithWheel(page, 140, 70);
    const end = await read(page);
    expect(end.debug.splatsTotal, 'snow reached the lens during hard carves').toBeGreaterThan(0);
    await page.screenshot({ path: `${shots}/${info.project.name}-04b-lens.png` });
    // Once the skier stops, spray settles and the snow on the lens melts and drains away.
    await page.waitForTimeout(12000);
    const calm = await read(page);
    expect(calm.debug.sprayAlive).toBeLessThan(end.debug.sprayAlive + 1);
    expect(calm.debug.splats).toBeLessThan(Math.max(end.debug.splats, 1) + 1);
    await page.screenshot({ path: `${shots}/${info.project.name}-04c-lens-melting.png` });
  });

  test('skier pose follows scroll and holds still when scrolling stops', async ({ page }) => {
    await page.waitForFunction(() => (window.__ski!.debug as { skierModel: string }).skierModel === 'skiing-lady', null, { timeout: 30_000 });
    await scrollRunTo(page, 0.2);
    await page.waitForFunction(() => Math.abs(window.__ski!.ski.t - 0.2) < 0.002, null, { timeout: 10_000 });
    await page.waitForTimeout(800);
    const phase = () => page.evaluate(() => (window.__ski!.debug as { skierPhase: number }).skierPhase);
    const a = await phase();
    await page.waitForTimeout(1500);
    const b = await phase();
    expect(Math.abs(b - a), 'pose frozen while the page is still').toBeLessThan(1e-6);
    await scrollRunTo(page, 0.23);
    await page.waitForFunction(() => Math.abs(window.__ski!.ski.t - 0.23) < 0.002, null, { timeout: 10_000 });
    const c = await phase();
    expect(Math.abs(c - b), 'pose advances when the skier moves').toBeGreaterThan(0.01);
    // same place on the run gives the same pose: scrolling back reverses the motion
    await scrollRunTo(page, 0.2);
    await page.waitForFunction(() => Math.abs(window.__ski!.ski.t - 0.2) < 0.0005, null, { timeout: 10_000 });
    const d = await phase();
    expect(Math.abs(d - a)).toBeLessThan(0.02);
  });

  test('sound: off by default, toggle on, snow hitting the lens plays an impact', async ({ page }) => {
    const btn = page.getByRole('button', { name: /turn sound on/i });
    await expect(btn).toHaveAttribute('aria-pressed', 'false');
    await btn.click();
    await expect(page.getByRole('button', { name: /turn sound off/i })).toHaveAttribute('aria-pressed', 'true');
    await page.waitForFunction(() => (window.__ski!.debug as { soundState: string }).soundState === 'running', null, { timeout: 5000 });
    await page.evaluate(() => window.__ski!.splash(2));
    await page.waitForFunction(() => (window.__ski!.debug as { soundImpacts: number }).soundImpacts >= 2, null, { timeout: 5000 });
  });

  test('scrolling back up the hill shows the rewind look', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-chrome', 'wheel input');
    await page.mouse.move(500, 400);
    for (let i = 0; i < 12; i++) {
      await page.mouse.wheel(0, 120);
      await page.waitForTimeout(30);
    }
    await page.waitForTimeout(600);
    await page.mouse.wheel(0, -150);
    await expect(page.locator('.stage.rewinding')).toHaveCount(1, { timeout: 2000 });
    await page.screenshot({ path: `${shots}/${info.project.name}-07-rewind.png` });
  });

  test('page does not loop: the bottom stays the bottom', async ({ page }) => {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(1200);
    const y = await page.evaluate(() => window.scrollY);
    const max = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
    expect(max - y).toBeLessThan(5);
    await expect(page.locator('nav a', { hasText: 'Blog' })).toHaveCount(0);
  });

  test('frame rate stays usable', async ({ page }, info) => {
    const fps = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          let n = 0;
          const start = performance.now();
          const tick = () => {
            n++;
            if (performance.now() - start < 3000) requestAnimationFrame(tick);
            else resolve((n * 1000) / (performance.now() - start));
          };
          requestAnimationFrame(tick);
        }),
    );
    info.annotations.push({ type: 'fps', description: fps.toFixed(1) });
    console.log(`[${info.project.name}] ${fps.toFixed(1)} fps`);
    expect(fps).toBeGreaterThan(15);
  });

  test('content sections, links and resume', async ({ page, request }) => {
    await expect(page.locator('#work .project')).toHaveCount(6);
    await expect(page.locator('#skills dt')).toHaveCount(4);
    await expect(page.locator('a[href^="mailto:"]').first()).toBeAttached();
    const pdf = await request.get('/Kartik_Gupta.pdf');
    expect(pdf.status()).toBe(200);
    expect(pdf.headers()['content-type']).toContain('pdf');
    const text = await page.locator('body').innerText();
    expect(text).not.toMatch(/relocat/i);
    // CC BY attribution for the skier model is on the page
    await expect(page.locator('.credits')).toContainText('Skiing Lady');
    await expect(page.locator('.credits a[href*="creativecommons.org/licenses/by/4.0"]')).toBeAttached();
    for (const asset of ['/assets/skier.glb', '/assets/gulmarg_terrarium.png', '/assets/snow_nor_gl.jpg', '/assets/sky_snow_1k.hdr']) {
      expect((await request.get(asset)).status(), asset).toBe(200);
    }
  });

  test('responsive layout: no sideways scroll, card and nav fit', async ({ page }, info) => {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    const vp = page.viewportSize()!;
    await scrollRunTo(page, 0.3);
    await page.waitForFunction(() => Math.abs(window.__ski!.ski.t - 0.3) < 0.01, null, { timeout: 10_000 });
    const card = await page.locator('.card.show').boundingBox();
    expect(card).not.toBeNull();
    expect(card!.x).toBeGreaterThanOrEqual(0);
    expect(card!.x + card!.width).toBeLessThanOrEqual(vp.width + 1);
    expect(card!.y + card!.height).toBeLessThanOrEqual(vp.height + 1);
    const cta = await page.locator('.nav-cta').boundingBox();
    expect(cta!.x + cta!.width).toBeLessThanOrEqual(vp.width);
    const d = await read(page);
    if (info.project.name !== 'desktop-chrome') expect(d.debug.lowPower).toBe(true);
    await page.screenshot({ path: `${shots}/${info.project.name}-05-layout.png` });
    await page.locator('#work').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${shots}/${info.project.name}-06-work.png` });
  });
});

test.describe('reduced motion', () => {
  test('no smooth-scroll hijack and no lens snow', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
    await page.waitForFunction(() => window.__ski?.loaded?.warm === true, null, { timeout: 40_000 });
    await scrollRunTo(page, 0.5);
    await page.waitForTimeout(1500);
    expect(await page.evaluate(() => document.documentElement.classList.contains('lenis'))).toBe(false);
    const d = await read(page);
    expect(d.debug.splatsTotal).toBe(0);
  });
});
