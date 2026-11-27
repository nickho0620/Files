import { Card, RANK_NAMES, RANK_PLURALS } from './cards';

/**
 * 5–7 card hand evaluator. Returns a score where higher is better.
 * score = category * 16^5 + kickers (5 nibbles, most significant first).
 */
export const HAND_CATEGORY = {
  HIGH_CARD: 0,
  PAIR: 1,
  TWO_PAIR: 2,
  TRIPS: 3,
  STRAIGHT: 4,
  FLUSH: 5,
  FULL_HOUSE: 6,
  QUADS: 7,
  STRAIGHT_FLUSH: 8,
} as const;

export const CATEGORY_NAMES = [
  'High card',
  'One pair',
  'Two pair',
  'Three of a kind',
  'Straight',
  'Flush',
  'Full house',
  'Four of a kind',
  'Straight flush',
];

const B = 1048576; // 16^5
const rankCounts = new Int32Array(13);
const suitCounts = new Int32Array(4);
const suitMasks = new Int32Array(4);

/** Highest straight top-rank in a 13-bit mask, or -1. Wheel (A-5) returns 3. */
export function straightHigh(mask: number): number {
  for (let hi = 12; hi >= 4; hi--) {
    const m = 0x1f << (hi - 4);
    if ((mask & m) === m) return hi;
  }
  // wheel: A,2,3,4,5 → bits 12,0,1,2,3
  if ((mask & 0x100f) === 0x100f) return 3;
  return -1;
}

function topBits(mask: number, n: number, out: number[]): void {
  for (let r = 12; r >= 0 && out.length < n; r--) if (mask & (1 << r)) out.push(r);
}

function pack(cat: number, ks: number[]): number {
  let s = 0;
  for (let i = 0; i < 5; i++) s = s * 16 + (ks[i] ?? 0);
  return cat * B + s;
}

export function evaluate(cards: readonly Card[]): number {
  rankCounts.fill(0);
  suitCounts.fill(0);
  suitMasks.fill(0);
  let rankMask = 0;
  for (let i = 0; i < cards.length; i++) {
    const c = cards[i];
    const r = c >> 2;
    const s = c & 3;
    rankCounts[r]++;
    suitCounts[s]++;
    suitMasks[s] |= 1 << r;
    rankMask |= 1 << r;
  }
  // Flush / straight flush
  for (let s = 0; s < 4; s++) {
    if (suitCounts[s] >= 5) {
      const sh = straightHigh(suitMasks[s]);
      if (sh >= 0) return pack(8, [sh]);
      const ks: number[] = [];
      topBits(suitMasks[s], 5, ks);
      return pack(5, ks);
    }
  }
  let quad = -1;
  let trip1 = -1;
  let trip2 = -1;
  let pair1 = -1;
  let pair2 = -1;
  for (let r = 12; r >= 0; r--) {
    const n = rankCounts[r];
    if (n === 4) quad = r;
    else if (n === 3) {
      if (trip1 < 0) trip1 = r;
      else if (trip2 < 0) trip2 = r;
    } else if (n === 2) {
      if (pair1 < 0) pair1 = r;
      else if (pair2 < 0) pair2 = r;
    }
  }
  if (quad >= 0) {
    const ks = [quad];
    topBits(rankMask & ~(1 << quad), 1, ks);
    return pack(7, ks);
  }
  if (trip1 >= 0 && (trip2 >= 0 || pair1 >= 0)) {
    const p = Math.max(trip2, pair1);
    return pack(6, [trip1, p]);
  }
  const sh = straightHigh(rankMask);
  if (sh >= 0) return pack(4, [sh]);
  if (trip1 >= 0) {
    const ks = [trip1];
    topBits(rankMask & ~(1 << trip1), 3, ks);
    return pack(3, ks);
  }
  if (pair1 >= 0 && pair2 >= 0) {
    const ks = [pair1, pair2];
    topBits(rankMask & ~(1 << pair1) & ~(1 << pair2), 3, ks);
    return pack(2, ks);
  }
  if (pair1 >= 0) {
    const ks = [pair1];
    topBits(rankMask & ~(1 << pair1), 4, ks);
    return pack(1, ks);
  }
  const ks: number[] = [];
  topBits(rankMask, 5, ks);
  return pack(0, ks);
}

export const categoryOf = (score: number): number => Math.floor(score / B);

function kicker(score: number, i: number): number {
  const s = score % B;
  return Math.floor(s / 16 ** (4 - i)) % 16;
}

/** Human-readable description of an evaluated score, e.g. "Two pair, kings and nines". */
export function describeScore(score: number): string {
  const cat = categoryOf(score);
  const k0 = kicker(score, 0);
  const k1 = kicker(score, 1);
  const R = (r: number) => RANK_NAMES[r];
  const P = (r: number) => RANK_PLURALS[r];
  switch (cat) {
    case 8:
      return k0 === 12 ? 'Royal flush' : `Straight flush, ${R(k0)} high`;
    case 7:
      return `Four of a kind, ${P(k0)}`;
    case 6:
      return `Full house, ${P(k0)} full of ${P(k1)}`;
    case 5:
      return `Flush, ${R(k0)} high`;
    case 4:
      return `Straight, ${R(k0)} high`;
    case 3:
      return `Three of a kind, ${P(k0)}`;
    case 2:
      return `Two pair, ${P(k0)} and ${P(k1)}`;
    case 1:
      return `Pair of ${P(k0)}`;
    default:
      return `High card, ${R(k0)}`;
  }
}

export function describeHand(cards: readonly Card[]): string {
  return describeScore(evaluate(cards));
}
