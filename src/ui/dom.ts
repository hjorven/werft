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
  coin: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="8" cy="8" r="3.6" fill="none" stroke="currentColor" stroke-width="1"/><path d="M8 5.2v5.6" stroke="currentColor" stroke-width="1"/></svg>',
  plank: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1 6h14v4H1z" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M5 8h6" stroke="currentColor" stroke-width="1"/></svg>',
  menu: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" stroke-width="1.6"/></svg>',
  sound: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 8h3l4-3v10l-4-3H3z" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M13 7c1.3 1.6 1.3 4.4 0 6M15.5 5c2.4 2.8 2.4 7.2 0 10" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
  mute: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 8h3l4-3v10l-4-3H3z" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M13 7l5 6M18 7l-5 6" stroke="currentColor" stroke-width="1.4"/></svg>',
  compass: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 3l2 7-2 7-2-7z" fill="currentColor"/></svg>',
  hand: '<svg viewBox="0 0 44 30" aria-hidden="true"><path d="M2 12h22c3 0 3 5 0 5h-2c3 0 3 5 0 5h-2c2.5 0 2.5 4.5 0 4.5H8C4 26.5 2 23 2 19z" stroke="currentColor" stroke-width="2"/><path d="M22 12h17c3 0 3 5 0 5H24" stroke="currentColor" stroke-width="2"/><path d="M6 15c3 0 6 1 6 4" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>',
};

export function coin(): SVGSVGElement { return svg(ICONS.coin, 'coin'); }
