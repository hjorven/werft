// Oberflaeche: Anordnungen, Kopfzeile, Reiter, Blatt, Hellingleiste, Eingabe, Kartuschen, Dialoge.
import { CHRISTEN, CLASSES, COASTS, GOALS, HAMMER, ROUTES, STATIONS, TIERS, type CoastId, type HeirloomId, type StationId } from '../core/balance';
import {
  bottleneck, canPrestige, captainCost, cargoOf, chainRate, chartsGain, chartsTotal, displayIncome, fleetIncome, isWinter,
  milestonesReached, minTime, mooringCost, nextMilestone, revenueFactor, routeCost, routeLoad, routeParams, stationRate, storageCap,
  routeWantsShip,
} from '../core/economy';
import {
  answerOrder, assignShip, balanceChain, buy, christenPerfect, isAllowed, isVisible, launch, makeCtx, maxQty, price, redistribute,
  retireShip, setSlipClass, step, takeBottle, tap, willKeep, type BuyId, type Ctx, type GameEvent,
} from '../core/sim';
import { createState, type GameState } from '../core/state';
import { OfflineRun } from '../core/offline';
import { heirloomOptions, newCoast, nextCoast, pendingThresholds } from '../core/prestige';
import { exportText, importText } from '../core/save';
import { ACHIEVEMENTS } from '../core/achievements';
import { CHAPTERS, LINES, currentQuest, dueLine, markSeen, newlyCompleted, storyOf } from '../story/story';
import { yardCandidates, payback } from '../core/automation';
import { TICK } from '../core/balance';
import { createScene, type SceneApi } from '../render/scene';
import { createChart, type ChartApi } from '../chart/chart';
import { createAudio, type AudioApi, type Sound } from '../audio/engine';
import { t, tn, setLang, getLang, detectLang, setPseudo } from '../i18n/i18n';
import { fmtInt, fmtMinutes, fmtNum, fmtPct, fmtTime } from './format';
import { h, setText, setWidth, toggle, svg, ICONS, coin } from './dom';
import { ACCENTS, COAST_ACCENT, palette } from './colors';
import {
  createTabLock, deleteGame, hourlyBackup, keepPreImport, loadGame, loadSettings, requestPersist, saveGame, saveSettings, type TabLock,
} from '../platform/storage';

type Tab = 'yard' | 'stations' | 'fleet' | 'chart' | 'trading' | 'logbook';
type Layout = 'pc' | 'wide' | 'flat' | 'tablet' | 'phone';

interface Settings {
  lang: 'en' | 'de' | null;
  sound: boolean;
  vol: { master: number; fx: number; ambience: number };
  rhythm: boolean;
  theme: 'auto' | 'day' | 'night';
  accent: string; // 'coast' oder Name
  motion: boolean | null; // null = System
  calm: boolean;
  wide: boolean;
  haptics: boolean;
  hints: Record<string, boolean>;
  qty: number; // 1, 10, 100, -1 = Max
  seenTabs: Tab[];
  barMode: 'goal' | 'saving';
}

const DEFAULT_SETTINGS: Settings = {
  lang: null, sound: true, vol: { master: 0.6, fx: 0.6, ambience: 0.6 }, rhythm: true, theme: 'auto', accent: 'coast',
  motion: null, calm: false, wide: false, haptics: true, hints: {}, qty: 1, seenTabs: ['yard'], barMode: 'goal',
};

const params = new URLSearchParams(location.search);
const EMBED = params.get('embed') === '1';
const DEBUG = params.get('debug') === '1';

export class App {
  s!: GameState;
  ctx: Ctx = makeCtx({ visible: true });
  settings: Settings;
  layout: Layout = 'pc';
  tab: Tab = 'yard';
  scene: SceneApi | null = null;
  chart: ChartApi | null = null;
  audio: AudioApi;
  lock: TabLock | null = null;
  playing = false;
  away: OfflineRun | null = null;
  acc = 0;
  last = 0;
  lastUi = 0;
  lastSave = 0;
  sheetUp = false;
  flatOpen = false;
  speed = 1;
  frameEvents: GameEvent[] = [];
  liveLast = 0;
  liveQueue: string[] = [];
  christen: { slip: number; t0: number; el: HTMLElement; kept: boolean } | null = null;
  panelSig = '';
  panelUpdaters: (() => void)[] = [];
  holdTimer = 0;
  holding = false;
  lastSceneTap = 0;
  noteUntil = 0;
  storyNext = 0;
  importArm = -1e9;
  holdNext = 0;
  spaceHeld = false;
  routeSel: number | null = null;
  resetArm = 0;
  el: Record<string, HTMLElement> = {};
  timeScale = 1;
  pseudo = params.get('pseudo') === '1';

  constructor(private root: HTMLElement) {
    this.settings = loadSettings(DEFAULT_SETTINGS);
    this.audio = createAudio();
    const lang = (params.get('lang') as 'en' | 'de' | null) ?? this.settings.lang ?? detectLang(navigator.languages);
    setLang(lang === 'de' ? 'de' : 'en');
    if (this.pseudo) setPseudo(true);
  }

  // ---------- Start ----------
  start(): void {
    this.buildShell();
    if (EMBED) { this.startEmbed(); return; }
    const loaded = DEBUG && params.get('fresh') === '1' ? null : loadGame();
    if (loaded) {
      this.s = loaded.state;
      if (loaded.restored) this.band(t('save.restored'));
      const awaySec = (Date.now() - loaded.savedAt) / 1000;
      if (awaySec > 60) this.openAway(awaySec);
      else if (awaySec > 0) this.catchUpSilently(awaySec);
    } else {
      this.s = createState((Date.now() & 0x7fffffff) || 1);
      if (DEBUG && params.get('seed')) this.s.seed = this.s.rng = Number(params.get('seed'));
      this.maybeIosImport();
    }
    if (!this.settings.lang) { this.settings.lang = getLang(); this.persistSettings(); }
    this.applyTheme();
    this.lock = createTabLock();
    this.lock.onLost(() => this.onLockLost());
    this.lock.onAcquired(() => { this.playing = true; this.el.lockModal?.remove(); });
    this.bindInput();
    this.bindLifecycle();
    this.onResize();
    this.renderTabs();
    this.renderPanel(true);
    if (DEBUG) void import('../debug/panel').then((m) => m.mountDebug(this));
    this.last = performance.now();
    requestAnimationFrame(this.loop);
  }

  startEmbed(): void {
    this.s = createState(42);
    this.root.classList.add('embed');
    this.applyTheme();
    this.playing = true;
    const open = h('a', { class: 'btn primary embed-open', href: location.pathname, target: '_blank', rel: 'noopener' }, t('embed.open'));
    this.el.overlay.append(open);
    this.root.addEventListener('click', () => window.open(location.pathname, '_blank', 'noopener'));
    this.onResize();
    this.last = performance.now();
    requestAnimationFrame(this.loop);
  }

  // ---------- Geruest ----------
  buildShell(): void {
    this.scene?.dispose(); this.chart?.dispose();
    const r = this.root;
    r.textContent = '';
    const money = h('span', { class: 'v' });
    const income = h('div', { class: 'income' });
    const goalBar = this.goalBarEl('goal');
    const saveBar = this.goalBarEl('saving');
    const langBtn = h('button', { class: 'icon-btn lang', type: 'button', 'aria-label': t('menu.language') });
    const quest = h('button', { class: 'quest', type: 'button', hidden: true }, h('span', { class: 'ch' }), h('span', { class: 'tx' }), h('span', { class: 'pg' }));
    quest.addEventListener('click', () => this.openChapters());
    const soundBtn = h('button', { class: 'icon-btn snd', type: 'button', 'aria-label': t('hud.sound') });
    const compass = h('button', { class: 'icon-btn has-dot', type: 'button', 'aria-label': t('hud.newCoast'), hidden: true }, svg(ICONS.compass));
    const menuBtn = h('button', { class: 'icon-btn seal', type: 'button', 'aria-label': t('hud.menu') }, svg(ICONS.menu));
    langBtn.addEventListener('click', () => this.switchLang());
    soundBtn.addEventListener('click', () => { this.settings.sound = !this.settings.sound; this.applyAudio(); this.persistSettings(); });
    compass.addEventListener('click', () => this.openPrestige());
    menuBtn.addEventListener('click', () => this.openMenu());
    const hud = h('header', { id: 'hud' },
      h('div', { class: 'brand' }, h('span', { class: 'bn' }), h('small', { class: 'coast' })),
      h('div', { class: 'hud-money banderole' }, h('div', { class: 'money', 'aria-live': 'off' }, coin(), money), income),
      h('div', { class: 'hud-goal' }, goalBar, saveBar),
      h('div', { class: 'hud-actions' }, langBtn, soundBtn, compass, menuBtn), quest);
    const canvas = h('canvas', { id: 'scene', role: 'img', tabindex: '0', 'aria-label': t('game.name') });
    const overlay = h('div', { id: 'overlay' });
    const chartCanvas = h('canvas', { class: 'chart-canvas' });
    const chartLabels = h('div', { class: 'chart-labels' });
    const chartWrap = h('div', { id: 'chart-wrap', hidden: true }, chartCanvas, chartLabels);
    const seaBadge = h('div', { class: 'sea-badge', hidden: true });
    const zin = h('button', { type: 'button', 'aria-label': t('menu.zoomIn') }, '+');
    const zout = h('button', { type: 'button', 'aria-label': t('menu.zoomOut') }, '−');
    zin.addEventListener('click', (e) => { e.stopPropagation(); this.scene?.zoom(1); });
    zout.addEventListener('click', (e) => { e.stopPropagation(); this.scene?.zoom(-1); });
    const ctrl = h('div', { class: 'scene-ctrl', hidden: true }, zin, zout);
    const sceneWrap = h('div', { id: 'scene-wrap' }, canvas, chartWrap, overlay, seaBadge, ctrl);
    const strip = h('div', { id: 'slipstrip', role: 'list' });
    const stage = h('main', { id: 'stage' }, sceneWrap, strip);
    const grip = h('div', { class: 'grip', role: 'separator', 'aria-hidden': 'true' });
    const panel = h('div', { id: 'panel' });
    const sheet = h('aside', { id: 'sheet' }, grip, panel);
    const tabs = h('nav', { id: 'tabs', role: 'tablist' });
    const live = h('div', { id: 'live', class: 'sr-only', 'aria-live': 'polite' });
    r.append(hud, stage, sheet, tabs, live);
    Object.assign(this.el, { quest, hud, money, income, goalBar, saveBar, langBtn, soundBtn, compass, menuBtn, canvas, overlay, chartWrap, chartCanvas, chartLabels, seaBadge, ctrl, sceneWrap, strip, stage, sheet, panel, tabs, live, grip });
    this.scene = createScene(canvas);
    if (!this.scene) {
      canvas.hidden = true;
      sceneWrap.prepend(h('div', { id: 'scene-still' }, h('p', {}, t('nogl'))));
    }
    this.chart = createChart(chartCanvas, chartLabels, t);
    grip.addEventListener('click', () => this.toggleSheet());
    let gy = 0;
    grip.addEventListener('pointerdown', (e) => { gy = e.clientY; });
    grip.addEventListener('pointerup', (e) => { if (Math.abs(e.clientY - gy) > 24) { this.sheetUp = e.clientY < gy; this.onResize(); } });
  }

  goalBarEl(kind: 'goal' | 'saving'): HTMLElement {
    const b = h('button', { class: 'goalbar' + (kind === 'saving' ? ' saving' : ''), type: 'button', title: t('hud.toggleBar') },
      h('div', { class: 'lbl' }, svg(kind === 'goal' ? ICONS.plank : ICONS.coin, 'coin'), h('span', { class: 'nm' }), h('span', { class: 'v num' }), h('span', { class: 'dots' }, h('i'), h('i'))),
      h('div', { class: 'bar' + (kind === 'saving' ? ' acc' : '') }, h('i')));
    b.addEventListener('click', () => {
      if (this.layout !== 'phone') return;
      this.settings.barMode = this.settings.barMode === 'goal' ? 'saving' : 'goal';
      this.persistSettings();
    });
    return b;
  }

