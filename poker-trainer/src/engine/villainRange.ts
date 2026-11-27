import { Archetype } from './archetypes';
import { preflopWidths } from './bot';
import { Card, rankOf, suitOf } from './cards';
import { evaluate, straightHigh } from './evaluator';
import { HandState, Street, playerAt } from './game';
import { bandRange, topRange, unionRange, subtractRange } from './preflop';
import { ClassRange, WeightedCombo, combosToClassRange, rangeComboCount, rangeToCombos } from './ranges';
import { preflopSituation } from './situation';

export interface RangeSnapshot {
  street: Street;
  label: string;
  range: ClassRange;
  combos: number;
  actionIndex: number;
}

export interface VillainModel {
  seat: number;
  combos: WeightedCombo[];
  snapshots: RangeSnapshot[];
  preflopLabel: string;
}

function allHands(): ClassRange {
  return topRange(100);
}

/** Board cards visible at a given action index. */
export function boardAt(s: HandState, street: Street): Card[] {
  const n = street === 'preflop' ? 0 : street === 'flop' ? 3 : street === 'turn' ? 4 : 5;
  return s.board.slice(0, n);
}

/** Preflop range for a player's preflop line, given an archetype model. */
export function preflopRangeFor(s: HandState, seat: number, arch: Archetype, upto: number): { range: ClassRange; label: string } {
  const p = playerAt(s, seat);
  const w = preflopWidths(arch, p.position);
  const acts = s.actions.slice(0, upto);
  let range = allHands();
  let label = p.position === 'BB' ? 'BB (any two cards)' : 'no voluntary action yet';
  for (let i = 0; i < acts.length; i++) {
    const a = acts[i];
    if (a.street !== 'preflop' || a.seat !== seat) continue;
    if (a.type === 'post-sb' || a.type === 'post-bb' || a.type === 'return' || a.type === 'fold') continue;
    const sit = preflopSituation(s, seat, i);
    if (a.type === 'raise' || a.type === 'bet') {
      if (sit.level === 0) {
        range = sit.limpers.length ? topRange(w.openW * 0.75) : topRange(w.openW);
        label = sit.limpers.length ? `iso-raised from ${p.position}` : `opened from ${p.position}`;
      } else if (sit.level === 1) {
        range = unionRange(topRange(w.threeW), scale(bandRange(35, 65), arch.bluffFreq * 0.12));
        label = `3-bet from ${p.position}`;
      } else if (sit.level === 2) {
        range = topRange(w.fourW);
        label = '4-bet';
      } else {
        range = topRange(w.jamW);
        label = '5-bet / jam';
      }
    } else if (a.type === 'call') {
      if (sit.level === 0) {
        const trap = scale(topRange(w.openW), arch.limpFreq > 0.5 ? arch.slowplay * 0.4 : 0);
        range = unionRange(bandRange(w.openW, Math.max(w.openW + 1, w.vpipW)), trap);
        if (p.position === 'SB') range = unionRange(range, bandRange(w.openW, Math.min(95, w.vpipW * 1.6)));
        label = `limped from ${p.position}`;
      } else if (sit.level === 1) {
        const prev = range;
        const call = bandRange(w.threeW, w.callW * (sit.callersAfterLastRaise.length ? 1.1 : 1));
        range = label.startsWith('limped') ? intersect(prev, call) : call;
        label = label.startsWith('limped') ? `limp-called from ${p.position}` : `called an open from ${p.position}`;
      } else if (sit.level === 2) {
        range = sit.seatIsOpener ? bandRange(w.fourW, w.contW) : topRange(4);
        label = sit.seatIsOpener ? 'opened, then called a 3-bet' : 'called a 3-bet cold';
      } else {
        range = topRange(w.jamW * 1.6);
        label = 'called a 4-bet+';
      }
    } else if (a.type === 'check') {
      // BB checking its option in a limped pot: everything except its raising range
      range = subtractRange(allHands(), topRange(w.openW * 0.5));
      label = 'checked the BB option';
    }
  }
  return { range, label };
}

function scale(r: ClassRange, k: number): ClassRange {
  const o = new Float64Array(169);
  for (let i = 0; i < 169; i++) o[i] = r[i] * k;
  return o;
}

function intersect(a: ClassRange, b: ClassRange): ClassRange {
  const o = new Float64Array(169);
  for (let i = 0; i < 169; i++) o[i] = Math.min(a[i], b[i]);
  return o;
}

/** Fast draw check for range narrowing: flush draw or open-ended/double-gutter straight draw. */
export function hasDraw(c1: Card, c2: Card, board: readonly Card[]): { strong: boolean; weak: boolean } {
  if (board.length >= 5) return { strong: false, weak: false };
  const suits = [0, 0, 0, 0];
  let mask = 0;
  for (const c of [c1, c2, ...board]) {
    suits[suitOf(c)]++;
    mask |= 1 << rankOf(c);
  }
  const fd = (suits[suitOf(c1)] === 4) || (suits[suitOf(c2)] === 4);
  let fills = 0;
  if (straightHigh(mask) < 0) for (let r = 0; r < 13; r++) if (!(mask & (1 << r)) && straightHigh(mask | (1 << r)) >= 0) fills++;
  return { strong: fd || fills >= 2, weak: fills === 1 };
}

