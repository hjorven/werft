// Speichern: JSON mit Pruefsumme (FNV-1a), Migration, Export als Text. Ohne localStorage.
import { createState, type GameState } from './state';

export const SAVE_VERSION = 1;

export function fnv1a(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export interface Envelope { v: number; savedAt: number; sum: string; data: string }

export function serialize(s: GameState, now = Date.now()): string {
  const data = JSON.stringify(s);
  const env: Envelope = { v: SAVE_VERSION, savedAt: now, sum: fnv1a(data), data };
  return JSON.stringify(env);
}

export function deserialize(text: string): { state: GameState; savedAt: number } | null {
  try {
    const env = JSON.parse(text) as Envelope;
    if (!env || typeof env.data !== 'string' || fnv1a(env.data) !== env.sum) return null;
    const raw = JSON.parse(env.data);
    const state = migrate(raw, env.v);
    if (!state) return null;
    return { state, savedAt: env.savedAt };
  } catch {
    return null;
  }
}

/** Fehlende Felder aus dem Anfangszustand ergaenzen, alte Versionen anheben. */
export function migrate(raw: Record<string, unknown>, v: number): GameState | null {
  if (!raw || typeof raw !== 'object' || v > SAVE_VERSION) return null;
  const base = createState(typeof raw.seed === 'number' ? raw.seed : 1) as unknown as Record<string, unknown>;
  for (const k of Object.keys(base)) if (raw[k] === undefined) raw[k] = base[k];
  const st = raw as unknown as GameState;
  if (!Array.isArray(st.slips) || !st.slips.length) return null;
  st.version = 1;
  return st;
}

// ---------- Export-Text (Base64 von gzip-JSON, Rueckfall unkomprimiert) ----------

function toB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromB64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export async function exportText(s: GameState): Promise<string> {
  const json = serialize(s);
  const bytes = new TextEncoder().encode(json);
  if (typeof CompressionStream !== 'undefined') {
    const cs = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
    const buf = new Uint8Array(await new Response(cs).arrayBuffer());
    return 'KP1z' + toB64(buf);
  }
  return 'KP1j' + toB64(bytes);
}

export async function importText(text: string): Promise<GameState | null> {
  const t = text.trim().replace(/\s+/g, '');
  try {
    if (t.startsWith('KP1z') && typeof DecompressionStream !== 'undefined') {
      const ds = new Blob([fromB64(t.slice(4)) as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
      const json = await new Response(ds).text();
      return deserialize(json)?.state ?? null;
    }
    if (t.startsWith('KP1j')) return deserialize(new TextDecoder().decode(fromB64(t.slice(4))))?.state ?? null;
    if (t.startsWith('{')) return deserialize(t)?.state ?? null;
  } catch {
    return null;
  }
  return null;
}
