// Nur mit ?debug=1: Zeitraffer, Taler geben, mit dem Testspieler vorspulen. Wird nur dynamisch geladen.
import type { App } from '../ui/app';
import { h } from '../ui/dom';
import { Player } from '../../tools/player';

export function presetState(minutes: number, seed = 7) {
  const p = new Player({ activeUntil: 1800, visit: 600, tapsPerSecond: 3, hours: minutes / 60 });
  p.s.seed = seed;
  p.run();
  p.s.log = p.s.log.slice(-50);
  return p.s;
}

export function mountDebug(app: App): void {
  const q = new URLSearchParams(location.search);
  const preset = Number(q.get('preset') || 0);
  if (preset > 0) {
    app.s = presetState(preset);
    if (q.get('coast')) app.s.coast = q.get('coast') as never;
    app.el.overlay.querySelectorAll('.marit').forEach((x) => x.remove());
    app.noteUntil = 0; app.storyNext = 0;
    app.applyTheme();
    app.renderTabs();
    app.panelSig = '';
    if (q.get('tab')) app.setTab(q.get('tab') as never);
  }
  const box = h('div', { class: 'debug' });
  const btn = (label: string, fn: () => void) => { const b = h('button', { class: 'btn small', type: 'button' }, label); b.addEventListener('click', fn); box.append(b); };
  btn('x1', () => { app.timeScale = 1; });
  btn('x10', () => { app.timeScale = 10; });
  btn('x100', () => { app.timeScale = 100; });
  btn('+1K', () => { app.s.money += 1e3; });
  btn('+1M', () => { app.s.money += 1e6; });
  btn('+1B', () => { app.s.money += 1e9; });
  if (q.get('nodebugui') !== '1') document.body.append(box);
  (window as unknown as { __debugReady: boolean }).__debugReady = true;
}
