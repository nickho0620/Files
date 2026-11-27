import { EQUITY_VS_RANDOM } from './preflopTable';
import { ClassRange, HAND_CLASSES, HandClass, emptyRange, parseRange } from './ranges';
import { Position } from './positions';

/** Playability-adjusted preflop strength used for ordering ranges by width. */
export function playScore(h: HandClass): number {
  let s = EQUITY_VS_RANDOM[h.id];
  if (h.pair) s += 0.02;
  else {
    const gap = h.hi - h.lo - 1;
    if (h.lo >= 3) s += gap === 0 ? 0.02 : gap === 1 ? 0.012 : gap === 2 ? 0.005 : 0;
    if (h.suited && h.hi === 12) s += 0.01; // suited aces: nut-flush potential, blockers
    if (!h.suited && h.hi - h.lo > 4 && h.hi < 12) s -= 0.01; // disconnected offsuit junk
  }
  return s;
}

export const CLASSES_BY_STRENGTH: HandClass[] = [...HAND_CLASSES].sort((a, b) => playScore(b) - playScore(a));

/** Top-of-range percentile (0..100, lower = stronger) for each class id. */
export const CLASS_PERCENTILE: Float64Array = (() => {
  const p = new Float64Array(169);
  let cum = 0;
  for (const h of CLASSES_BY_STRENGTH) {
    p[h.id] = ((cum + h.combos / 2) / 1326) * 100;
    cum += h.combos;
  }
  return p;
})();

/** Range consisting of the strongest `pct` percent of combos (boundary class weighted). */
export function topRange(pct: number): ClassRange {
  const r = emptyRange();
  const target = (Math.max(0, Math.min(100, pct)) / 100) * 1326;
  let cum = 0;
  for (const h of CLASSES_BY_STRENGTH) {
    if (cum >= target) break;
    const take = Math.min(h.combos, target - cum);
    r[h.id] = take / h.combos;
    cum += take;
  }
  return r;
}

/** Range of combos between two percentiles (e.g. 10..25 for a "calling band"). */
export function bandRange(fromPct: number, toPct: number): ClassRange {
  const a = topRange(fromPct);
  const b = topRange(toPct);
  const r = emptyRange();
  for (let i = 0; i < 169; i++) r[i] = Math.max(0, b[i] - a[i]);
  return r;
}

export function unionRange(...rs: ClassRange[]): ClassRange {
  const r = emptyRange();
  for (const x of rs) for (let i = 0; i < 169; i++) r[i] = Math.min(1, Math.max(r[i], x[i]));
  return r;
}

export function subtractRange(a: ClassRange, b: ClassRange): ClassRange {
  const r = emptyRange();
  for (let i = 0; i < 169; i++) r[i] = Math.max(0, a[i] - b[i]);
  return r;
}

export function isSpeculative(h: HandClass): boolean {
  if (h.pair) return h.hi <= 4; // 22–66
  if (h.suited && h.hi - h.lo <= 2 && h.hi <= 9) return true; // suited connectors / gappers JT and below
  if (h.suited && h.hi === 12 && h.lo <= 3) return true; // A2s–A5s
  return false;
}

// ---------------------------------------------------------------------------
// Baseline charts (solver-inspired, simplified, ~100bb 6-max, 2.5x opens).
// ---------------------------------------------------------------------------

const RFI_TEXT: Record<Position, string> = {
  UTG: '22+, A2s+, K9s+, QTs+, J9s+, T9s, 98s, 87s:0.5, 76s:0.5, 65s:0.3, ATo+, KJo+, QJo:0.5',
  HJ: '22+, A2s+, K7s+, Q9s+, J9s+, T8s+, 97s+, 86s+, 76s, 65s, 54s:0.5, A9o+, KTo+, QTo+, JTo:0.5',
  CO: '22+, A2s+, K5s+, Q7s+, J7s+, T7s+, 96s+, 86s+, 75s+, 64s+, 54s, A7o+, A5o:0.5, KTo+, K9o:0.5, QTo+, JTo',
  BTN: '22+, A2s+, K2s+, Q4s+, J6s+, T6s+, 95s+, 85s+, 74s+, 63s+, 53s+, 43s, A2o+, K8o+, Q9o+, J9o+, T8o+, 98o, 87o:0.5',
  SB: '22+, A2s+, K3s+, Q5s+, J7s+, T7s+, 96s+, 85s+, 75s+, 64s+, 54s, A4o+, K9o+, Q9o+, J9o+, T9o',
  BB: '',
};