/** Narrow weighted combos after a postflop action. */
export function narrowCombos(
  combos: WeightedCombo[],
  board: readonly Card[],
  action: 'bet' | 'raise' | 'call' | 'check',
  arch: Archetype,
  betFrac: number,
): WeightedCombo[] {
  if (!combos.length) return combos;
  const scored = combos.map((c, i) => ({ i, s: evaluate([c.c1, c.c2, ...board]) }));
  scored.sort((a, b) => a.s - b.s);
  const totalW = combos.reduce((a, c) => a + c.w, 0);
  const rel = new Float64Array(combos.length);
  let cum = 0;
  for (let k = 0; k < scored.length; k++) {
    // ties share the same percentile
    let j = k;
    let wsum = 0;
    while (j < scored.length && scored[j].s === scored[k].s) {
      wsum += combos[scored[j].i].w;
      j++;
    }
    const mid = (cum + wsum / 2) / totalW;
    for (let m = k; m < j; m++) rel[scored[m].i] = mid;
    cum += wsum;
    k = j - 1;
  }
  const tellBig = (arch.id === 'nit' || arch.id === 'tight-passive' || arch.id === 'tag') && betFrac >= 0.75 ? 0.08 : 0;
  const out: WeightedCombo[] = [];
  for (let i = 0; i < combos.length; i++) {
    const c = combos[i];
    const r = rel[i];
    const d = hasDraw(c.c1, c.c2, board);
    let m = 1;
    if (action === 'bet' || action === 'raise') {
      const vt = (action === 'raise' ? 0.82 - arch.aggression * 0.17 : 0.62 - arch.aggression * 0.2) + tellBig;
      if (r >= vt) m = 1;
      else if (d.strong) m = Math.max(0.15, arch.semiBluff * (action === 'raise' ? 0.6 : 0.9));
      else if (d.weak) m = Math.max(0.05, arch.semiBluff * 0.4);
      else m = Math.max(0.02, arch.bluffFreq * (action === 'raise' ? 0.25 : 0.55)) * (1 - r);
    } else if (action === 'call') {
      if (r >= 0.88) m = Math.min(1, arch.slowplay + (1 - arch.aggression) * 0.6);
      else if (r >= 0.35) m = 1;
      else if (d.strong || d.weak) m = d.strong ? 1 : 0.6;
      else m = Math.max(0.05, arch.callDown * 0.6) * (0.4 + r);
    } else {
      if (r >= 0.8) m = Math.min(1, arch.slowplay + (1 - arch.aggression) * 0.45);
      else m = 1;
    }
    const w = c.w * m;
    if (w > 0.0005) out.push({ ...c, w });
  }
  return out.length ? out : combos;
}

/**
 * Model a villain's range from the hand history up to (not including) action index `upto`.
 * `dead` should be the cards the observer knows (hero's hole cards).
 */
export function modelVillainRange(s: HandState, seat: number, arch: Archetype, upto: number, dead: readonly Card[]): VillainModel {
  const pre = preflopRangeFor(s, seat, arch, upto);
  const acts = s.actions.slice(0, upto);
  const lastStreet = acts.length ? acts[acts.length - 1].street : 'preflop';
  // board known at decision time = board of the street of the next action
  const nextStreet = s.actions[upto]?.street ?? (s.street === 'showdown' ? 'river' : s.street);
  const visibleStreet = nextStreet === 'showdown' ? lastStreet : nextStreet;
  const visible = boardAt(s, visibleStreet);
  let combos = rangeToCombos(pre.range, [...dead, ...visible]);
  const snapshots: RangeSnapshot[] = [
    { street: 'preflop', label: `Preflop: ${pre.label}`, range: combosToClassRange(combos), combos: Math.round(rangeComboCount(combosToClassRange(combos))), actionIndex: -1 },
  ];
  for (let i = 0; i < acts.length; i++) {
    const a = acts[i];
    if (a.seat !== seat || a.street === 'preflop') continue;
    if (a.type !== 'bet' && a.type !== 'raise' && a.type !== 'call' && a.type !== 'check') continue;
    const board = boardAt(s, a.street);
    const betFrac = a.type === 'bet' || a.type === 'raise' ? (a.added) / Math.max(1, a.potBefore) : a.toCallBefore / Math.max(1, a.potBefore);
    combos = narrowCombos(combos, board, a.type, arch, betFrac);
    const r = combosToClassRange(combos);
    const verb = a.type === 'bet' ? `bet ${Math.round(betFrac * 100)}% pot` : a.type === 'raise' ? 'raised' : a.type === 'call' ? 'called' : 'checked';
    snapshots.push({ street: a.street, label: `${a.street[0].toUpperCase() + a.street.slice(1)}: ${verb}`, range: r, combos: Math.round(combos.reduce((x, c) => x + c.w, 0)), actionIndex: i });
  }
  return { seat, combos, snapshots, preflopLabel: pre.label };
}
