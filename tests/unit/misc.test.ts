import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createState } from '../../src/core/state';
import { serialize, deserialize } from '../../src/core/save';
import { simulateAway } from '../../src/core/offline';
import { makeCtx, step } from '../../src/core/sim';
import { fmtInt, fmtNum, fmtTime } from '../../src/ui/format';
import { ACCENTS, contrast, hexToRgb, palette } from '../../src/ui/colors';
import en from '../../src/i18n/en.json';
import de from '../../src/i18n/de.json';
import { Player } from '../../tools/player';

function midState(minutes: number) {
  const p = new Player({ activeUntil: 1800, visit: 600, tapsPerSecond: 3, hours: minutes / 60 });
  p.run();
  return p.s;
}

describe('Spielstand', () => {
  it('Speichern und Laden ergibt denselben Zustand', () => {
    const s = midState(40);
    const r = deserialize(serialize(s, 123));
    expect(r).not.toBeNull();
    expect(r!.savedAt).toBe(123);
    expect(JSON.parse(JSON.stringify(r!.state))).toEqual(JSON.parse(JSON.stringify(s)));
  });
  it('veraenderte Daten werden abgewiesen', () => {
    const txt = serialize(createState(1), 1);
    const env = JSON.parse(txt);
    env.data = env.data.replace('"money":0', '"money":1e99');
    expect(deserialize(JSON.stringify(env))).toBeNull();
    expect(deserialize('kaputt')).toBeNull();
  });
});

describe('Offline', () => {
  it('Abwesenheit weicht hoechstens 1 % vom 100-ms-Takt ab', () => {
    const a = midState(40);
    const b = structuredClone(a);
    const before = a.lifetime ?? a.money;
    simulateAway(a, 3600);
    const ctx = makeCtx({ visible: false, offline: true, autoFigures: true });
    for (let i = 0; i < 36000; i++) step(b, ctx, 0.1);
    const ga = (a.lifetime ?? a.money) - before, gb = (b.lifetime ?? b.money) - before;
    expect(gb).toBeGreaterThan(0);
    expect(Math.abs(ga - gb) / gb).toBeLessThanOrEqual(0.01);
  }, 120000);
});

describe('Zahlenformat', () => {
  it('Englisch', () => {
    expect(fmtNum(999.4, 'en')).toBe('999');
    expect(fmtNum(999.5, 'en')).toBe('1.00K');
    expect(fmtNum(1234567, 'en')).toBe('1.23M');
    expect(fmtInt(5000, 'en')).toBe('5,000');
    expect(fmtTime(65, 'en')).toBe('1:05');
  });
  it('Deutsch', () => {
    expect(fmtInt(5000, 'de')).toBe('5.000');
    expect(fmtNum(1234567, 'de')).toContain('1,23');
  });
  it('sehr grosse Zahlen in e-Schreibweise', () => {
    expect(fmtNum(2.5e40, 'en')).toMatch(/e40/);
  });
});

describe('Sprachen', () => {
  it('EN und DE haben dieselben Schluessel und keine leeren Texte', () => {
    expect(Object.keys(de).sort()).toEqual(Object.keys(en).sort());
    for (const v of [...Object.values(en), ...Object.values(de)]) expect(String(v).trim()).not.toBe('');
  });
  it('Platzhalter stimmen ueberein', () => {
    const ph = (x: string) => (x.match(/\{\w+\}/g) ?? []).sort().join();
    for (const k of Object.keys(en)) expect(ph((de as Record<string, string>)[k]), k).toBe(ph((en as Record<string, string>)[k]));
  });
});

describe('Farben', () => {
  it('alle 12 Akzente erreichen die Kontrastziele bei Tag und Nacht', () => {
    for (const a of Object.values(ACCENTS) as string[]) for (const night of [false, true]) {
      const p = palette(a, night);
      for (const bg of [p.paper, p.paper2]) {
        expect(contrast(hexToRgb(p.acc), hexToRgb(bg)), `${a} ${night}`).toBeGreaterThanOrEqual(3.1);
        expect(contrast(hexToRgb(p.accText), hexToRgb(bg)), `${a} ${night} text`).toBeGreaterThanOrEqual(4.6);
        expect(contrast(hexToRgb(p.ink), hexToRgb(bg))).toBeGreaterThanOrEqual(7);
      }
    }
  });
});

describe('Kern bleibt ohne DOM', () => {
  it('src/core importiert nichts aus ui, render, audio, chart, platform', () => {
    const dir = join(__dirname, '../../src/core');
    for (const f of readdirSync(dir)) {
      if (!statSync(join(dir, f)).isFile()) continue;
      const txt = readFileSync(join(dir, f), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      expect(txt, f).not.toMatch(/from '\.\.\/(ui|render|audio|chart|platform|debug)/);
      expect(txt, f).not.toMatch(/\b(document|window|localStorage)\./);
    }
  });
});
