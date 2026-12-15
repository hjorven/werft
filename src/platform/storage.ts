// localStorage mit Sicherungsstand, Tab-Sperre, Einstellungen.
import { deserialize, serialize } from '../core/save';
import type { GameState } from '../core/state';

export const KEY = 'werft.save.v1';
export const KEY_BAK = 'werft.save.v1.bak';
export const KEY_SETTINGS = 'werft.settings.v1';

export interface LoadResult { state: GameState; savedAt: number; restored: boolean }

function ls(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}

export function loadGame(): LoadResult | null {
  const st = ls();
  if (!st) return null;
  const main = st.getItem(KEY);
  if (main) {
    const r = deserialize(main);
    if (r) return { ...r, restored: false };
  }
  const bak = st.getItem(KEY_BAK);
  if (bak) {
    const r = deserialize(bak);
    if (r) return { ...r, restored: !!main };
  }
  return null;
}

/** Speichert, alter Stand wird zur Sicherung. Gibt false bei QuotaExceeded zurueck. */
export function saveGame(s: GameState): boolean {
  const st = ls();
  if (!st) return false;
  try {
    const prev = st.getItem(KEY);
    const text = serialize(s);
    if (prev && deserialize(prev)) st.setItem(KEY_BAK, prev);
    st.setItem(KEY, text);
    return true;
  } catch {
    return false;
  }
}

const KEY_BEFORE = KEY + '.before';
const KEY_HOURLY = KEY + '.hourly';

/** Legt den Stand vor Import oder Zuruecksetzen getrennt ab (wird vom Autosave nicht ueberschrieben). */
export function keepPreImport(s: GameState): void {
  try { ls()?.setItem(KEY_BEFORE, serialize(s)); } catch { /* voll: nicht kritisch */ }
}

/** Stuendliche Sicherung, unabhaengig von der laufenden Sicherung. */
export function hourlyBackup(s: GameState): void {
  const st = ls();
  if (!st) return;
  try {
    const prev = st.getItem(KEY_HOURLY);
    const old = prev ? deserialize(prev) : null;
    if (old && Date.now() - old.savedAt < 3600_000) return;
    st.setItem(KEY_HOURLY, serialize(s));
  } catch { /* voll: nicht kritisch */ }
}

export function deleteGame(): void {
  const st = ls();
  st?.removeItem(KEY);
  st?.removeItem(KEY_BAK);
}

export function loadSettings<T extends object>(def: T): T {
  const st = ls();
  try {
    const raw = st?.getItem(KEY_SETTINGS);
    if (raw) return { ...def, ...JSON.parse(raw) };
  } catch { /* defaults */ }
  return { ...def };
}

export function saveSettings(v: object): void {
  try { ls()?.setItem(KEY_SETTINGS, JSON.stringify(v)); } catch { /* egal */ }
}

export function requestPersist(): void {
  try { void navigator.storage?.persist?.(); } catch { /* nicht verfuegbar */ }
}

// ---------- Nur ein Tab ----------

export interface TabLock {
  /** true, solange dieser Tab spielt */
  readonly held: boolean;
  takeOver(): Promise<void>;
  onLost(cb: () => void): void;
  onAcquired(cb: () => void): void;
}

export function createTabLock(): TabLock {
  let held = false;
  let lost: () => void = () => {};
  let acquired: () => void = () => {};
  const nav = navigator as Navigator & { locks?: LockManager };
  const run = (steal: boolean) => {
    if (!nav.locks) {
      // Rueckfall: BroadcastChannel, wer zuletzt kommt, spielt
      held = true;
      acquired();
      try {
        const bc = new BroadcastChannel('werft-tab');
        bc.postMessage('hello');
        bc.onmessage = (e) => { if (e.data === 'hello' && held) { held = false; lost(); } };
      } catch { /* einzelner Tab */ }
      return Promise.resolve();
    }
    return new Promise<void>((resolveStart) => {
      nav.locks!.request('werft-game', steal ? { steal: true } : { ifAvailable: true }, (lock) => {
        if (!lock) { held = false; resolveStart(); lost(); return undefined; }
        held = true;
        resolveStart();
        acquired();
        return new Promise<void>(() => { /* halten, bis gestohlen */ });
      }).catch(() => { held = false; lost(); });
    });
  };
  const api: TabLock = {
    get held() { return held; },
    takeOver: () => run(true),
    onLost(cb) { lost = cb; },
    onAcquired(cb) { acquired = cb; void run(false); },
  };
  return api;
}
