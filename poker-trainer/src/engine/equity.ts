import { Card, remainingDeck } from './cards';
import { evaluate } from './evaluator';
import { Rng } from './rng';
import { WeightedCombo } from './ranges';

const buf7 = [0, 0, 0, 0, 0, 0, 0];
const buf7b = [0, 0, 0, 0, 0, 0, 0];

function score7(h1: Card, h2: Card, board: readonly Card[], buf: number[]): number {
  buf.length = 2 + board.length;
  buf[0] = h1;
  buf[1] = h2;
  for (let i = 0; i < board.length; i++) buf[2 + i] = board[i];
  return evaluate(buf);
}

export interface PerComboEquity {
  /** hero equity (win + tie/2) against each combo, aligned with input combos (NaN if blocked). */
  eq: Float64Array;
  /** weighted overall equity */
  total: number;
  /** true if computed by exhaustive enumeration */
  exact: boolean;
  samplesPerCombo: number;
}

/**
 * Hero equity against every combo of a single villain range.
 * River & turn: exact enumeration. Flop & preflop: sampled runouts per combo.
 */
export function equityPerCombo(
  hero: readonly [Card, Card] | readonly Card[],
  board: readonly Card[],
  combos: readonly WeightedCombo[],
  rng: Rng,
  samplesFlop = 80,
  samplesPre = 40,
): PerComboEquity {
  const eq = new Float64Array(combos.length);
  const dead = new Uint8Array(52);
  dead[hero[0]] = 1;
  dead[hero[1]] = 1;
  for (const c of board) dead[c] = 1;
  const need = 5 - board.length;
  let exact = need <= 1;
  const samples = need === 0 ? 1 : need === 1 ? 0 : need === 2 ? samplesFlop : samplesPre;
  let tw = 0;
  let te = 0;
  const full: Card[] = board.slice();
  for (let i = 0; i < combos.length; i++) {
    const { c1, c2, w } = combos[i];
    if (dead[c1] || dead[c2] || c1 === c2) {
      eq[i] = NaN;
      continue;
    }
    let acc = 0;
    let n = 0;
    if (need === 0) {
      const hs = score7(hero[0], hero[1], board, buf7);
      const vs = score7(c1, c2, board, buf7b);
      acc = hs > vs ? 1 : hs === vs ? 0.5 : 0;
      n = 1;
    } else if (need === 1) {
      full.length = 5;
      for (let c = 0; c < 52; c++) {
        if (dead[c] || c === c1 || c === c2) continue;
        full[4] = c;
        const hs = score7(hero[0], hero[1], full, buf7);
        const vs = score7(c1, c2, full, buf7b);
        acc += hs > vs ? 1 : hs === vs ? 0.5 : 0;
        n++;
      }
    } else {
      const live: Card[] = [];
      for (let c = 0; c < 52; c++) if (!dead[c] && c !== c1 && c !== c2) live.push(c);
      full.length = 5;
      for (let s = 0; s < samples; s++) {
        // partial Fisher–Yates draw of `need` cards
        for (let k = 0; k < need; k++) {
          const j = k + rng.int(live.length - k);
          const t = live[k];
          live[k] = live[j];
          live[j] = t;
          full[board.length + k] = live[k];
        }
        for (let b = 0; b < board.length; b++) full[b] = board[b];
        const hs = score7(hero[0], hero[1], full, buf7);
        const vs = score7(c1, c2, full, buf7b);
        acc += hs > vs ? 1 : hs === vs ? 0.5 : 0;
        n++;
      }
    }
    eq[i] = acc / n;
    tw += w;
    te += w * eq[i];
  }
  if (need > 1) exact = false;
  return { eq, total: tw > 0 ? te / tw : 0, exact, samplesPerCombo: need === 1 ? 44 : samples || 1 };
}

/** Weighted equity versus a subset of combos (indices). */
export function equityVsSubset(pc: PerComboEquity, combos: readonly WeightedCombo[], idx: readonly number[]): number {
  let tw = 0;
  let te = 0;
  for (const i of idx) {
    if (Number.isNaN(pc.eq[i])) continue;
    tw += combos[i].w;
    te += combos[i].w * pc.eq[i];
  }
  return tw > 0 ? te / tw : 0;
}

