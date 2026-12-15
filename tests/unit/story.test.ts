import { describe, expect, it } from 'vitest';
import { createState } from '../../src/core/state';
import { currentQuest, dueLine, markSeen, storyOf, CHAPTERS, LINES } from '../../src/story/story';
import en from '../../src/i18n/en.json';
import de from '../../src/i18n/de.json';

describe('Erzaehlung', () => {
  it('neues Spiel beginnt mit Marits erstem Zettel und Kapitel 1', () => {
    const s = createState(1);
    expect(dueLine(s)?.id).toBe('start');
    expect(currentQuest(s)?.chapter).toBe(0);
  });
  it('alte Spielstaende gelten als "Einfuehrung erledigt"', () => {
    const s = createState(1);
    s.stats.launched = 30;
    const st = storyOf(s);
    for (const l of LINES.filter((x) => x.intro)) expect(st.seen).toContain(l.id);
  });
  it('gesehene Zettel kommen nicht wieder', () => {
    const s = createState(1);
    markSeen(s, 'start');
    expect(dueLine(s)?.id).not.toBe('start');
  });
  it('alle Texte vorhanden und in der Laengengrenze', () => {
    const E = en as Record<string, string>, D = de as Record<string, string>;
    for (const l of LINES) {
      expect(E['story.' + l.id], l.id).toBeTruthy();
      expect(D['story.' + l.id], l.id).toBeTruthy();
      expect(E['story.' + l.id].length, l.id).toBeLessThanOrEqual(90);
      expect(D['story.' + l.id].length, l.id).toBeLessThanOrEqual(110);
    }
    for (const c of CHAPTERS) for (const st of c.steps) {
      expect(E['quest.' + st.id], st.id).toBeTruthy();
      expect(D['quest.' + st.id], st.id).toBeTruthy();
    }
  });
});
