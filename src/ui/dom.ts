// Kleine DOM-Helfer ohne Framework. Keine Inline-Styles (CSP), nur Klassen und CSSOM.
type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, string | number | boolean | null | undefined | EventListener>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (k === 'text') el.textContent = String(v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

export function setText(el: Element | null | undefined, s: string): void {
  if (el && el.textContent !== s) el.textContent = s;
}

export function setWidth(el: HTMLElement | null | undefined, frac: number): void {
  if (!el) return;
  const v = `${Math.max(0, Math.min(1, frac)) * 100}%`;
  if (el.style.width !== v) el.style.width = v;
}

export function toggle(el: Element | null | undefined, cls: string, on: boolean): void {
  if (el && el.classList.contains(cls) !== on) el.classList.toggle(cls, on);
}

export function svg(markup: string, cls = ''): SVGSVGElement {
  const tpl = document.createElement('template');
  tpl.innerHTML = markup.trim();
  const el = tpl.content.firstElementChild as SVGSVGElement;
  if (cls) el.setAttribute('class', cls);
  return el;
}

export const ICONS = {
  hammer: '<svg viewBox="0 0 28 28" aria-hidden="true"><path d="M6 9l7-5 4 4-7 5z" fill="currentColor"/><path d="M8 8.5l2 2" class="pp" stroke-width="1"/><path d="M12 11l11 11" stroke="currentColor" stroke-width="3"/><path d="M13.5 12.5l9 9" class="pp" stroke-width="0.8"/></svg>',
  saw: '<svg viewBox="0 0 28 28" aria-hidden="true"><path d="M3 15l17-9 2 4-17 9z" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M5 19l1 2 1-2.6 1 2 1-2.6 1 2 1-2.6 1 2 1-2.6 1 2 1-2.6 1 2 1-2.6" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M20 6l4-2 1 5-3 1" fill="currentColor"/></svg>',
  anchor: '<svg viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="5" r="2.4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M14 7.5v17M9 11h10" stroke="currentColor" stroke-width="2"/><path d="M4 16c0 5 4.5 8.5 10 8.5s10-3.5 10-8.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M2.5 17.5l1.5-2.5 2 2.3M25.5 17.5l-1.5-2.5-2 2.3" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
  chart: '<svg viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="11" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="14" cy="14" r="8" fill="none" stroke="currentColor" stroke-width="0.8"/><path d="M14 3l2.5 11L14 25l-2.5-11z" fill="currentColor"/><path d="M3 14l11-2.2L25 14l-11 2.2z" fill="none" stroke="currentColor" stroke-width="1"/></svg>',
  scales: '<svg viewBox="0 0 28 28" aria-hidden="true"><path d="M14 4v20M8 24h12M5 8h18" stroke="currentColor" stroke-width="1.8"/><path d="M5 8l-3 8h6zM23 8l-3 8h6z" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M2 16c0 2 6 2 6 0M20 16c0 2 6 2 6 0" fill="currentColor" stroke="currentColor"/></svg>',
  book: '<svg viewBox="0 0 28 28" aria-hidden="true"><path d="M4 6c4-1.5 7-1.5 10 1 3-2.5 6-2.5 10-1v16c-4-1.5-7-1.5-10 1-3-2.5-6-2.5-10-1z" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M14 7v16" stroke="currentColor" stroke-width="1.2"/><path d="M6.5 10c2.5-.8 4.5-.6 6 .3M6.5 13c2.5-.8 4.5-.6 6 .3M6.5 16c2.5-.8 4.5-.6 6 .3M15.5 10.3c1.5-.9 3.5-1.1 6-.3M15.5 13.3c1.5-.9 3.5-1.1 6-.3" stroke="currentColor" stroke-width="0.8" fill="none"/></svg>',
  marit: '<svg viewBox="0 0 40 40" aria-hidden="true"><rect x="1" y="1" width="38" height="38" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M12 15c0-6 4-9 8-9s8 3 8 9c0 2-.5 4-1.5 5.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M11 14c2-5 5-7 9-7 5 0 8 3 9 7-3-2-6-2.5-9-2-3 .5-6 1-9 2z" fill="currentColor"/><path d="M15 17c0 4 2 7 5 7s5-3 5-7" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M17 17.5h1.5M21.5 17.5H23M19 21h2" stroke="currentColor" stroke-width="1.2"/><path d="M8 39c1-7 6-10 12-10s11 3 12 10" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10 39l2-6M30 39l-2-6M13 35h14M12 37h16" stroke="currentColor" stroke-width="0.8"/><path d="M17 29l3 4 3-4" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>',
  letter: '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M5 10h30v22H5z" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M5 10l15 12 15-12" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="20" cy="22" r="3.5" class="ac"/></svg>',
  coin: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="8" cy="8" r="3.6" fill="none" stroke="currentColor" stroke-width="1"/><path d="M8 5.2v5.6" stroke="currentColor" stroke-width="1"/></svg>',
  plank: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1 6h14v4H1z" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M5 8h6" stroke="currentColor" stroke-width="1"/></svg>',
  menu: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" stroke-width="1.6"/></svg>',
  sound: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 8h3l4-3v10l-4-3H3z" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M13 7c1.3 1.6 1.3 4.4 0 6M15.5 5c2.4 2.8 2.4 7.2 0 10" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
  mute: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 8h3l4-3v10l-4-3H3z" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M13 7l5 6M18 7l-5 6" stroke="currentColor" stroke-width="1.4"/></svg>',
  compass: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 3l2 7-2 7-2-7z" fill="currentColor"/></svg>',
  hand: '<svg viewBox="0 0 44 30" aria-hidden="true"><path d="M2 12h22c3 0 3 5 0 5h-2c3 0 3 5 0 5h-2c2.5 0 2.5 4.5 0 4.5H8C4 26.5 2 23 2 19z" stroke="currentColor" stroke-width="2"/><path d="M22 12h17c3 0 3 5 0 5H24" stroke="currentColor" stroke-width="2"/><path d="M6 15c3 0 6 1 6 4" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>',
};

export function coin(): SVGSVGElement { return svg(ICONS.coin, 'coin'); }
