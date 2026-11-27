import { Card, RANK_CHARS, makeCard, rankOf, suitOf } from './cards';

/**
 * 169 starting-hand classes. Grid index: row = 12 - highRank... we use the
 * conventional 13x13 grid where row i / col j are ranks A..2 (i=0 is ace).
 * Pairs on the diagonal, suited above (j > i), offsuit below (j < i).
 */
export interface HandClass {
  id: number; // 0..168 grid index = row * 13 + col
  label: string; // "AKs", "QQ", "T9o"
  hi: number; // rank 0..12
  lo: number;
  suited: boolean;
  pair: boolean;
  combos: number; // 6, 4 or 12
}

export const GRID_RANKS = [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0];

function buildClasses(): HandClass[] {
  const out: HandClass[] = [];
  for (let row = 0; row < 13; row++) {
    for (let col = 0; col < 13; col++) {
      const r1 = GRID_RANKS[row];
      const r2 = GRID_RANKS[col];
      const pair = row === col;
      const suited = col > row;
      const hi = Math.max(r1, r2);
      const lo = Math.min(r1, r2);
      const label = pair ? RANK_CHARS[hi] + RANK_CHARS[lo] : RANK_CHARS[hi] + RANK_CHARS[lo] + (suited ? 's' : 'o');
      out.push({ id: row * 13 + col, label, hi, lo, suited, pair, combos: pair ? 6 : suited ? 4 : 12 });
    }
  }
  return out;
}

export const HAND_CLASSES: HandClass[] = buildClasses();
const BY_LABEL = new Map(HAND_CLASSES.map((h) => [h.label, h]));

export function classByLabel(label: string): HandClass {
  const h = BY_LABEL.get(label);
  if (!h) throw new Error(`Unknown hand class ${label}`);
  return h;
}

export function classOfCards(a: Card, b: Card): HandClass {
  const ra = rankOf(a);
  const rb = rankOf(b);
  const hi = Math.max(ra, rb);
  const lo = Math.min(ra, rb);
  if (hi === lo) return classByLabel(RANK_CHARS[hi] + RANK_CHARS[lo]);
  return classByLabel(RANK_CHARS[hi] + RANK_CHARS[lo] + (suitOf(a) === suitOf(b) ? 's' : 'o'));
}

/** All concrete combos of a class. */
export function classCombos(h: HandClass): [Card, Card][] {
  const out: [Card, Card][] = [];
  if (h.pair) {
    for (let s1 = 0; s1 < 4; s1++) for (let s2 = s1 + 1; s2 < 4; s2++) out.push([makeCard(h.hi, s1), makeCard(h.hi, s2)]);
  } else if (h.suited) {
    for (let s = 0; s < 4; s++) out.push([makeCard(h.hi, s), makeCard(h.lo, s)]);
  } else {
    for (let s1 = 0; s1 < 4; s1++) for (let s2 = 0; s2 < 4; s2++) if (s1 !== s2) out.push([makeCard(h.hi, s1), makeCard(h.lo, s2)]);
  }
  return out;
}

/** A range as weights per class (0..1), indexed by class id. */
export type ClassRange = Float64Array;

export function emptyRange(): ClassRange {
  return new Float64Array(169);
}

/**
 * Parse range notation: "22+, A2s+, KTo+, QJs, T9s-65s, AQo:0.5".
 * Supports pairs+, X-Y spans, suited/offsuit +, and optional :weight.
 */
