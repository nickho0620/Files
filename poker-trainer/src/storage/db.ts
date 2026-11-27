import type { HandRecord } from '../engine/review';
import type { SessionState, Settings } from '../engine/session';
import type { SessionReport, TrendPoint } from '../engine/report';

const LS = {
  settings: 'pgt.settings',
  current: 'pgt.current',
  sessions: 'pgt.sessions',
};

function lsGet<T>(key: string): T | null {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}
function lsSet(key: string, v: unknown) {
  try {
    if (v === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* storage full or blocked: the app keeps working in memory */
  }
}

export const loadSettings = () => lsGet<Settings>(LS.settings);
export const saveSettings = (s: Settings) => lsSet(LS.settings, s);
export const loadCurrentSession = () => lsGet<SessionState>(LS.current);
export const saveCurrentSession = (s: SessionState | null) => lsSet(LS.current, s);

export interface SessionSummary {
  id: string;
  seed: string;
  startedAt: number;
  endedAt: number;
  stakes: string;
  bb: number;
  report: SessionReport;
  trend: TrendPoint;
  archetypes: { seat: number; name: string; archetype: string }[];
}

export const loadSessionSummaries = () => lsGet<SessionSummary[]>(LS.sessions) ?? [];
export function saveSessionSummary(s: SessionSummary) {
  const all = loadSessionSummaries().filter((x) => x.id !== s.id);
  all.push(s);
  lsSet(LS.sessions, all.slice(-100));
}
export function removeSessionSummary(id: string) {
  lsSet(LS.sessions, loadSessionSummaries().filter((x) => x.id !== id));
}

// ---------------------------------------------------------------------------
// IndexedDB for hand histories (larger), with an in-memory fallback.
// ---------------------------------------------------------------------------

const memory = new Map<string, HandRecord>();
let dbp: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbp) return dbp;
  dbp = new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open('pgt-db', 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        const store = db.createObjectStore('hands', { keyPath: 'id' });
        store.createIndex('sessionId', 'sessionId', { unique: false });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbp;
}

export async function saveHand(h: HandRecord): Promise<void> {
  memory.set(h.id, h);
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((res) => {
    const tx = db.transaction('hands', 'readwrite');
    tx.objectStore('hands').put(h);
    tx.oncomplete = () => res();
    tx.onerror = () => res();
  });
}

export async function loadHands(sessionId: string): Promise<HandRecord[]> {
  const db = await openDb();
  if (!db) return [...memory.values()].filter((h) => h.sessionId === sessionId).sort((a, b) => a.handNumber - b.handNumber);
  return new Promise((res) => {
    const tx = db.transaction('hands', 'readonly');
    const req = tx.objectStore('hands').index('sessionId').getAll(sessionId);
    req.onsuccess = () => res((req.result as HandRecord[]).sort((a, b) => a.handNumber - b.handNumber));
    req.onerror = () => res([]);
  });
}