function buildSampler(combos: readonly WeightedCombo[]) {
  const cum = new Float64Array(combos.length);
  let s = 0;
  for (let i = 0; i < combos.length; i++) {
    s += combos[i].w;
    cum[i] = s;
  }
  return (rng: Rng): number => {
    const x = rng.next() * s;
    let lo = 0;
    let hi = combos.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] > x) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  };
}

export interface MultiwayEquity {
  equity: number;
  win: number;
  tie: number;
  iterations: number;
}

/** Monte Carlo hero equity vs one or more villain ranges (multiway aware). */
export function equityMultiway(
  hero: readonly Card[],
  board: readonly Card[],
  villains: readonly (readonly WeightedCombo[])[],
  rng: Rng,
  iterations = 2000,
): MultiwayEquity {
  const samplers = villains.map(buildSampler);
  const baseDead = new Uint8Array(52);
  baseDead[hero[0]] = 1;
  baseDead[hero[1]] = 1;
  for (const c of board) baseDead[c] = 1;
  let eqSum = 0;
  let wins = 0;
  let ties = 0;
  let done = 0;
  const used = new Uint8Array(52);
  const full: Card[] = [];
  const vh: Card[] = [];
  const deckBase = remainingDeck([...hero, ...board]);
  let guard = 0;
  while (done < iterations && guard < iterations * 20) {
    guard++;
    used.set(baseDead);
    vh.length = 0;
    let ok = true;
    for (let v = 0; v < villains.length; v++) {
      if (villains[v].length === 0) {
        ok = false;
        break;
      }
      const cb = villains[v][samplers[v](rng)];
      if (used[cb.c1] || used[cb.c2]) {
        ok = false;
        break;
      }
      used[cb.c1] = 1;
      used[cb.c2] = 1;
      vh.push(cb.c1, cb.c2);
    }
    if (!ok) continue;
    full.length = 0;
    for (const c of board) full.push(c);
    while (full.length < 5) {
      const c = deckBase[rng.int(deckBase.length)];
      if (used[c]) continue;
      used[c] = 1;
      full.push(c);
    }
    const hs = score7(hero[0], hero[1], full, buf7);
    let best = -1;
    let nBest = 0;
    for (let v = 0; v < villains.length; v++) {
      const s = score7(vh[2 * v], vh[2 * v + 1], full, buf7b);
      if (s > best) {
        best = s;
        nBest = 1;
      } else if (s === best) nBest++;
    }
    if (hs > best) {
      eqSum += 1;
      wins++;
    } else if (hs === best) {
      eqSum += 1 / (nBest + 1);
      ties++;
    }
    done++;
  }
  return { equity: done ? eqSum / done : 0, win: done ? wins / done : 0, tie: done ? ties / done : 0, iterations: done };
}

/** Quick equity vs N random hands (used by bots). */
export function equityVsRandom(
  hero: readonly Card[],
  board: readonly Card[],
  opponents: number,
  rng: Rng,
  iterations = 200,
  accept?: (c1: Card, c2: Card) => boolean,
): number {
  const deadBase = new Uint8Array(52);
  deadBase[hero[0]] = 1;
  deadBase[hero[1]] = 1;
  for (const c of board) deadBase[c] = 1;
  const used = new Uint8Array(52);
  const full: Card[] = [];
  let eq = 0;
  const draw = () => {
    for (;;) {
      const c = rng.int(52);
      if (!used[c]) {
        used[c] = 1;
        return c;
      }
    }
  };
  for (let it = 0; it < iterations; it++) {
    used.set(deadBase);
    const opp: Card[] = [];
    for (let o = 0; o < opponents; o++) {
      let a = draw();
      let b = draw();
      let tries = 0;
      while (accept && !accept(a, b) && tries++ < 30) {
        used[a] = 0;
        used[b] = 0;
        a = draw();
        b = draw();
      }
      opp.push(a, b);
    }
    full.length = 0;
    for (const c of board) full.push(c);
    while (full.length < 5) full.push(draw());
    const hs = score7(hero[0], hero[1], full, buf7);
    let best = -1;
    let nBest = 0;
    for (let o = 0; o < opponents; o++) {
      const s = score7(opp[2 * o], opp[2 * o + 1], full, buf7b);
      if (s > best) {
        best = s;
        nBest = 1;
      } else if (s === best) nBest++;
    }
    if (hs > best) eq += 1;
    else if (hs === best) eq += 1 / (nBest + 1);
  }
  return eq / iterations;
}