export function parseRange(text: string): ClassRange {
  const r = emptyRange();
  const parts = text.split(',').map((p) => p.trim()).filter(Boolean);
  for (const raw of parts) {
    let [tok, w] = raw.split(':');
    const weight = w !== undefined ? parseFloat(w) : 1;
    tok = tok.trim();
    const set = (label: string) => {
      const h = classByLabel(label);
      r[h.id] = Math.max(r[h.id], weight);
    };
    const rk = (ch: string) => RANK_CHARS.indexOf(ch.toUpperCase());
    if (tok.includes('-')) {
      const [a, b] = tok.split('-');
      const a1 = rk(a[0]);
      const a2 = rk(a[1]);
      const b1 = rk(b[0]);
      const b2 = rk(b[1]);
      const suffix = a.length > 2 ? a[2] : '';
      if (a1 === a2) {
        for (let x = Math.min(a1, b1); x <= Math.max(a1, b1); x++) set(RANK_CHARS[x] + RANK_CHARS[x]);
      } else if (a1 === b1) {
        for (let x = Math.min(a2, b2); x <= Math.max(a2, b2); x++) set(RANK_CHARS[a1] + RANK_CHARS[x] + suffix);
      } else {
        // connector-style span e.g. T9s-65s: keep the gap constant
        const gap = a1 - a2;
        for (let hi = Math.min(a1, b1); hi <= Math.max(a1, b1); hi++) set(RANK_CHARS[hi] + RANK_CHARS[hi - gap] + suffix);
      }
      continue;
    }
    const plus = tok.endsWith('+');
    const t = plus ? tok.slice(0, -1) : tok;
    const r1 = rk(t[0]);
    const r2 = rk(t[1]);
    const suffix = t.length > 2 ? t[2].toLowerCase() : '';
    if (r1 === r2) {
      if (plus) for (let x = r1; x <= 12; x++) set(RANK_CHARS[x] + RANK_CHARS[x]);
      else set(t.slice(0, 2).toUpperCase());
    } else {
      const hi = Math.max(r1, r2);
      const lo = Math.min(r1, r2);
      const suffixes = suffix ? [suffix] : ['s', 'o'];
      for (const sfx of suffixes) {
        if (plus) for (let x = lo; x < hi; x++) set(RANK_CHARS[hi] + RANK_CHARS[x] + sfx);
        else set(RANK_CHARS[hi] + RANK_CHARS[lo] + sfx);
      }
    }
  }
  return r;
}

export function rangeComboCount(r: ClassRange): number {
  let n = 0;
  for (const h of HAND_CLASSES) n += r[h.id] * h.combos;
  return n;
}

export function rangePercent(r: ClassRange): number {
  return (rangeComboCount(r) / 1326) * 100;
}

/** Weighted concrete combos, dropping any that collide with dead cards. */
export interface WeightedCombo {
  c1: Card;
  c2: Card;
  w: number;
  classId: number;
}

export function rangeToCombos(r: ClassRange, dead: readonly Card[] = []): WeightedCombo[] {
  const used = new Uint8Array(52);
  for (const c of dead) used[c] = 1;
  const out: WeightedCombo[] = [];
  for (const h of HAND_CLASSES) {
    const w = r[h.id];
    if (w <= 0) continue;
    for (const [a, b] of classCombos(h)) if (!used[a] && !used[b]) out.push({ c1: a, c2: b, w, classId: h.id });
  }
  return out;
}

/** Collapse weighted combos back to per-class weights (fraction of each class's live combos). */
export function combosToClassRange(combos: readonly WeightedCombo[]): ClassRange {
  const sum = new Float64Array(169);
  const cnt = new Float64Array(169);
  for (const c of combos) {
    sum[c.classId] += c.w;
    cnt[c.classId] += 1;
  }
  const r = emptyRange();
  for (const h of HAND_CLASSES) {
    // normalise by the full class combo count so card removal shows as lower weight
    r[h.id] = cnt[h.id] > 0 ? sum[h.id] / h.combos : 0;
  }
  return r;
}

/** Combos of a class still possible given dead cards (blocker counting). */
export function liveCombosOfClass(h: HandClass, dead: readonly Card[]): [Card, Card][] {
  const used = new Set(dead);
  return classCombos(h).filter(([a, b]) => !used.has(a) && !used.has(b));
}