  // ---------- Anordnung ----------
  computeLayout(): Layout {
    const w = window.innerWidth, hgt = window.innerHeight;
    const landscape = w > hgt;
    if (landscape && hgt < 500) return 'flat';
    if (landscape && w >= 1100) return 'pc';
    if (landscape && w >= 700) return 'wide';
    if (landscape) return 'flat';
    if (w >= 600) return 'tablet';
    return 'phone';
  }

  onResize = (): void => {
    const l = this.computeLayout();
    const changed = l !== this.layout;
    this.layout = l;
    const r = this.root;
    for (const c of ['l-pc', 'l-wide', 'l-flat', 'l-tablet', 'l-phone']) toggle(r, c, c === 'l-' + l);
    toggle(r, 'sheet-up', this.sheetUp && (l === 'phone' || l === 'tablet'));
    toggle(r, 'sheet-open', this.flatOpen && l === 'flat');
    this.el.ctrl.hidden = !(l === 'pc' || l === 'wide' || l === 'tablet');
    // Szenenflaeche auf ganze Geraetepixel setzen (Safari kennt devicePixelContentBoxSize nicht)
    requestAnimationFrame(() => {
      const wrap = this.el.sceneWrap.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const cw = Math.floor(wrap.width * dpr) / dpr, ch = Math.floor(wrap.height * dpr) / dpr;
      const c = this.el.canvas;
      c.style.width = cw + 'px';
      c.style.height = ch + 'px';
      this.scene?.resize();
      this.chart?.setPhone(l === 'phone');
      this.chart?.resize();
      this.scene?.setOptions({ reducedMotion: this.reducedMotion(), calm: this.settings.calm, phone: l === 'phone' || (l === 'flat' && window.innerWidth < 600), quality: this.autoQ ?? undefined });
    });
    if (changed) { this.renderTabs(); this.panelSig = ''; }
  };

  reducedMotion(): boolean {
    if (this.settings.motion !== null) return this.settings.motion;
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  }

  isNight(): boolean {
    if (this.settings.theme === 'night') return true;
    if (this.settings.theme === 'day') return false;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  }

  applyTheme(): void {
    const name = this.settings.accent === 'coast' ? COAST_ACCENT[this.s?.coast ?? 'home'] : this.settings.accent;
    const hex = ACCENTS[name] ?? ACCENTS.vermilion;
    const night = this.isNight();
    const p = palette(hex, night);
    const st = document.documentElement.style;
    st.setProperty('--paper', p.paper); st.setProperty('--paper-2', p.paper2); st.setProperty('--ink', p.ink);
    st.setProperty('--ink-soft', p.inkSoft); st.setProperty('--line', p.line); st.setProperty('--acc', p.acc); st.setProperty('--acc-text', p.accText);
    toggle(document.documentElement, 'night', night);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', p.paper);
    this.scene?.setTheme({ paper: p.paper, ink: p.ink, accent: p.acc, night });
    this.chart?.setTheme({ paper: p.paper, ink: p.ink, accent: p.acc, night });
  }

  applyAudio(): void {
    this.audio.setEnabled(this.settings.sound);
    this.audio.setVolumes(this.settings.vol);
    this.audio.setRhythmic(this.settings.rhythm);
    this.audio.setAmbience({ on: this.settings.sound && this.playing, coast: this.s?.coast ?? 'home', winter: this.s ? isWinter(this.s) : false });
  }

  persistSettings(): void { saveSettings(this.settings); }

  switchLang(): void {
    const n = getLang() === 'en' ? 'de' : 'en';
    this.settings.lang = n;
    setLang(n);
    this.persistSettings();
    this.buildShell();
    this.applyTheme();
    this.onResize();
    this.renderTabs();
    this.panelSig = '';
    this.renderPanel(true);
    this.bindSceneInput();
  }

  // ---------- Schleife ----------
  loop = (now: number): void => {
    requestAnimationFrame(this.loop);
    // bis 2 s nachholen: auch bei sehr langsamen Bildern laeuft die Spielzeit wie die Uhr
    let dt = Math.min(2, (now - this.last) / 1000);
    this.last = now;
    if (this.away) { this.stepAway(); return; }
    if (!this.s) return;
    if (EMBED) this.embedDemo(now);
    if (this.playing) {
      dt *= this.timeScale;
      this.acc += dt;
      const visible = document.visibilityState === 'visible';
      this.ctx.visible = visible;
      let n = 0;
      while (this.acc >= TICK && n < 400) {
        if (this.spaceHeld || this.holding) this.holdTick();
        step(this.s, this.ctx, TICK);
        this.acc -= TICK;
        n++;
      }
      if (n >= 400) this.acc = 0;
    }
    this.watchFps(now);
    const ev = this.ctx.events.splice(0);
    this.handleEvents(ev);
    if (this.tab === 'chart' && this.chart) this.chart.draw(this.s, now);
    else this.scene?.frame(this.s, ev, now);
    this.updateChristen(now);
    if (now - this.lastUi > 100) { this.lastUi = now; this.updateUi(); }
    if (!EMBED && this.playing && now - this.lastSave > 10000) { this.lastSave = now; this.save(); }
  };

  /** Automatische Bildqualitaet: unter 15 Bildern/s eine Stufe groeber (hoch -> mittel -> grob). */
  autoQ: 'low' | 'mid' | 'high' | null = null;
  fpsT0 = 0; fpsN = 0;
  watchFps(now: number): void {
    if (!this.scene || document.visibilityState !== 'visible' || this.tab === 'chart') { this.fpsT0 = 0; return; }
    if (!this.fpsT0) { if (now > 4000) { this.fpsT0 = now; this.fpsN = 0; } return; }
    this.fpsN++;
    const span = now - this.fpsT0;
    if (span < 3000) return;
    const fps = (this.fpsN * 1000) / span;
    this.fpsT0 = now; this.fpsN = 0;
    if (fps >= 15 || this.autoQ === 'low') return;
    this.autoQ = this.autoQ === 'mid' || this.layout === 'phone' ? 'low' : 'mid';
    this.onResize();
  }

  holdTick(): void {
    if (this.s.t >= this.holdNext) {
      this.holdNext = this.s.t + 0.5;
      this.doTap(null);
    }
  }

  save(): void {
    if (EMBED || !this.playing || !this.lock?.held || this.away) return;
    if (!saveGame(this.s)) this.band(t('save.quota'));
    else hourlyBackup(this.s);
  }

  catchUpSilently(sec: number): void {
    const r = new OfflineRun(this.s, sec);
    while (!r.run(50));
  }

  // ---------- Abwesenheit ----------
  openAway(sec: number): void {
    this.away = new OfflineRun(this.s, sec);
    const prog = h('i');
    const body = h('div', { class: 'body' }, h('p', { class: 'note' }, t('away.working')), h('div', { class: 'progress' }, prog));
    const box = h('div', { class: 'box away' }, h('h2', {}, t('away.title')), h('p', { class: 'num' }, t('away.time', { t: fmtTime(this.away.report.seconds, getLang()) })), body);
    const m = h('div', { class: 'modal away-m', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('away.title') }, box);
    document.body.append(m);
    this.el.awayModal = m; this.el.awayBody = body; this.el.awayProg = prog;
  }

  stepAway(): void {
    const a = this.away!;
    const done = a.run(8);
    setWidth(this.el.awayProg, a.progress);
    if (!done) return;
    this.away = null;
    const r = a.report, L = getLang();
    const kv = h('div', { class: 'kv' },
      h('span', {}, t('away.ships')), h('span', { class: 'v' }, fmtInt(r.launched, L)),
      h('span', {}, t('away.trips')), h('span', { class: 'v' }, fmtInt(r.trips, L)),
      h('span', {}, t('away.goals')), h('span', { class: 'v' }, r.goals.length ? r.goals.map((g) => t('goal.' + g)).join(', ') : '—'));
    const btn = h('button', { class: 'btn primary', type: 'button' }, t('away.collect'));
    btn.addEventListener('click', () => {
      this.audio.unlock(); this.applyAudio(); this.audio.play('coins');
      this.el.awayModal.remove();
      this.panelSig = '';
      this.save();
    });
    this.el.awayBody.replaceChildren(h('div', { class: 'big' }, coin(), fmtNum(r.earned, L)), kv, btn);
    btn.focus();
  }

  // ---------- Ereignisse ----------
  handleEvents(ev: GameEvent[]): void {
    const L = getLang();
    let hammers = 0;
    for (const e of ev) {
      switch (e.type) {
        case 'plank': if (hammers++ < 3) this.sfxGrid('figureHammer'); break;
        case 'ready': this.sfx('bellSmall'); break;
        case 'launched': {
          this.sfx('splash'); this.sfx('creak');
          this.scene?.launchMoment(e.slip, e.cls, this.s.stats.perClass[e.cls] === 1);
          if (e.value > 0) { this.sfx('coins'); this.floatAtSlip(e.slip, '+' + fmtNum(e.value, L)); }
          if (this.s.stats.launched === 1) requestPersist();
          this.haptic(10);
          break;
        }
        case 'tripReturned': this.sfx('coins', 0.5); break;
        case 'milestone': this.sfx('fanfare'); this.message(t('milestone', { name: t('st.' + e.station) })); break;
        case 'goal': this.sfx('bell'); this.message(t('goal.built', { name: t('goal.' + e.id), fx: t(`goal.${e.id}.fx`) }), true); this.panelSig = ''; break;
        case 'unlock':
          this.sfx('paper');
          if (e.what === 'route') { const r = this.s.routes[this.s.routes.length - 1]; this.chart?.revealRoute(r); this.sfx('quill'); }
          if (['foreman', 'shipowner', 'orderbook', 'master'].includes(e.what)) this.message(t('bought.figure', { name: t('fig.' + e.what) }));
          this.renderTabs(); this.panelSig = '';
          break;
        case 'bought': if (!e.auto) this.sfx('pluck'); if (!e.auto) this.panelSig = this.panelSig; break;
        case 'beachEmpty': this.message(t('hint.beach'), true); this.panelSig = ''; break;
        case 'bottle': this.sfx('bottle'); break;
        case 'bottleTaken': this.sfx('coins'); this.message(t('bottle.found', { v: fmtNum(e.value, L) }), true); break;
        case 'orderOffered': this.message(t('order.offered'), true); this.panelSig = ''; break;
        case 'orderDone': this.sfx('fanfare'); this.message(t('order.done', { v: fmtNum(e.value, L) }), true); this.panelSig = ''; break;
        case 'orderFailed': this.message(t('order.failed')); this.panelSig = ''; break;
        case 'achievement': this.message(t('ach.unlocked', { name: t('ach.' + e.id) })); break;
        case 'coastReward': this.sfx('chord'); this.message(t('coast.reward.' + e.coast), true); break;
        case 'retired': this.panelSig = ''; break;
        default: break;
      }
    }
  }

  sfx(s: Sound, gain = 1): void { if (this.playing && !EMBED) this.audio.play(s, { gain }); }
  sfxGrid(s: Sound): void { if (this.playing && !EMBED) this.audio.playOnGrid(s); }
  haptic(ms: number | number[]): void {
    if (this.settings.haptics && 'vibrate' in navigator) try { navigator.vibrate(ms); } catch { /* egal */ }
  }

  message(text: string, important = false): void {
    if (EMBED) return;
    const ov = this.el.overlay;
    const old = ov.querySelectorAll('.cartouche.msg');
    if (old.length >= 3) old[0].remove();
    const low = this.layout === 'phone' || this.layout === 'tablet';
    old.forEach((o, i) => { const off = `${12 + (old.length - i) * 40}px`; if (low) (o as HTMLElement).style.bottom = off; else (o as HTMLElement).style.top = off; });
    const c = h('div', { class: 'cartouche msg' + (low ? ' low' : ''), role: 'status' }, text);
    ov.append(c);
    setTimeout(() => c.classList.add('fade'), important ? 3600 : 2400);
    setTimeout(() => c.remove(), important ? 4100 : 2900);
    this.liveQueue.push(text);
    const now = performance.now();
    if (now - this.liveLast > 10000) { this.liveLast = now; setText(this.el.live, this.liveQueue.splice(0).slice(-1)[0]); }
  }

