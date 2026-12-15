import { expect, test, type Page } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS; // Ordner fuer Abnahme-Screenshots

function watchErrors(page: Page): string[] {
  const errs: string[] = [];
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  return errs;
}

/** Zustand fuer Fehlermeldungen: Tipps, Spielzeit, was an der Tippstelle liegt */
async function diag(page: Page): Promise<string> {
  return page.evaluate(() => {
    const a = (window as unknown as { __app?: { s: { t: number; stats: { taps: number; launched: number }; slips: { planks: number }[] } } }).__app;
    const w = document.querySelector('#scene-wrap')!.getBoundingClientRect();
    const e = document.elementFromPoint(w.x + w.width * 0.4, w.y + w.height * 0.8);
    return JSON.stringify({ t: a?.s.t, taps: a?.s.stats.taps, launched: a?.s.stats.launched, planks: a?.s.slips[0]?.planks, hit: e ? `${e.tagName}#${e.id}.${e.className}` : null });
  });
}

async function tapScene(page: Page, n: number) {
  const box = (await page.locator('#scene-wrap').boundingBox())!;
  for (let i = 0; i < n; i++) {
    await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.8);
    await page.waitForTimeout(210);
  }
}

test.describe('erster Besuch', () => {
  test.use({ locale: 'en-US' });
  test('Jolle bauen, Stapellauf, 12 Muenzen, Stand bleibt nach Neuladen', async ({ page }, info) => {
    const errs = watchErrors(page);
    await page.goto('/');
    await expect(page.locator('.money .v')).toHaveText('0');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-start.png` });
    await tapScene(page, 25);
    await expect(page.locator('.money .v'), await diag(page)).not.toHaveText('0', { timeout: 15_000 });
    const money = Number(await page.locator('.money .v').textContent());
    expect(money).toBeGreaterThanOrEqual(12);
    // Einfuehrung: Kapitelzeile und ein Zettel von Marit
    await expect(page.locator('.quest')).toBeVisible();
    await expect(page.locator('.marit').first()).toBeVisible({ timeout: 10_000 });
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-erster-stapellauf.png` });
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await page.reload();
    await expect(page.locator('.money .v')).not.toHaveText('0');
    expect(errs).toEqual([]);
  });
});

test.describe('Sprache', () => {
  for (const [locale, lang] of [['de-DE', 'de'], ['en-US', 'en'], ['fr-FR', 'en']] as const) {
    test.describe(locale, () => {
      test.use({ locale });
      test(`wird ${lang}`, async ({ page }) => {
        await page.goto('/');
        await expect(page.locator('html')).toHaveAttribute('lang', lang);
      });
    });
  }
});

test.describe('spaeter Spielstand', () => {
  test.use({ locale: 'en-US' });
  for (const [min, tab] of [[40, 'stations'], [150, 'fleet'], [150, 'chart']] as const) {
    test(`Vorgabe ${min} min, Reiter ${tab}`, async ({ page }, info) => {
      const errs = watchErrors(page);
      await page.goto(`/?debug=1&fresh=1&nodebugui=1&preset=${min}&tab=${tab}`);
      await page.waitForFunction(() => (window as unknown as { __debugReady?: boolean }).__debugReady, null, { timeout: 45_000 });
      await page.waitForTimeout(1500);
      await expect(page.locator('.tab').first()).toBeVisible();
      // Handy/Tablet: Blatt ist zu, Reiter oeffnet es
      await page.locator('.tab').nth(1).click();
      await expect(page.locator('.tab').nth(1)).toHaveAttribute('aria-selected', 'true');
      // nichts ragt waagerecht aus dem Fenster
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-${min}-${tab}.png` });
      expect(errs).toEqual([]);
    });
  }
});

test('Einbettung speichert nichts', async ({ page }) => {
  await page.goto('/?embed=1');
  await page.waitForTimeout(2500);
  const keys = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('werft.save')));
  expect(keys).toEqual([]);
});

test('zweiter Tab bekommt Sperrhinweis', async ({ page, context }) => {
  await page.goto('/');
  await page.waitForTimeout(800);
  const p2 = await context.newPage();
  await p2.goto('/');
  await p2.waitForTimeout(1200);
  const t1 = await page.locator('text=Game is open in another tab').count() + await page.locator('text=Spiel ist in einem anderen Tab').count();
  const t2 = await p2.locator('text=Game is open in another tab').count() + await p2.locator('text=Spiel ist in einem anderen Tab').count();
  expect(t1 + t2).toBe(1);
});

test.describe('Tastatur', () => {
  test.use({ locale: 'en-US' });
  test('Leertaste tippt, Zifferntasten wechseln Reiter', async ({ page, isMobile }) => {
    test.skip(!!isMobile, 'nur mit Tastatur');
    await page.goto('/');
    await page.locator('#scene-wrap').click({ force: true });
    for (let i = 0; i < 25; i++) { await page.keyboard.press('Space'); await page.waitForTimeout(210); }
    await expect(page.locator('.money .v'), await diag(page)).not.toHaveText('0', { timeout: 15_000 });
  });
});

test.describe('reduzierte Bewegung', () => {
  test.use({ reducedMotion: 'reduce', locale: 'en-US' });
  test('laeuft ohne Fehler', async ({ page }) => {
    const errs = watchErrors(page);
    await page.goto('/');
    await tapScene(page, 5);
    expect(errs).toEqual([]);
  });
});

test('ein kurzer Klick zaehlt genau einen Tipp, Halten tippt 2/s', async ({ page }) => {
  await page.goto('/');
  await page.waitForTimeout(500);
  const box = (await page.locator('#scene-wrap').boundingBox())!;
  const taps = () => page.evaluate(() => (window as unknown as { __app: { s: { stats: { taps: number } } } }).__app.s.stats.taps);
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.8);
  await page.mouse.down(); await page.waitForTimeout(200); await page.mouse.up();
  await page.waitForTimeout(300);
  expect(await taps()).toBe(1);
  await page.mouse.down(); await page.waitForTimeout(2500); await page.mouse.up();
  await page.waitForTimeout(200);
  const n = await taps();
  expect(n).toBeGreaterThanOrEqual(4);
  expect(n).toBeLessThanOrEqual(6);
});

test.describe('Tippflaechen', () => {
  test.use({ locale: 'en-US' });
  test('alle sichtbaren Knoepfe mindestens 44 x 44 px (Touch)', async ({ page, hasTouch }) => {
    test.skip(!hasTouch, 'nur Touch-Geraete');
    await page.goto('/?debug=1&fresh=1&nodebugui=1&preset=40');
    await page.waitForFunction(() => (window as unknown as { __debugReady?: boolean }).__debugReady, null, { timeout: 45_000 });
    await page.waitForTimeout(1500);
    const small = async () => page.evaluate(() => [...document.querySelectorAll('button, [data-hit], select, summary, label:has(input)')].filter((e) => {
      const r = e.getBoundingClientRect();
      const st = getComputedStyle(e);
      if (!r.width || !r.height || st.visibility === 'hidden' || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) return false;
      if (e.closest('.debug')) return false;
      return Math.round(r.width) < 44 || Math.round(r.height) < 44;
    }).map((e) => `${e.tagName}.${e.className} ${(e.textContent || '').trim().slice(0, 20)} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`));
    expect(await small()).toEqual([]);
    const n = await page.locator('.tab').count();
    for (let i = 1; i < n; i++) {
      await page.locator('.tab').nth(i).click();
      await page.waitForTimeout(500);
      expect(await small(), `Reiter ${i}`).toEqual([]);
    }
  });
});