const cache = new Map<string, ClassRange>();
function R(text: string): ClassRange {
  let r = cache.get(text);
  if (!r) {
    r = parseRange(text);
    cache.set(text, r);
  }
  return r;
}

export function rfiRange(pos: Position): ClassRange {
  return R(RFI_TEXT[pos]);
}

export interface PreflopChart {
  raise: ClassRange;
  call: ClassRange;
  /** short description of where this chart came from */
  source: string;
}

const early = (p: Position) => p === 'UTG' || p === 'HJ';

/** Hero facing a single open (no callers yet unless `callers` > 0). */
export function vsOpenChart(hero: Position, opener: Position, callers: number): PreflopChart {
  let raise: ClassRange;
  let call: ClassRange;
  const tight = early(opener);
  if (hero === 'BB') {
    if (tight) {
      raise = R('QQ+, AKs, AKo, A5s:0.5, A4s:0.3');
      call = R('22-JJ, A2s-AQs, K6s+, Q8s+, J8s+, T8s+, 97s+, 86s+, 75s+, 64s+, 54s, ATo-AQo, KTo+, QTo+, JTo');
    } else {
      raise = R('TT+, AQs+, AKo, AQo:0.5, A5s-A3s, KJs:0.5, K9s:0.3, 76s:0.3, 65s:0.3');
      call = R('22-99, A2s-AJs, K2s+, Q2s+, J4s+, T5s+, 95s+, 84s+, 74s+, 63s+, 52s+, 42s+, A2o-AJo, K5o+, Q7o+, J7o+, T7o+, 97o+, 86o+, 76o, 65o');
    }
  } else if (hero === 'SB') {
    if (tight) {
      raise = R('TT+, AQs+, AKo, AJs:0.5, KQs:0.5, A5s, A4s:0.5');
      call = R('');
    } else {
      raise = R('88+, ATs+, KJs+, QJs, AJo+, KQo, A5s-A2s:0.5, 76s:0.3, 65s:0.3, T9s:0.5');
      call = R('22-77:0.5, KTs:0.5, QTs:0.5, JTs:0.5');
    }
  } else {
    if (tight) {
      raise = R('QQ+, AKs, AKo, AJs:0.3, KQs:0.3, A5s:0.5, A4s:0.4');
      call = R('22-JJ, AQs-ATs, KQs, KJs, QJs, JTs, T9s, 98s:0.5, AQo');
    } else {
      raise = R('TT+, AJs+, KQs, AQo+, A5s-A2s, KJs:0.5, QJs:0.4, JTs:0.4, T9s:0.4, 87s:0.3, 76s:0.3, AJo:0.5, KQo:0.5');
      call = R('22-99, ATs-A6s, KTs+, QTs+, J9s+, T9s, 98s, 87s, 76s, 65s:0.5, AJo:0.5, KQo:0.5');
    }
  }
  if (callers > 0) {
    // Squeeze spots: tighten bluff-raises, widen speculative calls (better implied odds).
    raise = R(tight ? 'QQ+, AKs, AKo' : 'JJ+, AQs+, AKo, A5s:0.4');
    const spec = emptyRange();
    for (const h of HAND_CLASSES) if (isSpeculative(h)) spec[h.id] = 1;
    call = unionRange(subtractRange(call, raise), hero === 'SB' ? emptyRange() : spec);
    if (hero === 'SB') call = unionRange(call, R('22-99:0.6, ATs+:0.5, KQs:0.5'));
  }
  call = subtractRange(call, raise);
  return { raise, call, source: `${hero} vs ${opener} open${callers ? ` + ${callers} caller${callers > 1 ? 's' : ''}` : ''}` };
}