  band(text: string): void {
    const b = h('div', { class: 'band', role: 'alert' }, text);
    this.el.overlay?.append(b);
    setTimeout(() => b.remove(), 6000);
  }

  floatAt(x: number, y: number, text: string): void {
    const f = h('div', { class: 'float' }, text);
    f.style.left = x + 'px'; f.style.top = y + 'px';
    this.el.overlay.append(f);
    setTimeout(() => f.remove(), 950);
  }

  floatAtSlip(i: number, text: string): void {
    const a = this.scene?.anchor({ slip: i });
    if (a && a.visible) this.floatAt(a.x, a.y, text);
  }

  // ---------- Eingabe ----------
  bindInput(): void {
    this.bindSceneInput();
    window.addEventListener('resize', this.onResize);
    window.addEventListener('orientationchange', this.onResize);
    window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => this.applyTheme());
    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('keyup', (e) => { if (e.code === 'Space') { this.spaceHeld = false; } });
    const unlock = () => { this.audio.unlock(); this.applyAudio(); };
    window.addEventListener('pointerup', unlock, { capture: true });
    window.addEventListener('keydown', unlock, { capture: true });
  }

  bindSceneInput(): void {
    const wrap = this.el.sceneWrap;
    let down: { x: number; y: number; id: number; moved: boolean; t: number } | null = null;
    let lastX = 0;
    wrap.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('button, a, .christen')) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (this.tab === 'chart') {
        const r = this.chart?.hitRoute(e.clientX, e.clientY);
        if (r !== null && r !== undefined) { this.routeSel = r; this.panelSig = ''; }
        return;
      }
      down = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: false, t: performance.now() };
      lastX = e.clientX;
      this.christenInput(e.timeStamp);
      clearTimeout(this.holdTimer);
      this.holding = false;
      this.holdTimer = window.setTimeout(() => { if (down && !down.moved) { this.holding = true; this.holdNext = this.s.t; } this.holdTimer = 0; }, 450);
    });
    wrap.addEventListener('pointermove', (e) => {
      if (!down || e.pointerId !== down.id) return;
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 10) {
        down.moved = true;
        clearTimeout(this.holdTimer); this.holdTimer = 0; this.holding = false;
        this.scene?.pan(-(e.clientX - lastX));
        lastX = e.clientX;
      }
    });
    const end = (e: PointerEvent) => {
      if (!down || e.pointerId !== down.id) return;
      const wasHold = this.holding;
      clearTimeout(this.holdTimer); this.holdTimer = 0; this.holding = false;
      if (!down.moved && !wasHold && e.type === 'pointerup') this.sceneTap(e.clientX, e.clientY);
      down = null;
    };
    wrap.addEventListener('pointerup', end);
    wrap.addEventListener('pointercancel', end);
    wrap.addEventListener('wheel', (e) => { e.preventDefault(); this.scene?.zoom(e.deltaY < 0 ? 1 : -1); }, { passive: false });
    wrap.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  sceneTap(x: number, y: number): void {
    if (!this.playing) return;
    if (this.christen) return;
    const hit = this.scene?.hitTest(x, y) ?? null;
    if (hit && hit.kind === 'ship') { this.openChristen(hit.slip); return; }
    if (hit && hit.kind === 'bottle') { takeBottle(this.s, this.ctx); return; }
    this.doTap({ x, y });
  }

  doTap(at: { x: number; y: number } | null): void {
    this.lastSceneTap = performance.now();
    if (this.sheetUp && (this.layout === 'phone' || this.layout === 'tablet') && at) { this.sheetUp = false; this.onResize(); this.renderTabs(); }
    // Zeitpunkt zwischen den Takten: bei langsamen Bildern teilen sich sonst mehrere Tipps eine Spielzeit
    const since = this.playing ? Math.min(2, Math.max(0, (performance.now() - this.last) / 1000)) * this.timeScale : 0;
    const kind = tap(this.s, this.ctx, this.s.t + Math.min(this.acc + since, 2));
    const rect = this.el.canvas.getBoundingClientRect();
    const p = at ?? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    this.scene?.tapFx(p.x, p.y, kind);
    if (kind === 'material') this.audio.play('hammer');
    else if (kind === 'time') this.audio.play('hammerSoft');
    else this.audio.play('hammerSoft', { gain: 0.4 });
    if (this.s.kontor && kind !== 'none') this.audio.play('wind', { gain: 0.3 });
    if (at && kind === 'material') {
      const last = this.ctx.events.filter((e) => e.type === 'tap').pop();
      const n = last && last.type === 'tap' ? last.planks : 0;
      if (n > 0) this.floatAt(at.x - rect.left, at.y - rect.top - 10, '+' + fmtNum(n, getLang()));
    }
    if (this.s.stats.taps >= 3) this.settings.hints.tap = true;
  }

  onKey(e: KeyboardEvent): void {
    const target = e.target as HTMLElement;
    const inField = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
    if (inField) return;
    const modal = document.querySelector('.modal');
    if (e.key === 'Escape') { const closable = [...document.querySelectorAll('.modal:not(.lock):not(.away-m)')].pop(); if (closable && !this.away) closable.remove(); this.closeChristen(); if (this.layout === 'flat') { this.flatOpen = false; this.onResize(); } return; }
    if (modal) return;
    if (e.code === 'Space') {
      const onButton = target && (target.tagName === 'BUTTON' || target.tagName === 'A');
      if (onButton) return;
      e.preventDefault();
      if (e.repeat) return;
      if (this.christen) return;
      this.doTap(null);
      this.spaceHeld = true;
      this.holdNext = this.s.t + 0.5;
      return;
    }
    if (e.key === 'Enter' && this.christen) { e.preventDefault(); this.christenInput(e.timeStamp); return; }
    if (e.key === 'Enter' && target === this.el.canvas) {
      const i = this.s.slips.findIndex((x) => x.ready);
      if (i >= 0) { e.preventDefault(); this.openChristen(i); }
      return;
    }
    if (/^[1-6]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const vis = this.visibleTabs();
      const tb = vis[Number(e.key) - 1];
      if (tb) this.setTab(tb);
      return;
    }
    if (e.key === 'm' || e.key === 'M') { this.setTab(this.tab === 'chart' ? 'yard' : 'chart'); return; }
    if (e.key === 's' || e.key === 'S') { this.settings.sound = !this.settings.sound; this.applyAudio(); this.persistSettings(); return; }
    if (e.key === 'ArrowLeft') { this.scene?.pan(-80); return; }
    if (e.key === 'ArrowRight') { this.scene?.pan(80); return; }
    if (e.key === '+' || e.key === '=') { this.scene?.zoom(1); return; }
    if (e.key === '-') { this.scene?.zoom(-1); return; }
  }

  bindLifecycle(): void {
    let hiddenAt = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
        this.spaceHeld = false; this.holding = false;
        this.save();
        this.audio.suspend();
      } else {
        this.audio.resume();
        const away = (Date.now() - hiddenAt) / 1000;
        if (hiddenAt && this.away) this.away.remaining += away; // laufende Nachrechnung verlaengern
        else if (hiddenAt && away > 60 && this.playing && !EMBED) this.openAway(away);
        else if (hiddenAt && away > 0 && this.playing) this.catchUpSilently(Math.max(0, away - 0.25));
        this.last = performance.now();
      }
    });
    window.addEventListener('pagehide', () => this.save());
    window.addEventListener('blur', () => { this.spaceHeld = false; this.holding = false; });
    // Speicher dauerhaft anfragen: nur nach einer Handlung, einmal je Sitzung
    window.addEventListener('pointerdown', () => { if (this.s.stats.launched > 0) requestPersist(); }, { once: true });
  }

  onLockLost(): void {
    this.save();
    this.playing = false;
    this.el.lockModal?.remove();
    const btn = h('button', { class: 'btn primary', type: 'button' }, t('lock.here'));
    btn.addEventListener('click', async () => {
      await this.lock?.takeOver();
      const fresh = loadGame();
      if (fresh) {
        this.s = fresh.state;
        this.panelSig = ''; this.renderTabs();
        const gone = (Date.now() - fresh.savedAt) / 1000;
        if (gone > 60) this.openAway(gone); else if (gone > 0) this.catchUpSilently(gone);
      }
      this.last = performance.now();
    });
    const m = h('div', { class: 'modal lock', role: 'dialog', 'aria-modal': 'true' }, h('div', { class: 'box' }, h('h2', {}, t('lock.title')), btn));
    document.body.append(m);
    this.el.lockModal = m;
  }

  maybeIosImport(): void {
    const standalone = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone;
    if (!standalone) return;
    const ta = h('textarea', { placeholder: t('menu.importPh'), 'aria-label': t('menu.importPh') });
    const ok = h('button', { class: 'btn primary', type: 'button' }, t('menu.import'));
    const fresh = h('button', { class: 'btn', type: 'button' }, t('save.fresh'));
    const m = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' }, h('div', { class: 'box' }, h('h2', {}, t('save.iosImport')), ta, h('div', { class: 'row' }, ok, fresh)));
    ok.addEventListener('click', async () => { const st = await importText(ta.value); if (st) { this.s = st; m.remove(); this.panelSig = ''; this.applyTheme(); } else this.band(t('menu.importBad')); });
    fresh.addEventListener('click', () => m.remove());
    document.body.append(m);
  }

  // ---------- Taufe ----------
  openChristen(i: number): void {
    if (this.christen || !this.s.slips[i]?.ready) return;
    this.ctx.holdSlip = i;
    const kept = willKeep(this.s, this.ctx, i);
    const wave = h('div', { class: 'wave' });
    const el = h('div', { class: 'christen', role: 'dialog', 'aria-label': t('christen.tap') },
      h('div', { class: 't' }, t('christen.tap')),
      h('div', { class: 'meter' }, h('div', { class: 'zone' }), wave),
      kept ? h('div', { class: 'k' }, t('christen.kept')) : null);
    el.addEventListener('pointerdown', (e) => { e.stopPropagation(); this.christenInput(e.timeStamp); });
    this.el.overlay.append(el);
    this.el.christenWave = wave;
    this.christen = { slip: i, t0: performance.now(), el, kept };
    this.updateChristen(performance.now());
  }

  /** Wellenposition 0 (unten) bis 1 (Scheitel). Scheitel bei t0 + 600 + k*1200 ms. */
  wavePos(dt: number): number {
    const ph = (dt % CHRISTEN.periodMs) / CHRISTEN.periodMs;
    if (this.reducedMotion()) return 1 - Math.abs(ph - 0.5) * 2;
    return (1 - Math.cos(2 * Math.PI * ph)) / 2;
  }

  christenInput(ts: number): void {
    const c = this.christen;
    if (!c) return;
    const dt = ts - c.t0;
    if (dt < 150) return; // derselbe Tipp, der die Messlatte geoeffnet hat
    const off = ((dt - CHRISTEN.periodMs / 2) % CHRISTEN.periodMs + CHRISTEN.periodMs) % CHRISTEN.periodMs;
    const d = Math.min(off, CHRISTEN.periodMs - off);
    const perfect = christenPerfect(d, this.settings.wide) && !c.kept;
    const slip = c.slip;
    this.closeChristen();
    if (launch(this.s, this.ctx, slip, perfect)) {
      if (perfect) { this.sfx('glass'); this.sfx('chord'); this.message(t('christen.perfect'), true); this.haptic([15, 40, 15]); }
    }
  }

  updateChristen(now: number): void {
    const c = this.christen;
    if (!c) return;
    if (!this.s.slips[c.slip]?.ready || now - c.t0 > 4800) { this.closeChristen(); return; }
    const a = this.scene?.anchor({ slip: c.slip });
    if (a) { c.el.style.left = a.x + 'px'; c.el.style.top = Math.max(110, a.y) + 'px'; }
    const pos = this.wavePos(now - c.t0);
    (this.el.christenWave as HTMLElement).style.top = `${(1 - pos) * 66}px`;
  }

  closeChristen(): void {
    this.ctx.holdSlip = undefined;
    this.christen?.el.remove();
    this.christen = null;
  }

  // ---------- Reiter ----------
  visibleTabs(): Tab[] {
    const s = this.s;
    if (!s) return ['yard'];
    const out: Tab[] = ['yard'];
    if (s.firstLaunchAt !== null) out.push('stations');
    if (s.kontor) out.push('fleet', 'chart', 'trading');
    if (s.achievements.length > 0) out.push('logbook');
    return out;
  }

  renderTabs(): void {
    const nav = this.el.tabs;
    if (!nav) return;
    const vis = this.visibleTabs();
    const showTabs = !(this.s && this.s.firstLaunchAt === null && !EMBED);
    nav.hidden = !showTabs;
    if (!vis.includes(this.tab)) this.tab = 'yard';
    nav.replaceChildren(...vis.map((tb, i) => {
      const icon = { yard: ICONS.hammer, stations: ICONS.saw, fleet: ICONS.anchor, chart: ICONS.chart, trading: ICONS.scales, logbook: ICONS.book }[tb];
      const b = h('button', { class: 'tab', role: 'tab', type: 'button', 'aria-selected': String(tb === this.tab && (this.sheetOpen() || this.tab === 'chart')), title: `${t('tab.' + tb)} (${i + 1})` },
        svg(icon), h('span', { class: 'lng' }, t('tab.' + tb)), h('span', { class: 'sht' }, t(`tab.${tb}.s`)));
      if (!this.settings.seenTabs.includes(tb)) b.classList.add('new');
      b.addEventListener('click', () => {
        if (this.layout === 'phone' || this.layout === 'tablet') {
          if (tb === this.tab && this.sheetUp) { this.sheetUp = false; if (tb === 'chart') this.setTab('yard'); else { this.onResize(); this.renderTabs(); } return; }
          this.sheetUp = tb !== 'chart' || this.tab === 'chart';
          if (tb === this.tab) { this.onResize(); this.renderTabs(); return; }
        }
        if (this.layout === 'flat' && tb === this.tab) { this.flatOpen = !this.flatOpen; this.onResize(); return; }
        this.setTab(tb);
      });
      return b;
    }));
  }

  toggleSheet(): void { this.sheetUp = !this.sheetUp; this.onResize(); this.renderTabs(); }

  sheetOpen(): boolean { return this.layout === 'phone' || this.layout === 'tablet' ? this.sheetUp : this.layout === 'flat' ? this.flatOpen : true; }

  setTab(tb: Tab): void {
    this.tab = tb;
    if (!this.settings.seenTabs.includes(tb)) { this.settings.seenTabs.push(tb); this.persistSettings(); }
    if (this.layout === 'flat') this.flatOpen = true;
    this.el.chartWrap.hidden = tb !== 'chart';
    this.el.canvas.hidden = tb === 'chart' || !this.scene;
    this.renderTabs();
    this.panelSig = '';
    this.renderPanel(true);
    this.onResize();
  }

  // ---------- Aktualisieren (10 Hz) ----------
  updateUi(): void {
    if (!this.s) return;
    const s = this.s, L = getLang();
    setText(this.el.money, fmtNum(s.money, L));
    setText(this.el.income, t('hud.income', { v: fmtNum(displayIncome(s), L) }));
    setText(this.el.hud.querySelector('.brand .bn'), t('game.name'));
    setText(this.el.hud.querySelector('.brand .coast'), t('coast.' + s.coast) + (isWinter(s) ? ' · ' + t('coast.winter') : ''));
    setText(this.el.langBtn, getLang() === 'en' ? 'DE' : 'EN');
    this.el.langBtn.setAttribute('aria-label', t('hud.lang'));
    const sb = this.el.soundBtn;
    const want = this.settings.sound ? 'snd' : 'mute';
    if (sb.dataset.k !== want) { sb.dataset.k = want; sb.replaceChildren(svg(this.settings.sound ? ICONS.sound : ICONS.mute)); }
    this.el.compass.hidden = !canPrestige(s);
    this.updateGoalBars();
    this.updateStrip();
    this.updateOverlay();
    this.updateStory();
    this.updateWorld();
    this.renderPanel(false);
    this.updateAria();
    if (this.tabsSig() !== this.el.tabs.dataset.sig) { this.el.tabs.dataset.sig = this.tabsSig(); this.renderTabs(); }
  }

  tabsSig(): string { return this.visibleTabs().join(',') + (this.s.firstLaunchAt === null ? '0' : '1'); }

  updateGoalBars(): void {
    const s = this.s, L = getLang();
    const next = GOALS.find((g) => !s.goals.includes(g.id));
    const gb = this.el.goalBar;
    const phone = this.layout === 'phone';
    if (next) {
      const prev = GOALS[GOALS.indexOf(next) - 1]?.planks ?? 0;
      void prev;
      setText(gb.querySelector('.nm'), t('hud.next', { name: t('goal.' + next.id) }));
      setText(gb.querySelector('.v'), `${fmtNum(s.planksLaid, L)} / ${fmtNum(next.planks, L)}${phone ? '' : ' ' + t('hud.planks')}`);
      setWidth(gb.querySelector('.bar i') as HTMLElement, s.planksLaid / next.planks);
    } else {
      setText(gb.querySelector('.nm'), t('hud.allGoals'));
      setText(gb.querySelector('.v'), '');
      setWidth(gb.querySelector('.bar i') as HTMLElement, 1);
    }
    gb.hidden = s.firstLaunchAt === null;
    const sv = this.el.saveBar;
    const goal = s.goal as BuyId | null;
    if (goal) {
      const p = price(s, goal) ?? 0;
      const rem = (p - s.money) / Math.max(1e-9, displayIncome(s));
      setText(sv.querySelector('.nm'), t('hud.saving', { name: this.buyName(goal) }));
      setText(sv.querySelector('.v'), `${fmtNum(Math.min(s.money, p), L)} / ${fmtNum(p, L)}${p > s.money ? ' · ' + fmtMinutes(rem, L) : ''}`);
      setWidth(sv.querySelector('.bar i') as HTMLElement, s.money / Math.max(1, p));
    }
    sv.hidden = !goal;
    // Handy: ein Balken, Tippen wechselt
    if (phone && goal) {
      const showSave = this.settings.barMode === 'saving';
      toggle(gb, 'alt', showSave);
      toggle(sv, 'alt', !showSave);
      gb.querySelectorAll('.dots i').forEach((d, i) => toggle(d, 'on', i === 0));
      sv.querySelectorAll('.dots i').forEach((d, i) => toggle(d, 'on', i === 1));
    } else {
      toggle(gb, 'alt', false); toggle(sv, 'alt', false);
      gb.querySelectorAll('.dots').forEach((d) => ((d as HTMLElement).hidden = true));
    }
    gb.querySelectorAll('.dots').forEach((d) => ((d as HTMLElement).hidden = !(phone && goal)));
    sv.querySelectorAll('.dots').forEach((d) => ((d as HTMLElement).hidden = !(phone && goal)));
  }

  updateStrip(): void {
    const s = this.s, L = getLang();
    const strip = this.el.strip;
    const max = this.layout === 'phone' ? 3 : 10;
    const n = s.slips.length;
    strip.hidden = s.firstLaunchAt === null && s.stats.launched === 0 && s.slips[0].planks < 1;
    const sig = `${n}|${max}|${s.berths}|${s.tier}|${L}`;
    if (strip.dataset.sig !== sig) {
      strip.dataset.sig = sig;
      strip.replaceChildren();
      for (let i = 0; i < Math.min(n, max); i++) {
        const b = h('button', { class: 'slipcard', type: 'button', role: 'listitem' }, h('span', { class: 'c' }), h('span', { class: 'r num' }), h('div', { class: 'bar' }, h('i')));
        let pressT = 0;
        b.addEventListener('pointerdown', () => { pressT = performance.now(); });
        b.addEventListener('click', () => {
          if (performance.now() - pressT > 550) { this.setTab('yard'); return; }
          if (this.s.slips[i]?.ready) this.openChristen(i); else this.scene?.focusSlip(i);
        });
        b.addEventListener('keydown', (e) => { if (e.key === 'Enter' && this.s.slips[i]?.ready) { e.preventDefault(); this.openChristen(i); } });
        strip.append(b);
      }
      if (n > max) { const more = h('button', { class: 'slipcard more', type: 'button' }, `+${n - max}`); more.addEventListener('click', () => this.setTab('yard')); strip.append(more); }
    }
    const cards = strip.querySelectorAll('.slipcard:not(.more)');
    cards.forEach((el, i) => {
      const sl = s.slips[i];
      if (!sl) return;
      const c = CLASSES[sl.cls];
      setText(el.querySelector('.c'), t('class.' + c.id));
      let r: string;
      if (sl.ready) r = t('yard.ready') + ' ▲';
      else {
        const matFrac = c.planks ? sl.planks / c.planks : 1;
        const timeLeft = Math.max(0, minTime(s, sl.cls) - sl.elapsed);
        r = matFrac < 1 && sl.elapsed >= minTime(s, sl.cls) ? `${fmtInt(sl.planks, L)}/${fmtInt(c.planks, L)}` : fmtTime(timeLeft, L);
      }
      setText(el.querySelector('.r'), r);
      const frac = sl.ready ? 1 : Math.min(c.planks ? sl.planks / c.planks : 1, minTime(s, sl.cls) ? sl.elapsed / minTime(s, sl.cls) : 1);
      setWidth(el.querySelector('.bar i') as HTMLElement, frac);
      toggle(el, 'ready', sl.ready);
      el.setAttribute('aria-label', `${t('yard.slip', { n: i + 1 })}: ${t('class.' + c.id)}, ${r}`);
    });
  }

  updateOverlay(): void {
    const s = this.s;
    const ov = this.el.overlay;
    // Startbild: Name, Zeigehand
    // Zeigehand erst, wenn 4 s lang nicht getippt wurde (am Anfang oder solange noch nichts vom Stapel lief)
    const idle = performance.now() - this.lastSceneTap > 4000;
    const first = s.stats.launched === 0 && idle && !EMBED && !this.christen;
    let hand = ov.querySelector('.hand') as HTMLElement | null;
    if (first) {
      const a = this.scene?.anchor({ slip: 0 });
      if (!hand) { hand = h('div', { class: 'hand' }, h('span', {}, t('hint.tapHammer')), svg(ICONS.hand)); ov.append(hand); }
      if (a) { hand.style.left = (a.x - 24) + 'px'; hand.style.top = (a.y + 44) + 'px'; }
      else { hand.style.left = '60%'; hand.style.top = '60%'; }
    } else hand?.remove();
    // Flaschenpost als Knopf (zusaetzlich zur Trefferpruefung der Szene)
    let bb = ov.querySelector('.bottle-btn') as HTMLElement | null;
    if (s.bottle && !EMBED) {
      const a = this.scene?.anchor({ bottle: true });
      if (!bb) {
        bb = h('button', { class: 'bottle-btn', type: 'button', 'aria-label': t('bottle.label') }, '✉');
        bb.addEventListener('click', (e) => { e.stopPropagation(); takeBottle(this.s, this.ctx); });
        ov.append(bb);
      }
      if (a && a.visible) { bb.hidden = false; bb.style.left = a.x + 'px'; bb.style.top = a.y + 'px'; } else { bb.style.left = '85%'; bb.style.top = '75%'; }
    } else bb?.remove();
    // Auf See / Rueckenwind
    const atSea = s.fleet.filter((x) => x.rem > 0).length;
    const badge = this.el.seaBadge;
    badge.hidden = !s.kontor || this.tab === 'chart' || this.layout === 'phone' && atSea === 0;
    if (!badge.hidden) {
      const recent = s.tailwindLog.filter((x) => x > s.t - 10).length;
      const pct = recent / 10 * 0.05 * 3 / 1 > 0 ? Math.min(1, (recent * 0.05) / 10 * (60 / 45)) : 0;
      void pct;
      // gemessene Beschleunigung: Summe der Rueckenwind-Sekunden je 10 s
      const speed = (recent * 0.05) / 10;
      setText(badge, speed > 0.001 ? t('fleet.badge.wind', { n: atSea, p: fmtPct(speed, getLang()) }) : t('fleet.badge', { n: atSea }));
    }
  }

  updateAria(): void {
    if (Math.floor(this.s.t) % 10 !== 0) return;
    const bn = bottleneck(this.s);
    const label = t('aria.scene', { slips: tn('aria.slips', this.s.slips.length), bottleneck: bn ? t('aria.bn', { name: t('st.' + bn) }) : t('aria.nobn') });
    if (this.el.canvas.getAttribute('aria-label') !== label) this.el.canvas.setAttribute('aria-label', label);
  }

  // ---------- Blatt ----------
  renderPanel(force: boolean): void {
    const sig = this.panelSignature();
    if (!force && sig === this.panelSig) { for (const u of this.panelUpdaters) u(); return; }
    const panel = this.el.panel;
    const scroll = panel.scrollTop;
    const focusKey = (document.activeElement as HTMLElement | null)?.dataset?.key;
    this.panelSig = sig;
    this.panelUpdaters = [];
    panel.replaceChildren();
    if (!this.s) return;
    switch (this.tab) {
      case 'yard': this.panelYard(panel); break;
      case 'stations': this.panelStations(panel); break;
      case 'fleet': this.panelFleet(panel); break;
      case 'chart': this.panelChart(panel); break;
      case 'trading': this.panelTrading(panel); break;
      case 'logbook': this.panelLog(panel); break;
    }
    for (const u of this.panelUpdaters) u();
    panel.scrollTop = scroll;
    if (focusKey) (panel.querySelector(`[data-key="${focusKey}"]`) as HTMLElement | null)?.focus();
  }

  panelSignature(): string {
    const s = this.s;
    if (!s) return '';
    const vis = (['st:carpenter', 'st:woodcutter', 'st:sawpit', 'st:ropewalk', 'berth', 'tier', 'plan', 'tools', 'hammer', 'kontor', 'route', 'mooring', 'pilot', 'fig:foreman', 'fig:shipowner', 'fig:orderbook', 'fig:master'] as BuyId[])
      .map((id) => (isVisible(s, id) ? '1' : '0')).join('');
    return [this.tab, getLang(), this.layout, vis, s.slips.length, s.plans, s.tier, s.figures.join(), s.routes.join(), s.goal ?? '', s.order ? (s.order.accepted ? 'a' : 'o') : '',
      canPrestige(s) ? 'p' : '', s.fleet.length, s.achievements.length, this.routeSel ?? '', s.coast, s.slips.map((x) => `${x.cls}${x.next ?? ''}${x.choice ?? ''}`).join('')].join('|');
  }

  section(parent: HTMLElement, title: string): void { parent.append(h('h3', { class: 'sec' }, title)); }

  header(parent: HTMLElement, title: string, sub = ''): void {
    const qty = this.qtyEl();
    parent.append(h('div', { class: 'ph' }, h('h2', {}, title), sub ? h('span', { class: 'sub' }, sub) : qty));
  }

  qtyEl(): HTMLElement {
    const opts: [number, string, string][] = [[1, 'x1', ''], [10, 'x10', ''], [100, 'x100', 'x100'], [-1, t('qty.max'), '']];
    const box = h('div', { class: 'qty', role: 'group', 'aria-label': 'Quantity' });
    for (const [v, label, cls] of opts) {
      const b = h('button', { type: 'button', class: cls, 'aria-pressed': String(this.settings.qty === v) }, label);
      b.addEventListener('click', () => { this.settings.qty = v; this.persistSettings(); this.renderPanel(true); });
      box.append(b);
    }
    return box;
  }

  buyName(id: BuyId): string {
    const s = this.s;
    if (id.startsWith('st:')) return t('st.' + id.slice(3));
    if (id.startsWith('fig:')) return t('fig.' + id.slice(4));
    switch (id) {
      case 'berth': return t('yard.berth', { n: s.berths + 1 });
      case 'tier': return t('tier.' + TIERS[Math.min(s.tier + 1, TIERS.length - 1)].id);
      case 'plan': return t('yard.plan', { cls: t('class.' + CLASSES[Math.min(s.plans + 1, CLASSES.length - 1)].id) });
      case 'tools': return t('yard.tools', { n: s.tools + 1 });
      case 'hammer': return t('yard.hammer', { n: s.hammer + 1 });
      case 'kontor': return t('yard.kontor');
      case 'route': { const r = routeCost(s); return r ? t('route.' + ROUTES[r.i].id) : ''; }
      case 'mooring': return t('fleet.mooring');
      case 'pilot': return t('fleet.pilot');
    }
    return id;
  }

  /** Kaufkarte mit Preisknopf, Vorschau, Amortisation und Sparziel-Nadel. */
  card(parent: HTMLElement, id: BuyId, o: { fx: () => string; count?: () => string; qty?: boolean; payback?: () => number | null; milestone?: () => { n: number; m: number } | null; bn?: () => boolean; locked?: () => string | null } ): void {
    const s = this.s;
    const L = getLang();
    const nm = h('div', { class: 'nm' }, h('span', { class: 'n' }), h('span', { class: 'cnt num' }));
    const fx = h('div', { class: 'fx' });
    const warn = h('div', { class: 'warn', hidden: true }, t('card.bottleneck'));
    const msBar = h('div', { class: 'bar' }, h('i'));
    const ms = h('div', { class: 'ms', hidden: true }, h('span', { class: 'mt' }), msBar);
    const btn = h('button', { class: 'buy', type: 'button', 'data-key': id }, h('span', { class: 'p' }, coin(), h('span', { class: 'pv' })), h('small', { class: 'q' }));
    const pb = h('div', { class: 'pb', hidden: true });
    const pin = h('button', { class: 'pin', type: 'button', hidden: true });
    const side = h('div', { class: 'side' }, btn, pb, pin);
    const el = h('div', { class: 'card' }, nm, fx, warn, ms, side);
    parent.append(el);
    btn.addEventListener('click', (e) => {
      let q = 1;
      if (o.qty) {
        q = this.settings.qty === -1 ? Math.max(1, maxQty(this.s, id)) : this.settings.qty;
        if (e.shiftKey) q = 10;
        if (e.altKey) q = 100;
      }
      if (buy(this.s, this.ctx, id, q)) { btn.classList.add('pressed'); this.panelSig = ''; }
    });
    pin.addEventListener('click', () => { this.s.goal = this.s.goal === id ? null : id; this.panelSig = ''; });
    const upd = () => {
      const st = this.s;
      if (!isVisible(st, id)) { el.hidden = true; return; }
      el.hidden = false;
      setText(nm.querySelector('.n'), this.buyName(id));
      setText(nm.querySelector('.cnt'), o.count ? o.count() : '');
      setText(fx, o.fx());
      let q = 1;
      if (o.qty) q = this.settings.qty === -1 ? Math.max(1, maxQty(st, id)) : this.settings.qty;
      const p = price(st, id, q);
      const lockedWhy = o.locked ? o.locked() : (isAllowed(st, id) ? null : t('card.locked'));
      const afford = p !== null && p <= st.money && !lockedWhy;
      const saving = st.goal && st.goal !== id && this.settings.qty === -1;
      btn.disabled = !afford || !!saving;
      setText(btn.querySelector('.pv'), p === null ? '—' : fmtNum(p, L));
      let sub = o.qty ? `+${fmtInt(q, L)}` : t('card.buy');
      if (lockedWhy) sub = lockedWhy;
      else if (!afford && p !== null) sub = t('card.in', { t: fmtTime((p - st.money) / Math.max(1e-9, displayIncome(st)), L) });
      setText(btn.querySelector('.q'), sub);
      btn.setAttribute('aria-label', `${this.buyName(id)}, ${p === null ? '' : fmtNum(p, L)}, ${sub}`);
      toggle(el, 'preview', !afford);
      const bnNow = o.bn ? o.bn() : false;
      toggle(el, 'bn', bnNow);
      warn.hidden = !bnNow;
      const m = o.milestone ? o.milestone() : null;
      ms.hidden = !m;
      if (m) { setText(ms.querySelector('.mt'), t('card.milestone', { n: m.n, m: m.m })); setWidth(msBar.querySelector('i') as HTMLElement, m.n / m.m); }
      const pbv = o.payback ? o.payback() : null;
      pb.hidden = pbv === null || !Number.isFinite(pbv);
      if (pbv !== null && Number.isFinite(pbv)) setText(pb, t('card.payback', { t: fmtMinutes(pbv, L).replace('~', '') }));
      const pinnable = !afford && p !== null && ['tier', 'plan', 'route', 'kontor', 'berth', 'tools', 'fig:master', 'fig:shipowner', 'fig:orderbook', 'fig:foreman'].includes(id);
      pin.hidden = !(pinnable || st.goal === id);
      pin.setAttribute('aria-pressed', String(st.goal === id));
      setText(pin, st.goal === id ? t('card.unpin') : t('card.pin'));
    };
    this.panelUpdaters.push(upd);
    void s;
  }

  panelYard(p: HTMLElement): void {
    const s = this.s, L = getLang();
    this.header(p, t('yard.title'));
    if (canPrestige(s)) {
      const gain = chartsGain(s);
      const b = h('button', { class: 'btn acc', type: 'button' }, t('prestige.title'));
      b.addEventListener('click', () => this.openPrestige());
      p.append(h('div', { class: 'prestige-card' }, h('h4', {}, t('prestige.card')),
        h('p', { class: 'note' }, t('prestige.card.fx', { n: gain, a: Math.round(s.charts * 10), b: Math.round((s.charts + gain) * 10) })), b));
    }
    // Erster Kauf direkt in der Werft (Zimmermann), bis die Stationen ihren Reiter haben
    if (s.firstLaunchAt !== null && s.stations.carpenter === 0) {
      this.card(p, 'st:carpenter', { fx: () => t('st.carpenter.fx', { v: fmtNum(1, L) }), count: () => '' });
    }
    // Hellinge mit Klassenwahl
    this.section(p, t('yard.slips') + ` · ${t('tier.' + TIERS[s.tier].id)}`);
    s.slips.forEach((sl, i) => {
      const info = h('div', { class: 'num' });
      const decide = h('button', { class: 'btn small', type: 'button', hidden: true });
      const cls = h('div', { class: 'cls', role: 'group', 'aria-label': t('yard.class') });
      for (let k = 0; k <= s.plans; k++) {
        if (CLASSES[k].tier > s.tier) continue;
        const b = h('button', { type: 'button', 'aria-pressed': String(sl.cls === k && sl.next === null || sl.next === k) }, t('class.' + CLASSES[k].id));
        if (sl.next === k) b.classList.add('next');
        b.addEventListener('click', () => { setSlipClass(this.s, i, k); this.panelSig = ''; });
        cls.append(b);
      }
      decide.addEventListener('click', () => {
        const x = this.s.slips[i];
        x.choice = x.choice === null ? 'keep' : x.choice === 'keep' ? 'sell' : null;
        this.panelSig = '';
      });
      p.append(h('div', { class: 'slipline' }, h('b', {}, t('yard.slip', { n: i + 1 })), info, cls, decide));
      this.panelUpdaters.push(() => {
        const x = this.s.slips[i];
        if (!x) return;
        const c = CLASSES[x.cls];
        let st: string;
        if (x.ready) st = t('yard.ready');
        else if (x.planks < c.planks && x.elapsed >= minTime(this.s, x.cls)) st = t('yard.waitMat');
        else if (x.rig < c.rig && x.planks >= c.planks) st = t('yard.waitRig');
        else st = `${t('yard.building')} · ${fmtTime(Math.max(0, minTime(this.s, x.cls) - x.elapsed), L)}`;
        const nxt = x.next !== null ? ' · ' + t('yard.next', { cls: t('class.' + CLASSES[x.next].id) }) : '';
        setText(info, `${t('class.' + c.id)} · ${fmtInt(x.planks, L)}/${fmtInt(c.planks, L)} · ${st}${nxt}`);
        decide.hidden = !(this.s.kontor && c.cargo > 0);
        setText(decide, `${t('yard.keepRule')}: ${x.choice === 'keep' ? t('yard.decide.keep') : x.choice === 'sell' ? t('yard.decide.sell') : t('yard.decide.auto')}`);
      });
    });
    this.section(p, t('tab.yard'));
    this.card(p, 'berth', { fx: () => t('yard.berth.fx'), payback: () => this.paybackOf('berth') });
    this.card(p, 'tier', { fx: () => t('tier.fx', { n: TIERS[Math.min(s.tier + 1, 3)].maxBerths }) });
    this.card(p, 'plan', {
      fx: () => { const c = CLASSES[Math.min(this.s.plans + 1, 6)]; return t('yard.plan.fx', { p: fmtInt(c.planks, L), v: fmtNum(c.value, L) }); },
      locked: () => { const k = this.s.plans + 1; return k < 7 && CLASSES[k].tier > this.s.tier ? t('yard.plan.needs', { tier: t('tier.' + TIERS[CLASSES[k].tier].id) }) : null; },
    });
    this.card(p, 'hammer', { fx: () => t('yard.hammer.fx', { v: fmtNum(2 ** (this.s.hammer + 1), L) }) });
    this.card(p, 'tools', { fx: () => t('yard.tools.fx') });
    this.card(p, 'kontor', { fx: () => t('yard.kontor.fx') });
    if (isVisible(s, 'fig:foreman') || isVisible(s, 'fig:shipowner') || isVisible(s, 'fig:orderbook') || isVisible(s, 'fig:master') || s.figures.length) {
      this.section(p, t('yard.figures'));
      for (const f of ['foreman', 'shipowner', 'orderbook', 'master'] as const) {
        this.card(p, `fig:${f}`, { fx: () => t(`fig.${f}.fx`, { m: Math.round(this.s.masterPayback / 60) }) });
      }
      if (s.figures.includes('master')) {
        const lab = h('span', { class: 'num' });
        const range = h('input', { type: 'range', min: '5', max: '60', step: '5', value: String(Math.round(s.masterPayback / 60)), 'aria-label': t('yard.master.slider') }) as HTMLInputElement;
        range.addEventListener('input', () => { this.s.masterPayback = Number(range.value) * 60; });
        const on = h('input', { type: 'checkbox' }) as HTMLInputElement;
        on.checked = s.masterOn;
        on.addEventListener('change', () => { this.s.masterOn = on.checked; });
        p.append(h('div', { class: 'card' }, h('div', {}, h('div', { class: 'nm' }, t('fig.master')), h('label', { class: 'toggle' }, on, t('yard.master.on')), h('div', { class: 'fx' }, t('yard.master.slider'), ' ', lab), range)));
        this.panelUpdaters.push(() => setText(lab, `${Math.round(this.s.masterPayback / 60)} min`));
      }
    }
  }

  paybackOf(id: 'berth' | `st:${StationId}`): number | null {
    const c = yardCandidates(this.s).find((x) => x.id === id);
    return c ? payback(c) : null;
  }

  panelStations(p: HTMLElement): void {
    const s = this.s, L = getLang();
    this.header(p, t('tab.stations'));
    const sum = h('summary');
    const flow = h('div', { class: 'flow' });
    const det = h('details', { class: 'chainbar' }, sum, flow, h('div', { class: 'note stock' }));
    if (this.layout !== 'phone') det.setAttribute('open', '');
    p.append(det);
    this.panelUpdaters.push(() => {
      const st = this.s;
      const bn = bottleneck(st);
      sum.replaceChildren(h('span', {}, t('stations.chain', { v: fmtNum(chainRate(st), L) })), ' · ',
        bn ? h('span', { class: 'bnw' }, t('stations.bottleneck', { name: t('st.' + bn) })) : h('span', {}, st.driftwood > 0 ? t('stations.driftwood', { v: fmtInt(st.driftwood, L) }) : t('stations.balanced')), this.layout === 'phone' ? ' ▾' : '');
      flow.replaceChildren(...(['woodcutter', 'sawpit', 'carpenter'] as StationId[]).map((x) => h('div', { class: bn === x ? 'bn' : '' }, t('st.' + x), h('br'), `${fmtNum(stationRate(st, x), L)}/s`)));
      const cap = storageCap(st);
      const full = st.driftwood <= 0 && st.stockP >= cap.p - 1e-6;
      setText(det.querySelector('.stock'), t('stations.stock', { p: fmtNum(st.stockP, L), r: fmtNum(st.stockR, L) }) + (full ? ' · ' + t('stations.export') : ''));
    });
    if (s.figures.includes('foreman')) {
      const b = h('button', { class: 'btn primary', type: 'button', 'data-key': 'balance' }, t('stations.balance'));
      b.addEventListener('click', () => {
        const q = this.settings.qty === -1 ? 1000 : this.settings.qty;
        if (balanceChain(this.s, this.ctx, q) > 0) this.sfx('pluck');
      });
      p.append(h('div', { class: 'row' }, b));
    }
    for (const st of ['woodcutter', 'sawpit', 'carpenter', 'ropewalk'] as StationId[]) {
      this.card(p, `st:${st}`, {
        fx: () => t(`st.${st}.fx`, { v: fmtNum(stationRate(this.s, st), L) }),
        count: () => t('card.owned', { n: fmtInt(this.s.stations[st], L) }),
        qty: true,
        payback: () => this.paybackOf(`st:${st}`),
        milestone: () => { const m = nextMilestone(this.s.stations[st]); return m ? { n: this.s.stations[st], m } : null; },
        bn: () => bottleneck(this.s) === st,
      });
    }
    void STATIONS; void milestonesReached;
  }

  routeList(p: HTMLElement): void {
    const s = this.s, L = getLang();
    for (const r of s.routes) {
      const el = h('button', { class: 'route', type: 'button' });
      el.classList.toggle('sel', this.routeSel === r);
      el.addEventListener('click', () => { this.routeSel = this.routeSel === r ? null : r; this.panelSig = ''; });
      const top = h('div', { class: 'top' }, h('span', {}, t('route.' + ROUTES[r].id)), h('span', { class: 'num pc' }));
      const bar = h('div', { class: 'bar' }, h('i'));
      const meta = h('div', { class: 'meta' });
      el.append(top, bar, meta);
      p.append(el);
      this.panelUpdaters.push(() => {
        const st = this.s;
        const { d, N } = routeParams(st, r);
        const Lr = routeLoad(st, r);
        const fill = 1 - Math.exp(-Lr / N);
        const ships = st.fleet.filter((x) => x.target === r).length;
        const inc = fleetRouteIncome(st, r);
        const top2 = Math.max(...st.slips.map((x) => x.cls));
        const plus = (routeYieldWith(st, r, Lr + cargoOf(st, top2)) - routeYieldWith(st, r, Lr)) * revenueFactor(st);
        setText(top.querySelector('.pc'), fill >= 0.995 ? t('chart.full') : fmtPct(fill, L));
        setWidth(bar.querySelector('i') as HTMLElement, fill);
        const want = routeWantsShip(st, r);
        toggle(bar, 'acc', want);
        toggle(el, 'low', want);
        setText(meta, `${t('fleet.route.ships', { n: ships, v: fmtNum(inc, L) })} · ${fmtTime(d, L)}` + (CLASSES[top2].cargo > 0 ? ` · ${t('fleet.route.plus', { cls: t('class.' + CLASSES[top2].id), v: fmtNum(plus, L) })}` : ''));
      });
    }
    this.card(p, 'route', {
      fx: () => { const rc = routeCost(this.s); if (!rc) return ''; const { d, N } = routeParams(this.s, rc.i); return t('fleet.route.new.fx', { d: fmtTime(d, L), n: fmtNum(N, L) }); },
    });
  }

  panelFleet(p: HTMLElement): void {
    const s = this.s, L = getLang();
    this.header(p, t('fleet.title'));
    this.section(p, t('fleet.routes'));
    this.routeList(p);
    this.section(p, t('fleet.moorings', { n: s.fleet.length, m: s.moorings }));
    this.card(p, 'mooring', {
      fx: () => t('fleet.mooring.fx'), qty: true,
      count: () => `${this.s.fleet.length}/${this.s.moorings}`,
      payback: () => {
        const st = this.s;
        const top = Math.max(...st.slips.map((x) => x.cls));
        if (CLASSES[top].cargo <= 0) return null;
        const g = fleetIncome(st, st.fleet.map((x) => x.cls).concat([top])) - fleetIncome(st);
        const cost = mooringCost(st) + CLASSES[top].value * st.market[top] * revenueFactor(st) + captainCost(st, top);
        return g > 0 ? cost / g : null;
      },
    });
    this.card(p, 'pilot', { fx: () => t('fleet.pilot.fx'), count: () => t('card.owned', { n: this.s.pilots }) });
    const keep = h('input', { type: 'checkbox' }) as HTMLInputElement;
    keep.checked = s.keepNew;
    keep.addEventListener('change', () => { this.s.keepNew = keep.checked; });
    p.append(h('label', { class: 'toggle' }, keep, t('fleet.keepNew')));
    if (s.figures.includes('orderbook')) {
      const up = h('input', { type: 'checkbox' }) as HTMLInputElement;
      up.checked = s.orderbook.upgrade;
      up.addEventListener('change', () => { this.s.orderbook.upgrade = up.checked; });
      p.append(h('label', { class: 'toggle' }, up, t('fleet.upgrade')));
    }
    const rd = h('button', { class: 'btn small', type: 'button' }, t('fleet.redistribute'));
    rd.addEventListener('click', () => { redistribute(this.s); this.panelSig = ''; });
    p.append(h('div', { class: 'row' }, rd));
    if (!s.fleet.length) { p.append(h('p', { class: 'note' }, t('fleet.empty'))); return; }
    // Schiffe nach Klasse
    const by = new Map<number, number[]>();
    s.fleet.forEach((sh, j) => { by.set(sh.cls, [...(by.get(sh.cls) ?? []), j]); });
    for (const [cls, list] of [...by.entries()].sort((a, b) => b[0] - a[0])) {
      const info = h('span', { class: 'num' });
      const ret = h('button', { class: 'btn small', type: 'button' }, t('fleet.retire'));
      ret.title = t('fleet.retire.fx', { v: fmtNum(CLASSES[cls].value * 0.5, L) });
      ret.addEventListener('click', () => {
        const j = this.s.fleet.findIndex((x) => x.cls === cls && x.rem <= 0) >= 0 ? this.s.fleet.findIndex((x) => x.cls === cls && x.rem <= 0) : this.s.fleet.findIndex((x) => x.cls === cls);
        if (j >= 0) { retireShip(this.s, this.ctx, j); this.panelSig = ''; }
      });
      const sel = h('select', { 'aria-label': t('fleet.routes') }) as HTMLSelectElement;
      for (const r of s.routes) sel.append(h('option', { value: String(r) }, t('route.' + ROUTES[r].id)));
      sel.value = String(s.fleet[list[0]].target);
      sel.addEventListener('change', () => { for (const sh of this.s.fleet) if (sh.cls === cls) assignShip(this.s, sh.id, Number(sel.value)); });
      p.append(h('div', { class: 'shipgrp' }, h('b', {}, `${list.length} × ${t('class.' + CLASSES[cls].id)}`), info, sel, ret));
      this.panelUpdaters.push(() => {
        const sea = this.s.fleet.filter((x) => x.cls === cls && x.rem > 0).length;
        setText(info, `${sea} ${t('fleet.atSea')}`);
      });
    }
  }

  panelChart(p: HTMLElement): void {
    this.header(p, t('fleet.routes'));
    this.routeList(p);
  }

  panelTrading(p: HTMLElement): void {
    const s = this.s, L = getLang();
    this.header(p, t('trade.title'), t('coast.' + s.coast));
    this.section(p, t('trade.order'));
    const o = s.order;
    if (o) {
      const txt = h('div', { class: 'nm' }, t('trade.order.text', { n: o.count, cls: t('class.' + CLASSES[o.cls].id) }));
      const rew = h('div', { class: 'fx' }, t('trade.order.reward', { v: fmtNum(o.reward, L) }));
      const prog = h('div', { class: 'fx num' });
      const box = h('div', { class: 'card' }, h('div', {}, txt, rew, prog));
      if (!o.accepted) {
        const a = h('button', { class: 'btn primary small', type: 'button' }, t('trade.order.accept'));
        const d = h('button', { class: 'btn small', type: 'button' }, t('trade.order.decline'));
        a.addEventListener('click', () => { answerOrder(this.s, true); this.panelSig = ''; });
        d.addEventListener('click', () => { answerOrder(this.s, false); this.panelSig = ''; });
        box.append(h('div', { class: 'side' }, a, d));
      }
      p.append(box);
      this.panelUpdaters.push(() => { const x = this.s.order; if (x && x.accepted) setText(prog, t('trade.order.progress', { d: x.done, n: x.count, t: fmtTime(x.until - this.s.t, L) })); });
    } else p.append(h('p', { class: 'note' }, t('trade.order.none')));
    this.section(p, t('trade.market'));
    const kv = h('div', { class: 'kv' });
    p.append(kv);
    this.panelUpdaters.push(() => {
      const st = this.s;
      const rows: Node[] = [];
      for (let k = 0; k <= st.plans; k++) { rows.push(h('span', {}, t('class.' + CLASSES[k].id)), h('span', { class: 'v' }, fmtPct(st.market[k], L))); }
      kv.replaceChildren(...rows);
    });
    this.section(p, t('trade.earned'));
    const kv2 = h('div', { class: 'kv' });
    p.append(kv2);
    this.panelUpdaters.push(() => {
      const st = this.s.stats;
      kv2.replaceChildren(h('span', {}, t('trade.sale')), h('span', { class: 'v' }, fmtNum(st.earnedSale, L)),
        h('span', {}, t('trade.freight')), h('span', { class: 'v' }, fmtNum(st.earnedFreight, L)),
        h('span', {}, t('trade.export')), h('span', { class: 'v' }, fmtNum(st.earnedExport, L)));
    });
  }

  panelLog(p: HTMLElement): void {
    const s = this.s, L = getLang();
    this.header(p, t('log.title'), t('log.achievements', { n: s.achievements.length, m: ACHIEVEMENTS.length }));
    this.section(p, t('log.stats'));
    const kv = h('div', { class: 'kv' });
    p.append(kv);
    this.panelUpdaters.push(() => {
      const st = this.s;
      const rows: [string, string][] = [
        ['log.stat.launched', fmtInt(st.stats.launched, L)], ['log.stat.perfect', fmtInt(st.stats.perfect, L)],
        ['log.stat.taps', fmtInt(st.stats.taps, L)], ['log.stat.trips', fmtInt(st.stats.trips, L)],
        ['log.stat.planks', fmtNum(st.planksLaid, L)], ['log.stat.time', fmtTime(st.t, L)],
        ['log.stat.income', fmtNum(displayIncome(st), L) + '/s'], ['log.stat.lifetime', fmtNum(st.lifetimeAll, L)],
        ['log.stat.charts', fmtInt(st.charts, L)], ['log.stat.coast', t('coast.' + st.coast)],
      ];
      kv.replaceChildren(...rows.flatMap(([k, v]) => [h('span', {}, t(k)), h('span', { class: 'v' }, v)]));
    });
    const seen = storyOf(s).seen;
    const letters = LINES.filter((l) => seen.includes(l.id));
    if (letters.length) {
      this.section(p, t('log.letters'));
      p.append(h('div', { class: 'letters' }, ...letters.slice().reverse().map((l) => h('p', {}, h('b', {}, l.kind === 'letter' ? t('story.who.' + l.who) : t('story.marit')), t('story.' + l.id)))));
    }
    this.section(p, t('log.achievements', { n: s.achievements.length, m: ACHIEVEMENTS.length }));
    p.append(h('div', { class: 'ach' }, ...ACHIEVEMENTS.map((a) => h('div', { class: s.achievements.includes(a.id) ? 'on' : '' }, t('ach.' + a.id)))));
  }

  // ---------- Erzaehlung, Aufgaben, Schilder ----------
  updateStory(): void {
    const s = this.s, L = getLang();
    if (EMBED) return;
    storyOf(s);
    // Aufgabenzeile: angeheftetes Sparziel geht vor (steht dann in der Sparleiste)
    const q = currentQuest(s);
    const qe = this.el.quest;
    qe.hidden = !q;
    if (q && !qe.hidden) {
      setText(qe.querySelector('.ch'), t('chapter.n', { n: q.chapter + 1 }));
      const cost = q.cost !== null && !q.step.done(s) ? ` · ${fmtNum(q.cost, L)}` : '';
      setText(qe.querySelector('.tx'), t('quest.' + q.step.id) + cost);
      setText(qe.querySelector('.pg'), q.progress ? `${fmtInt(q.progress[0], L)}/${fmtInt(q.progress[1], L)}` : '');
    }
    // Kapitel geschafft: Stempel
    for (const c of newlyCompleted(s)) {
      if (s.stats.launched === 0) continue;
      const st = h('div', { class: 'stamp', role: 'status' }, t('chapter.done', { n: c + 1 }), h('small', {}, t('chapter.' + CHAPTERS[c].id)));
      this.el.overlay.append(st);
      this.sfx('bell');
      setTimeout(() => st.remove(), 2600);
    }
    // Zettel: einer zur Zeit, mit Abstand
    const now = performance.now();
    if (now < this.noteUntil || now < this.storyNext || this.christen || this.away) return;
    const line = dueLine(s);
    if (!line) return;
    markSeen(s, line.id);
    this.showNote(line.kind, line.kind === 'letter' ? t('story.who.' + line.who) : t('story.marit'), t('story.' + line.id));
  }

  showNote(kind: 'marit' | 'letter', who: string, text: string): void {
    const ov = this.el.overlay;
    ov.querySelectorAll('.marit').forEach((x) => x.remove());
    const n = h('div', { class: 'marit' + (kind === 'letter' ? ' letter' : ''), role: 'status' }, svg(kind === 'letter' ? ICONS.letter : ICONS.marit), h('div', {}, h('b', {}, who), text));
    const ovTop = ov.getBoundingClientRect().top;
    const q = this.el.quest, qr = q && !q.hidden ? q.getBoundingClientRect() : null;
    const below = Math.max(this.el.hud.getBoundingClientRect().bottom, qr && qr.height ? qr.bottom : 0);
    n.style.top = Math.max(8, below - ovTop + 8) + 'px';
    ov.append(n);
    const dur = Math.max(5000, text.length * 70);
    this.noteUntil = performance.now() + dur;
    this.storyNext = this.noteUntil + 1500;
    setTimeout(() => n.classList.add('out'), dur);
    setTimeout(() => n.remove(), dur + 400);
    this.liveQueue.push(text);
    setText(this.el.live, text);
  }

  openChapters(): void {
    const s = this.s, L = getLang();
    const q = currentQuest(s);
    const cur = q ? q.chapter : CHAPTERS.length - 1;
    const box = h('div', { class: 'box chapters' });
    const close = h('button', { class: 'btn small', type: 'button' }, t('menu.close'));
    const m = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('chapter.n', { n: cur + 1 }) }, box);
    close.addEventListener('click', () => m.remove());
    m.addEventListener('click', (e) => { if (e.target === m) m.remove(); });
    box.append(h('h2', {}, t('chapter.n', { n: cur + 1 }) + ': ' + t('chapter.' + CHAPTERS[cur].id)));
    const ul = h('ul', { class: 'steps' });
    for (const st of CHAPTERS[cur].steps) {
      const done = st.done(s);
      const pg = st.n && !done ? ` (${st.n(s).map((x) => fmtInt(x, L)).join('/')})` : '';
      ul.append(h('li', { class: done ? 'done' : '' }, (done ? '✓ ' : '○ ') + t('quest.' + st.id) + pg));
    }
    box.append(ul);
    box.append(h('p', { class: 'note' }, CHAPTERS.map((c, i) => (i < cur ? '✓ ' : i === cur ? '▸ ' : '· ') + t('chapter.' + c.id)).join('   ')));
    box.append(close);
    document.body.append(m);
    close.focus();
  }

  /** Kartuschen ueber den Rumpfen und Kaufschilder in der Welt (Handy, Tablet, quer). */
  updateWorld(): void {
    const s = this.s, L = getLang();
    const ov = this.el.overlay;
    const worldUi = !EMBED && this.scene && this.tab !== 'chart' && (this.layout === 'phone' || this.layout === 'tablet' || this.layout === 'flat');
    // Kartuschen
    const want = worldUi ? s.slips.length : 0;
    let carts = [...ov.querySelectorAll('.slipcart')] as HTMLElement[];
    if (carts.length !== want) {
      carts.forEach((c) => c.remove());
      carts = [];
      for (let i = 0; i < want; i++) {
        const b = h('button', { class: 'slipcart', type: 'button' }, h('span', { class: 'c' }), h('span', { class: 'r' }));
        b.addEventListener('click', (e) => { e.stopPropagation(); if (this.s.slips[i]?.ready) this.openChristen(i); else this.scene?.focusSlip(i); });
        ov.append(b); carts.push(b);
      }
    }
    carts.forEach((el, i) => {
      const sl = s.slips[i];
      const a = sl ? this.scene!.anchor({ slip: i, top: true }) : null;
      const show = !!a && a.visible && a.x > 30 && a.x < this.el.sceneWrap.clientWidth - 30 && a.y > 90 && (s.stats.launched > 0 || sl!.planks > 0);
      el.hidden = !show;
      if (!show || !sl) return;
      el.style.left = a!.x + 'px'; el.style.top = a!.y + 'px';
      const c = CLASSES[sl.cls];
      setText(el.querySelector('.c'), t('class.' + c.id));
      let r: string;
      if (sl.ready) r = t('yard.ready') + ' ▲';
      else if (sl.planks < c.planks) r = `${fmtInt(sl.planks, L)}/${fmtInt(c.planks, L)}`;
      else r = fmtTime(Math.max(0, minTime(s, sl.cls) - sl.elapsed), L);
      setText(el.querySelector('.r'), r);
      toggle(el, 'ready', sl.ready);
      el.setAttribute('aria-label', `${t('yard.slip', { n: i + 1 })}: ${t('class.' + c.id)}, ${r}`);
    });
    // Schilder: hoechstens 3, nach Vorrang
    const signs: { id: BuyId; at: Parameters<SceneApi['anchor']>[0] }[] = [];
    if (worldUi && s.stats.launched > 0) {
      const q = currentQuest(s);
      const where = (id: BuyId): Parameters<SceneApi['anchor']>[0] | null => {
        if (id.startsWith('st:')) return { station: id.slice(3) as StationId };
        if (id === 'berth') return { slip: s.berths, top: true };
        if (id === 'plan' || id === 'tier') return { slip: 0, top: true };
        if (id === 'tools' || id === 'hammer') return { station: 'carpenter' };
        if (id === 'kontor') return { kontor: true };
        return null;
      };
      const add = (id: BuyId) => { const at = where(id); if (at && isVisible(s, id) && !signs.some((x) => x.id === id)) signs.push({ id, at }); };
      if (q?.step.buy) add(q.step.buy);
      if (s.stations.carpenter < 10 && isVisible(s, 'st:carpenter')) add('st:carpenter');
      const bn = s.gifted ? bottleneck(s) : null;
      if (bn) add(`st:${bn}` as BuyId);
      if (isVisible(s, 'hammer') && s.hammer < HAMMER.length && s.money >= (price(s, 'hammer') ?? Infinity)) add('hammer');
    }
    const shown = signs.slice(0, 3);
    const existing = new Map([...ov.querySelectorAll('.sign')].map((x) => [(x as HTMLElement).dataset.id!, x as HTMLElement]));
    for (const [id, el] of existing) if (!shown.some((x) => x.id === id)) el.remove();
    const placed: { x: number; y: number }[] = [];
    for (const sg of shown) {
      let el = existing.get(sg.id);
      if (!el) {
        el = h('button', { class: 'sign', type: 'button', 'data-id': sg.id, 'data-hit': '1' }, h('span', { class: 'chains' }), h('span', { class: 'board' }, h('span', { class: 'nm' }), h('span', { class: 'seal' }, coin(), h('span', { class: 'p' }))));
        const id = sg.id;
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          if (performance.now() - this.lastSceneTap < 300) return;
          if (buy(this.s, this.ctx, id, 1)) { this.sfx('pluck'); this.haptic(8); this.panelSig = ''; }
          else this.sfx('hammerSoft');
        });
        ov.append(el);
      }
      const a = this.scene!.anchor(sg.at);
      if (!a || !a.visible) { el.hidden = true; continue; }
      let x = a.x, y = a.y - 6;
      // Ausweichen nach oben, wenn ein anderes Schild zu nah ist
      for (const p of placed) if (Math.abs(p.x - x) < 150 && Math.abs(p.y - y) < 62) y = p.y - 64;
      const W = this.el.sceneWrap.clientWidth;
      x = Math.max(80, Math.min(W - 80, x));
      if (y < 120) y = 120;
      placed.push({ x, y });
      el.hidden = false;
      el.style.left = Math.round(x) + 'px'; el.style.top = Math.round(y) + 'px';
      const pr = price(s, sg.id) ?? 0;
      setText(el.querySelector('.nm'), this.buyName(sg.id));
      setText(el.querySelector('.p'), fmtNum(pr, L));
      const can = s.money >= pr && isAllowed(s, sg.id);
      toggle(el, 'can', can);
      (el.querySelector('.seal') as HTMLElement).style.setProperty('--fill', `${Math.round(Math.min(1, pr ? s.money / pr : 1) * 100)}%`);
      el.setAttribute('aria-label', `${this.buyName(sg.id)}, ${fmtNum(pr, L)}`);
    }
  }

  // ---------- Neue Kueste ----------
  openPrestige(): void {
    const s = this.s, L = getLang();
    const gain = chartsGain(s);
    const nc = nextCoast(s);
    const picks: Record<number, HeirloomId> = {};
    const box = h('div', { class: 'box' });
    const m = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('prestige.title') }, box);
    box.append(h('h2', {}, t('prestige.title')));
    if (!canPrestige(s)) {
      const need = (s.charts + 10) ** 2 * 300000;
      box.append(h('p', { class: 'note' }, t('prestige.locked', { n: Math.max(1, s.charts + 10 - chartsTotal(s.lifetimeAll)) })), h('p', { class: 'num' }, `${fmtNum(s.lifetimeAll, L)} / ${fmtNum(need, L)}`));
    } else {
      box.append(h('p', { class: 'num' }, t('prestige.card.fx', { n: gain, a: Math.round(s.charts * 10), b: Math.round((s.charts + gain) * 10) })));
      let endlessCoast: CoastId = s.coast;
      if (nc.endless) {
        box.append(h('h3', {}, t('prestige.endless')));
        const seg = h('div', { class: 'seg' });
        for (const c of COASTS) {
          const b = h('button', { type: 'button', 'aria-pressed': String(c === endlessCoast) }, t('coast.' + c));
          b.addEventListener('click', () => { endlessCoast = c; seg.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); });
          seg.append(b);
        }
        box.append(seg);
      } else {
        box.append(h('h3', {}, t('coast.' + nc.coast)), h('p', { class: 'note' }, t('prestige.rule', { coast: t('coast.' + nc.coast) }) + ': ' + t(`coast.${nc.coast}.rule`)));
      }
      for (const th of pendingThresholds(s)) {
        const opts = heirloomOptions(th);
        picks[th] = opts[0];
        box.append(h('h3', {}, t('prestige.heirloom', { n: th })));
        const grid = h('div', { class: 'heir' });
        for (const o of opts) {
          const b = h('button', { type: 'button', 'aria-pressed': String(picks[th] === o) }, h('b', {}, t('heir.' + o)), h('span', {}, t(`heir.${o}.fx`)));
          b.addEventListener('click', () => { picks[th] = o; grid.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); });
          grid.append(b);
        }
        box.append(grid);
      }
      box.append(h('p', { class: 'note' }, t('prestige.keep')), h('p', { class: 'note' }, t('prestige.reset')));
      const go = h('button', { class: 'btn primary', type: 'button' }, t('prestige.confirm'));
      go.addEventListener('click', () => {
        m.remove();
        this.s = newCoast(this.s, picks, endlessCoast);
        this.sfx('bell');
        this.applyTheme();
        this.applyAudio();
        this.tab = 'yard';
        this.renderTabs();
        this.panelSig = '';
        this.save();
        this.message(t('coast.' + this.s.coast) + ' · ' + t(`coast.${this.s.coast}.rule`), true);
      });
      box.append(h('div', { class: 'row' }, go));
    }
    const cancel = h('button', { class: 'btn', type: 'button' }, t('prestige.cancel'));
    cancel.addEventListener('click', () => m.remove());
    box.append(h('div', { class: 'row' }, cancel));
    document.body.append(m);
  }

  // ---------- Menue ----------
  openMenu(): void {
    const st = this.settings;
    const box = h('div', { class: 'box' });
    const m = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('menu.title') }, box);
    m.addEventListener('click', (e) => { if (e.target === m) m.remove(); });
    const close = h('button', { class: 'btn', type: 'button' }, t('menu.close'));
    close.addEventListener('click', () => m.remove());
    box.append(h('div', { class: 'ph' }, h('h2', {}, t('menu.title')), close));
    const seg = (label: string, opts: [string, string][], cur: string, on: (v: string) => void) => {
      const s = h('div', { class: 'seg', role: 'group', 'aria-label': label });
      for (const [v, l] of opts) {
        const b = h('button', { type: 'button', 'aria-pressed': String(v === cur) }, l);
        b.addEventListener('click', () => { on(v); s.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); });
        s.append(b);
      }
      box.append(h('h3', {}, label), s);
    };
    seg(t('menu.language'), [['en', 'English'], ['de', 'Deutsch']], getLang(), (v) => { if (v !== getLang()) { m.remove(); this.switchLang(); } });
    seg(t('menu.theme'), [['auto', t('menu.theme.auto')], ['day', t('menu.theme.day')], ['night', t('menu.theme.night')]], st.theme, (v) => { st.theme = v as Settings['theme']; this.applyTheme(); this.persistSettings(); });
    box.append(h('h3', {}, t('menu.accent')));
    const sw = h('div', { class: 'swatches' });
    const cb = h('button', { class: 'btn small', type: 'button', 'aria-pressed': String(st.accent === 'coast') }, t('menu.accent.coast'));
    cb.addEventListener('click', () => { st.accent = 'coast'; this.applyTheme(); this.persistSettings(); m.remove(); this.openMenu(); });
    sw.append(cb);
    for (const [name, hex] of Object.entries(ACCENTS)) {
      const b = h('button', { type: 'button', 'aria-label': name, 'aria-pressed': String(st.accent === name), title: name });
      b.style.background = hex;
      b.addEventListener('click', () => { st.accent = name; this.applyTheme(); this.persistSettings(); sw.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); });
      sw.append(b);
    }
    box.append(sw);
    const tog = (label: string, val: boolean, on: (v: boolean) => void) => {
      const i = h('input', { type: 'checkbox' }) as HTMLInputElement;
      i.checked = val;
      i.addEventListener('change', () => on(i.checked));
      box.append(h('label', { class: 'toggle' }, i, label));
    };
    box.append(h('h3', {}, t('menu.sound')));
    tog(t('menu.sound'), st.sound, (v) => { st.sound = v; this.applyAudio(); this.persistSettings(); });
    for (const k of ['master', 'fx', 'ambience'] as const) {
      const r = h('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(st.vol[k]), 'aria-label': t('menu.vol.' + k) }) as HTMLInputElement;
      r.addEventListener('input', () => { st.vol[k] = Number(r.value); this.applyAudio(); this.persistSettings(); });
      box.append(h('label', { class: 'fx' }, t('menu.vol.' + k)), r);
    }
    tog(t('menu.rhythm'), st.rhythm, (v) => { st.rhythm = v; this.applyAudio(); this.persistSettings(); });
    box.append(h('h3', {}, t('menu.theme')));
    tog(t('menu.motion'), this.reducedMotion(), (v) => { st.motion = v; this.persistSettings(); this.onResize(); });
    tog(t('menu.calm'), st.calm, (v) => { st.calm = v; this.persistSettings(); this.onResize(); });
    tog(t('menu.wide'), st.wide, (v) => { st.wide = v; this.persistSettings(); });
    if ('vibrate' in navigator) tog(t('menu.haptics'), st.haptics, (v) => { st.haptics = v; this.persistSettings(); });
    const zi = h('button', { class: 'btn small', type: 'button' }, t('menu.zoomIn'));
    const zo = h('button', { class: 'btn small', type: 'button' }, t('menu.zoomOut'));
    zi.addEventListener('click', () => this.scene?.zoom(1));
    zo.addEventListener('click', () => this.scene?.zoom(-1));
    box.append(h('div', { class: 'row' }, zi, zo));
    // Spielstand
    box.append(h('h3', {}, t('menu.save')));
    const ta = h('textarea', { placeholder: t('menu.importPh'), 'aria-label': t('menu.importPh') }) as HTMLTextAreaElement;
    const exp = h('button', { class: 'btn small', type: 'button' }, t('menu.export'));
    const copy = h('button', { class: 'btn small', type: 'button' }, t('menu.copy'));
    const dl = h('button', { class: 'btn small', type: 'button' }, t('menu.download'));
    const imp = h('button', { class: 'btn small', type: 'button' }, t('menu.import'));
    const file = h('input', { type: 'file', accept: '.txt,text/plain', 'aria-label': t('menu.import') }) as HTMLInputElement;
    exp.addEventListener('click', async () => { ta.value = await exportText(this.s); ta.select(); });
    copy.addEventListener('click', async () => { if (!ta.value) ta.value = await exportText(this.s); try { await navigator.clipboard.writeText(ta.value); setText(copy, t('menu.copied')); } catch { ta.select(); } });
    dl.addEventListener('click', async () => {
      const txt = ta.value || await exportText(this.s);
      const url = URL.createObjectURL(new Blob([txt], { type: 'text/plain' }));
      const a = h('a', { href: url, download: 'keel-and-plank-save.txt' });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    });
    imp.addEventListener('click', async () => {
      const stt = await importText(ta.value);
      if (!stt) { this.band(t('menu.importBad')); return; }
      if (performance.now() - this.importArm > 4000) { this.importArm = performance.now(); setText(imp, t('menu.importConfirm')); return; }
      keepPreImport(this.s);
      this.s = stt; this.save(); this.applyTheme(); this.renderTabs(); this.panelSig = ''; m.remove(); this.band(t('menu.importOk'));
    });
    file.addEventListener('change', async () => { const f = file.files?.[0]; if (f) ta.value = await f.text(); });
    box.append(ta, h('div', { class: 'row' }, exp, copy, dl, imp), file);
    if (/iPhone|iPad|iPod/.test(navigator.userAgent) && !window.matchMedia?.('(display-mode: standalone)').matches) box.append(h('p', { class: 'note' }, t('save.ios')));
    const hints = h('button', { class: 'btn small', type: 'button' }, t('menu.hints'));
    hints.addEventListener('click', () => { st.hints = {}; this.persistSettings(); });
    const reset = h('button', { class: 'btn small', type: 'button' }, t('menu.reset'));
    reset.addEventListener('click', () => {
      if (performance.now() - this.resetArm > 4000) { this.resetArm = performance.now(); setText(reset, t('menu.resetConfirm')); return; }
      keepPreImport(this.s);
      deleteGame();
      this.s = createState((Date.now() & 0x7fffffff) || 1);
      this.settings.seenTabs = ['yard']; this.settings.hints = {}; this.persistSettings();
      this.applyTheme(); this.renderTabs(); this.panelSig = ''; m.remove(); this.save();
    });
    box.append(h('div', { class: 'row' }, hints, reset), h('p', { class: 'note' }, t('menu.about')));
    document.body.append(m);
    close.focus();
  }

  // ---------- Vorschau-Modus ----------
  embedT = 0;
  embedDemo(now: number): void {
    if (now - this.embedT < 330) return;
    this.embedT = now;
    const s = this.s;
    if (s.t > 20) { this.s = createState(42); return; }
    tap(s, this.ctx);
  }
}

// kleine Hilfen fuer die Routenkarte
function routeYieldWith(s: GameState, r: number, L: number): number {
  const { d, p, N } = routeParams(s, r);
  return p * N * (1 - Math.exp(-L / N)) / d;
}
function fleetRouteIncome(s: GameState, r: number): number {
  return routeYieldWith(s, r, routeLoad(s, r)) * revenueFactor(s);
}

void HAMMER;
