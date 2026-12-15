// Erzaehlung und Kapitel: reine Logik ohne DOM. Texte in i18n unter story.* und quest.*.
import { CLASSES, TIERS } from '../core/balance';
import { canPrestige } from '../core/economy';
import { isVisible, price, type BuyId } from '../core/sim';
import type { GameState } from '../core/state';

export type Story = NonNullable<GameState['story']>;

/** Erzaehlstand holen; alte Spielstaende gelten als "Einfuehrung erledigt". */
export function storyOf(s: GameState): Story {
  if (!s.story) {
    const old = s.stats.launched > 0;
    s.story = {
      seen: old ? LINES.filter((l) => l.intro).map((l) => l.id) : [],
      ch: [],
      base: { launched: 0, kept: 0, trips: 0, perClass: CLASSES.map(() => 0) },
    };
    if (old && s.runs > 0) s.story.base = { launched: s.stats.launched, kept: s.stats.kept, trips: s.stats.trips, perClass: [...s.stats.perClass] };
  }
  return s.story;
}

const run = {
  launched: (s: GameState) => s.stats.launched - storyOf(s).base.launched,
  kept: (s: GameState) => s.stats.kept - storyOf(s).base.kept,
  trips: (s: GameState) => s.stats.trips - storyOf(s).base.trips,
  cls: (s: GameState, k: number) => s.stats.perClass[k] - (storyOf(s).base.perClass[k] ?? 0),
};
const logAt = (s: GameState, e: string) => s.log.find((x) => x.e === e)?.t ?? null;

export interface Step {
  id: string;
  done: (s: GameState) => boolean;
  /** Voraussetzung erfuellt (sonst nicht als Aufgabe zeigen) */
  avail?: (s: GameState) => boolean;
  /** Fortschritt fuer die Anzeige */
  n?: (s: GameState) => [number, number];
  /** Kauf, der die Etappe erfuellt (fuer Schild und Preis) */
  buy?: BuyId;
  /** optionale Etappe (zaehlt nicht fuer den Kapitelabschluss) */
  optional?: boolean;
}
export interface Chapter { id: string; steps: Step[] }

const stMin = (s: GameState) => Math.min(s.stations.woodcutter, s.stations.sawpit, s.stations.carpenter);

export const CHAPTERS: Chapter[] = [
  { id: 'beach', steps: [
    { id: 'firstLaunch', done: (s) => run.launched(s) >= 1, n: (s) => [Math.min(20, s.slips[0]?.planks ?? 0), 20] },
    { id: 'hire', done: (s) => s.stations.carpenter >= 1, buy: 'st:carpenter' },
    { id: 'five', done: (s) => run.launched(s) >= 5, n: (s) => [Math.min(5, run.launched(s)), 5] },
    { id: 'fishPlans', done: (s) => s.plans >= 1, buy: 'plan', avail: (s) => isVisible(s, 'plan') },
    { id: 'fishBoat', done: (s) => run.cls(s, 1) >= 1, avail: (s) => s.plans >= 1 },
  ] },
  { id: 'timber', steps: [
    { id: 'beachEmpty', done: (s) => s.gifted, n: (s) => [Math.round(300 - s.driftwood), 300] },
    { id: 'stations3', done: (s) => stMin(s) >= 3, avail: (s) => s.gifted, n: (s) => [Math.min(3, stMin(s)), 3] },
    { id: 'berth2', done: (s) => s.berths >= 2, buy: 'berth', avail: (s) => isVisible(s, 'berth') },
    { id: 'tools', done: (s) => s.tools >= 1, buy: 'tools', avail: (s) => isVisible(s, 'tools') },
    { id: 'timberSlip', done: (s) => s.tier >= 1, buy: 'tier', avail: (s) => isVisible(s, 'tier') },
  ] },
  { id: 'mast', steps: [
    { id: 'cutterPlans', done: (s) => s.plans >= 2, buy: 'plan', avail: (s) => s.tier >= 1 },
    { id: 'ropewalk', done: (s) => s.stations.ropewalk >= 1, buy: 'st:ropewalk', avail: (s) => isVisible(s, 'st:ropewalk') },
    { id: 'cutter', done: (s) => run.cls(s, 2) >= 1, avail: (s) => s.plans >= 2 },
  ] },
  { id: 'kontor', steps: [
    { id: 'kontor', done: (s) => s.kontor, buy: 'kontor', avail: (s) => isVisible(s, 'kontor') },
    { id: 'keep', done: (s) => run.kept(s) >= 1 || s.fleet.length > 0, avail: (s) => s.kontor },
    { id: 'freight', done: (s) => run.trips(s) >= 1, avail: (s) => s.fleet.length > 0 },
    { id: 'route2', done: (s) => s.routes.length >= 2, buy: 'route', avail: (s) => s.kontor },
    { id: 'schooner', done: (s) => run.cls(s, 3) >= 1, avail: (s) => s.plans >= 3 || isVisible(s, 'plan') },
  ] },
  { id: 'yard', steps: [
    { id: 'crane', done: (s) => s.goals.includes('crane') },
    { id: 'lighthouse', done: (s) => s.goals.includes('lighthouse') },
    { id: 'drydock', done: (s) => s.tier >= 2, buy: 'tier', avail: (s) => isVisible(s, 'tier') },
    { id: 'brig', done: (s) => run.cls(s, 4) >= 1, avail: (s) => s.tier >= 2 },
    { id: 'market', done: (s) => s.goals.includes('market') },
  ] },
  { id: 'harbour', steps: [
    { id: 'sailloft', done: (s) => s.goals.includes('sailloft') },
    { id: 'quay', done: (s) => s.goals.includes('quay') },
    { id: 'farcoast', done: (s) => s.routes.length >= 5, buy: 'route', avail: (s) => s.kontor },
    { id: 'fluyt', done: (s) => run.cls(s, 5) >= 1, avail: (s) => s.tier >= 2 },
    { id: 'customs', done: (s) => s.goals.includes('customs') },
    { id: 'master', done: (s) => s.figures.includes('master'), buy: 'fig:master', avail: (s) => isVisible(s, 'fig:master') },
  ] },
  { id: 'great', steps: [
    { id: 'newCoastReady', done: (s) => canPrestige(s) },
    { id: 'greatdock', done: (s) => s.tier >= 3, buy: 'tier', avail: (s) => isVisible(s, 'tier'), optional: true },
    { id: 'clipper', done: (s) => run.cls(s, 6) >= 1, avail: (s) => s.tier >= 3, optional: true },
  ] },
];