/** Hero opened and faces a 3-bet. */
export function vs3betChart(hero: Position, threeBettorIsIP: boolean, heroWasEarly: boolean): PreflopChart {
  const raise = R(heroWasEarly ? 'KK+, AKs, AKo:0.6, A5s:0.3' : 'QQ+, AKs, AKo, A5s:0.4, A4s:0.3');
  const call = threeBettorIsIP
    ? R(heroWasEarly ? 'TT-QQ, AQs, AJs, KQs, AQo:0.5, JJ' : '77-JJ, AQs-ATs, KQs, KJs, QJs, JTs, AQo, AJo:0.3')
    : R(heroWasEarly ? '99-QQ, AQs, AJs, KQs, JTs:0.5, T9s:0.5, AQo' : '66-JJ, AQs-A9s, KQs-KTs, QJs, JTs, T9s, 98s:0.5, AQo, AJo:0.5, KQo:0.5');
  return { raise, call: subtractRange(call, raise), source: `${hero} open facing a 3-bet ${threeBettorIsIP ? 'from behind' : 'from the blinds'}` };
}

/** Hero 3-bet and faces a 4-bet (or bigger). */
export function vs4betChart(): PreflopChart {
  return { raise: R('KK+, AKs, AKo:0.5'), call: R('QQ, JJ:0.5, AKo:0.5, AQs:0.3'), source: '3-bettor facing a 4-bet' };
}

/** Hero facing one or more limpers (no raise). */
export function vsLimpChart(hero: Position, limpers: number): PreflopChart {
  if (hero === 'BB') {
    return { raise: R('99+, AJs+, KQs, AQo+, ATs:0.5'), call: R('22+, A2s+, K2s+, Q2s+, J2s+, T2s+, 92s+, 82s+, 72s+, 62s+, 52s+, 42s+, 32s, A2o+, K2o+, Q2o+, J2o+, T2o+, 92o+, 82o+, 72o+, 62o+, 52o+, 42o+, 32o'), source: 'BB vs limp(s): check the rest' };
  }
  const base = rfiRange(hero === 'UTG' ? 'HJ' : hero);
  // iso range: top ~60% of the open range, shrinking with more limpers
  const keep = Math.max(0.35, 0.65 - 0.1 * (limpers - 1));
  const raise = emptyRange();
  const call = emptyRange();
  const inRange = CLASSES_BY_STRENGTH.filter((h) => base[h.id] > 0);
  const nKeep = Math.round(inRange.length * keep);
  inRange.forEach((h, i) => {
    if (i < nKeep) raise[h.id] = base[h.id];
    else if (isSpeculative(h) || h.suited) call[h.id] = base[h.id];
  });
  for (const h of HAND_CLASSES) if (isSpeculative(h) && raise[h.id] === 0) call[h.id] = Math.max(call[h.id], hero === 'SB' ? 1 : 0.7);
  return { raise, call, source: `${hero} vs ${limpers} limper${limpers > 1 ? 's' : ''}` };
}

/** Effective-stack adjustments: short stacks drop speculative calls, deep stacks add some. */
export function adjustChartForDepth(chart: PreflopChart, effBB: number, callAmountBB: number): PreflopChart {
  if (effBB >= 40 && effBB <= 150) return chart;
  const call = new Float64Array(chart.call);
  const raise = new Float64Array(chart.raise);
  for (const h of HAND_CLASSES) {
    if (!isSpeculative(h)) continue;
    if (effBB < 40 || (callAmountBB > 0 && effBB / callAmountBB < 15)) {
      call[h.id] = 0;
      if (!h.pair) raise[h.id] = 0; // no light 3-bets with small suited hands when short
    } else if (effBB > 150 && call[h.id] > 0) {
      call[h.id] = Math.min(1, call[h.id] + 0.3);
    }
  }
  return { raise, call, source: chart.source + (effBB < 40 ? ' (short-stack adjusted)' : effBB > 150 ? ' (deep-stack adjusted)' : '') };
}

export function chartFreqs(chart: PreflopChart, classId: number): { raise: number; call: number; fold: number } {
  const raise = Math.min(1, chart.raise[classId]);
  const call = Math.min(1 - raise, chart.call[classId]);
  return { raise, call, fold: Math.max(0, 1 - raise - call) };
}