export interface Quest { chapter: number; step: Step; progress: [number, number] | null; cost: number | null }

export function chapterDone(s: GameState, i: number): boolean {
  return CHAPTERS[i].steps.every((st) => st.optional || st.done(s));
}

/** Aktuelle Aufgabe: erstes unerledigtes Kapitel, darin die erste offene Etappe, deren Voraussetzung erfuellt ist. */
export function currentQuest(s: GameState): Quest | null {
  for (let c = 0; c < CHAPTERS.length; c++) {
    const ch = CHAPTERS[c];
    const open = ch.steps.filter((st) => !st.done(s));
    if (!open.length || (chapterDone(s, c) && c < CHAPTERS.length - 1)) continue;
    const step = open.find((st) => !st.avail || st.avail(s)) ?? open[0];
    const cost = step.buy ? price(s, step.buy) : null;
    return { chapter: c, step, progress: step.n ? step.n(s) : null, cost };
  }
  return null;
}

/** Kapitel, die gerade neu abgeschlossen wurden (fuer den Stempel). Merkt sie sich. */
export function newlyCompleted(s: GameState): number[] {
  const st = storyOf(s);
  const out: number[] = [];
  for (let c = 0; c < CHAPTERS.length - 1; c++) {
    if (!st.ch.includes(c) && chapterDone(s, c)) { st.ch.push(c); out.push(c); }
  }
  return out;
}

export interface Line {
  id: string;
  kind: 'marit' | 'letter';
  /** Absender bei Briefen (i18n story.who.*) */
  who?: string;
  intro?: boolean;
  when: (s: GameState) => boolean;
}

export const LINES: Line[] = [
  { id: 'start', kind: 'marit', intro: true, when: (s) => run.launched(s) === 0 && s.runs === 0 },
  { id: 'floats', kind: 'marit', intro: true, when: (s) => run.launched(s) >= 1 && s.runs === 0 },
  { id: 'hire', kind: 'marit', intro: true, when: (s) => isVisible(s, 'st:carpenter') && s.stations.carpenter === 0 },
  { id: 'fishPlans', kind: 'marit', intro: true, when: (s) => isVisible(s, 'plan') && s.plans === 0 && run.launched(s) >= 3 },
  { id: 'jens', kind: 'letter', who: 'jens', when: (s) => run.cls(s, 1) >= 1 },
  { id: 'driftwood', kind: 'marit', when: (s) => s.gifted },
  { id: 'bottleneck', kind: 'marit', when: (s) => { const t = logAt(s, 'beachEmpty'); return t !== null && s.t - t > 30; } },
  { id: 'berth2', kind: 'marit', when: (s) => isVisible(s, 'berth') && s.berths === 1 && s.money >= 150 },
  { id: 'tools', kind: 'marit', when: (s) => isVisible(s, 'tools') && s.tools === 0 },
  { id: 'timberSlip', kind: 'marit', when: (s) => isVisible(s, 'tier') && s.tier === 0 && s.money >= TIERS[1].cost * 0.4 },
  { id: 'mast', kind: 'marit', when: (s) => s.tier >= 1 },
  { id: 'cutter', kind: 'marit', when: (s) => run.cls(s, 2) >= 1 },
  { id: 'kontor', kind: 'marit', when: (s) => s.kontor },
  { id: 'ilse', kind: 'letter', who: 'ilse', when: (s) => run.trips(s) >= 1 },
  { id: 'brig', kind: 'marit', when: (s) => run.cls(s, 4) >= 1 },
  { id: 'keeper', kind: 'letter', who: 'keeper', when: (s) => s.goals.includes('lighthouse') },
  { id: 'harbourmaster', kind: 'letter', who: 'harbourmaster', when: (s) => s.goals.includes('quay') },
  { id: 'newCoast', kind: 'marit', when: (s) => canPrestige(s) },
  { id: 'clipper', kind: 'marit', when: (s) => run.cls(s, 6) >= 1 },
  { id: 'coast2', kind: 'marit', when: (s) => s.runs >= 1 && run.launched(s) === 0 },
];

/** Naechster faelliger Zettel (noch nicht gesehen). Markiert ihn NICHT; das tut markSeen beim Anzeigen. */
export function dueLine(s: GameState): Line | null {
  const st = storyOf(s);
  for (const l of LINES) if (!st.seen.includes(l.id) && l.when(s)) return l;
  return null;
}
export function markSeen(s: GameState, id: string): void {
  const st = storyOf(s);
  if (!st.seen.includes(id)) st.seen.push(id);
}
