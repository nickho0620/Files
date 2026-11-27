import { ARCHETYPES, Archetype } from './archetypes';
import { Card, cardPretty, cardsPretty, rankOf, RANK_CHARS } from './cards';
import { evaluate, categoryOf, CATEGORY_NAMES } from './evaluator';
import { equityMultiway, equityPerCombo, equityVsSubset } from './equity';
import { HandState, LegalActions, PlayerAction, legalActions, playerAt, potTotal } from './game';
import {
  POT_ODDS_BENCHMARKS, SET_ON_FLOP, alpha, impliedOddsNeeded, mdf, nearestBenchmark, pct, potOddsRatio, requiredEquity,
  ruleOf2and4, setMiningRatio, setMiningRequirement, spr as sprOf,
} from './odds';
import { Position } from './positions';
import {
  CLASS_PERCENTILE, PreflopChart, adjustChartForDepth, chartFreqs, rfiRange, subtractRange, topRange, unionRange,
  vs3betChart, vs4betChart, vsLimpChart, vsOpenChart,
} from './preflop';
import { ClassRange, HAND_CLASSES, WeightedCombo, classOfCards, liveCombosOfClass, rangePercent } from './ranges';
import { Read, readJustifiesExploit } from './reads';
import { Rng } from './rng';
import { isInPosition, preflopSituation, PreflopSituation } from './situation';
import { analyzeBoard, computeOuts, OutsReport } from './texture';
import { VillainModel, hasDraw, modelVillainRange } from './villainRange';

export type Grade = 'Best' | 'Good' | 'Slight mistake' | 'Mistake' | 'Blunder';
export const GRADES: Grade[] = ['Best', 'Good', 'Slight mistake', 'Mistake', 'Blunder'];
export type Layer = 'baseline' | 'exploit' | 'guess' | 'missed-exploit';
export type SpotType =
  | 'Preflop opens' | 'Vs limpers' | 'BB defense' | 'Facing opens' | '3-bet pots'
  | 'C-betting' | 'Facing c-bets' | 'Turn barrels' | 'River bets' | 'River calls' | 'Implied-odds calls' | 'Other postflop';

export interface OptionEV {
  label: string;
  key: string;
  baseline: number; // bb
  exploit: number | null; // bb
  isHero: boolean;
}

export interface ImpliedOddsInfo {
  hitNext: number;
  neededPayoff: number; // chips
  effBehind: number; // chips after calling
  coverRatio: number; // effBehind / neededPayoff
  payoffLikelihood: number;
  payoffSource: string;
  verdict: string;
  reverse: string[];
}

export interface MathBlock {
  pot: number;
  toCall: number;
  potOdds: string | null;
  requiredEquity: number | null;
  heroEquity: number | null;
  heroEquityExploit: number | null;
  equityMethod: string;
  effStack: number;
  spr: number | null;
  mdf: number | null;
  alphaLines: string[];
  texture: string[];
  outs: string[];
  outsReport: OutsReport | null;
  implied: ImpliedOddsInfo | null;
  setMining: { ratio: number; requirement: number; verdict: string } | null;
  blockers: string[];
  quick: string[];
  chart: string | null;
}

export interface DecisionReview {
  actionIndex: number;
  street: HandState['street'];
  heroAction: string;
  situation: string;
  grade: Grade;
  evLossBB: number;
  baselineLossBB: number;
  exploitLossBB: number | null;
  layer: Layer;
  leakType: 'baseline' | 'adaptation' | null;
  close: boolean;
  confidenceNote: string;
  baselineRec: string;
  exploitRec: string | null;
  exploitEvidence: string[];
  options: OptionEV[];
  math: MathBlock;
  explanation: string[];
  spotType: SpotType;
  position: Position;
  stackDepthBB: number;
  villainSeat: number | null;
}

export interface DecisionInput {
  state: HandState; // state BEFORE hero's action (hero is to act)
  action: PlayerAction;
  actionIndex: number; // index the hero action will have in state.actions
  reads: Record<number, Read>;
  names: Record<number, string>;
  fmt: (chips: number) => string;
}

// ---------------------------------------------------------------------------

export function gradeFromLoss(lossBB: number, potBB: number): Grade {
  const p = Math.max(potBB, 1);
  if (lossBB <= Math.max(0.12, 0.015 * p)) return 'Best';
  if (lossBB <= Math.max(0.45, 0.045 * p)) return 'Good';
  if (lossBB <= Math.max(1.5, 0.11 * p)) return 'Slight mistake';
  if (lossBB <= Math.max(4, 0.28 * p)) return 'Mistake';
  return 'Blunder';
}

const gradeIdx = (g: Grade) => GRADES.indexOf(g);

function actionLabel(a: PlayerAction, s: HandState, fmt: (c: number) => string): string {
  const la = legalActions(s)!;
  const p = playerAt(s, s.toAct!);
  switch (a.type) {
    case 'fold':
      return 'Fold';
    case 'check':
      return 'Check';
    case 'call':
      return `Call ${fmt(la.callAmount)}${la.callAmount >= p.stack ? ' (all-in)' : ''}`;
    default: {
      const to = a.amount!;
      const allIn = to >= la.maxRaiseTo;
      if (la.isBet) {
        const frac = to / Math.max(1, potTotal(s));
        return `${allIn ? 'All-in bet' : 'Bet'} ${fmt(to)} (${Math.round(frac * 100)}% pot)`;
      }
      return `${allIn ? 'All-in raise' : 'Raise'} to ${fmt(to)}`;
    }
  }
}

function mainVillain(s: HandState, hero: number): number | null {
  const opps = s.players.filter((p) => p.seat !== hero && !p.folded);
  if (!opps.length) return null;
  // the player who made the current bet, else preflop aggressor, else biggest stack in the pot
  const lastBet = [...s.actions].reverse().find((a) => a.street === s.street && (a.type === 'bet' || a.type === 'raise') && a.seat !== hero);
  if (lastBet && opps.some((o) => o.seat === lastBet.seat)) return lastBet.seat;
  if (s.preflopAggressor !== null && s.preflopAggressor !== hero && opps.some((o) => o.seat === s.preflopAggressor)) return s.preflopAggressor;
  return opps.sort((a, b) => b.totalCommitted - a.totalCommitted)[0].seat;
}

function blockerLines(hole: readonly Card[], board: readonly Card[], villain: VillainModel | null): string[] {
  const out: string[] = [];
  if (!villain) return out;
  // value classes in villain range most affected by hero's cards
  const classW = new Map<number, number>();
  for (const c of villain.combos) classW.set(c.classId, (classW.get(c.classId) ?? 0) + c.w);
  const affected: { label: string; without: number; withB: number }[] = [];
  for (const [id] of classW) {
    const h = HAND_CLASSES[id];
    const without = liveCombosOfClass(h, board).length;
    const withB = liveCombosOfClass(h, [...board, ...hole]).length;
    if (withB < without) affected.push({ label: h.label, without, withB });
  }
  affected.sort((a, b) => (CLASS_PERCENTILE[HAND_CLASSES.find((h) => h.label === a.label)!.id]) - CLASS_PERCENTILE[HAND_CLASSES.find((h) => h.label === b.label)!.id]);
  if (affected.length) {
    out.push(
      `Blockers: your ${cardsPretty(hole)} remove combos from villain's range — ` +
        affected.slice(0, 4).map((a) => `${a.label} ${a.without}→${a.withB}`).join(', ') + '.',
    );
  }
  if (board.length >= 3) {
    const sc = evaluate([...hole, ...board]);
    const cat = categoryOf(sc);
    if (cat === 1) {
      const boardRanks = board.map(rankOf);
      const pairCard = hole.find((h) => boardRanks.includes(rankOf(h)));
      const pocket = rankOf(hole[0]) === rankOf(hole[1]);
      if (pairCard !== undefined && !pocket) {
        const kick = hole.find((h) => h !== pairCard)!;
        out.push(`Kicker vs blocker: ${cardPretty(pairCard)} makes your pair; ${cardPretty(kick)} is your kicker (it decides ties against the same pair). A card only "blocks" combos villain could hold — e.g. ${cardPretty(pairCard)} also blocks villain's ${RANK_CHARS[rankOf(pairCard)]}x hands.`);
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Preflop grading
// ---------------------------------------------------------------------------

type PreCat = 'raise' | 'call' | 'fold';

function boundaryPct(r: ClassRange): number {
  let mx = 0;
  for (const h of HAND_CLASSES) if (r[h.id] >= 0.5) mx = Math.max(mx, CLASS_PERCENTILE[h.id]);
  return mx || 1;
}

function preflopChartFor(s: HandState, hero: number, sit: PreflopSituation, effBB: number, toCallBB: number): PreflopChart | null {
  const me = playerAt(s, hero);
  let chart: PreflopChart;
  switch (sit.type) {
    case 'unopened':
      if (me.position === 'BB') return null;
      chart = { raise: rfiRange(me.position), call: new Float64Array(169), source: `${me.position} open-raise (RFI) chart` };
      break;
    case 'limped':
      chart = vsLimpChart(me.position, sit.limpers.length);
      break;
    case 'vs-open':
      chart = vsOpenChart(me.position, sit.openerPos ?? 'CO', sit.callersAfterLastRaise.length);
      break;
    case 'vs-3bet':
      if (sit.seatIsOpener) {
        const ip = sit.lastRaiserSeat !== null && isInPosition(s, sit.lastRaiserSeat, hero);
        chart = vs3betChart(me.position, ip, me.position === 'UTG' || me.position === 'HJ');
      } else chart = { raise: topRange(2.5), call: topRange(4.5), source: 'cold-caller facing a squeeze' };
      break;
    default:
      chart = vs4betChart();
  }
  return adjustChartForDepth(chart, effBB, toCallBB);
}

function exploitPreflopChart(s: HandState, hero: number, sit: PreflopSituation, chart: PreflopChart, reads: Record<number, Read>): { chart: PreflopChart; notes: string[]; seat: number | null } | null {
  const me = playerAt(s, hero);
  const justified = (seat: number | null) => (seat !== null && reads[seat] && readJustifiesExploit(reads[seat]) ? reads[seat] : null);
  const contBound = boundaryPct(unionRange(chart.raise, chart.call));
  if (sit.type === 'vs-open' || sit.type === 'vs-3bet') {
    const r = justified(sit.lastRaiserSeat);
    if (!r) return null;
    const g = r.guess!;
    if (g === 'maniac' || g === 'lag') {
      const k = g === 'maniac' ? 1.5 : 1.25;
      const raise = unionRange(subtractRange(chart.raise, topRange(100)), topRange(sit.type === 'vs-open' ? (g === 'maniac' ? 9 : 6) : 5));
      const call = subtractRange(unionRange(chart.call, topRange(Math.min(60, contBound * k))), raise);
      return { seat: sit.lastRaiserSeat, chart: { raise, call, source: `exploit: widen vs ${ARCHETYPES[g].name}` }, notes: [`${ARCHETYPES[g].name} raises a very wide range, so more hands have enough equity to continue, and 3-betting for value gets called by worse.`] };
    }
    if (g === 'nit' || g === 'tight-passive') {
      const raise = topRange(sit.type === 'vs-open' ? 2.6 : 1.8);
      const call = subtractRange(topRange(contBound * 0.65), raise);
      return { seat: sit.lastRaiserSeat, chart: { raise, call, source: `exploit: tighten vs ${ARCHETYPES[g].name}` }, notes: [`${ARCHETYPES[g].name} raises a narrow, strong range — fold marginal hands, and drop light 3-bet bluffs (they only continue with the best hands).`] };
    }
    if (g === 'station') {
      const raise = topRange(7);
      const call = subtractRange(chart.call, raise);
      return { seat: sit.lastRaiserSeat, chart: { raise, call, source: 'exploit: value 3-bet vs station' }, notes: ['A calling station calls 3-bets too wide: 3-bet a wider value range and drop pure bluffs.'] };
    }
    return null;
  }
  if (sit.type === 'limped') {
    const limperReads = sit.limpers.map((x) => justified(x)).filter(Boolean) as Read[];
    if (limperReads.length && limperReads.every((r) => r.guess === 'station' || r.guess === 'tight-passive')) {
      const iso = boundaryPct(chart.raise);
      const raise = unionRange(chart.raise, topRange(Math.min(45, iso * 1.35)));
      return { seat: sit.limpers[0], chart: { raise, call: subtractRange(chart.call, raise), source: 'exploit: isolate passive limpers wider' }, notes: ['Passive limpers play fit-or-fold and call too much: isolate wider for value, size up (4–5bb + 1bb per limper), and c-bet often.'] };
    }
    return null;
  }
  if (sit.type === 'unopened' && (me.position === 'CO' || me.position === 'BTN' || me.position === 'SB')) {
    const blinds = s.players.filter((p) => (p.position === 'SB' || p.position === 'BB') && p.seat !== hero);
    const rs = blinds.map((b) => justified(b.seat));
    if (rs.length && rs.every((r) => r && (r.guess === 'nit' || r.guess === 'tight-passive'))) {
      const w = boundaryPct(chart.raise);
      return { seat: blinds[blinds.length - 1].seat, chart: { raise: topRange(Math.min(70, w * 1.3)), call: new Float64Array(169), source: 'exploit: steal wider vs tight blinds' }, notes: ['Both blinds defend too little: open wider to steal — they fold far more than the baseline assumes.'] };
    }
    if (rs.some((r) => r && (r.guess === 'maniac' || r.guess === 'station'))) {
      const w = boundaryPct(chart.raise);
      return { seat: blinds[blinds.length - 1].seat, chart: { raise: topRange(w * 0.85), call: new Float64Array(169), source: 'exploit: tighter, value-heavy opens vs sticky/aggressive blinds' }, notes: ['A sticky or hyper-aggressive blind reduces steal equity: open a slightly tighter, value-heavier range.'] };
    }
  }
  return null;
}

/** Share of a range's combos strictly stronger than a class (by preflop playability ordering). */
function rankWithin(r: ClassRange, classId: number, inside: boolean): number {
  const me = CLASS_PERCENTILE[classId];
  let stronger = 0;
  let total = 0;
  for (const h of HAND_CLASSES) {
    const w = inside ? r[h.id] : 1 - Math.min(1, r[h.id]);
    if (w <= 0) continue;
    total += w * h.combos;
    if (CLASS_PERCENTILE[h.id] < me) stronger += w * h.combos;
  }
  return total > 0 ? stronger / total : 0;
}

function preflopLoss(chart: PreflopChart, classId: number, cat: PreCat, sitType: PreflopSituation['type'], toCallBB: number): { loss: number; best: PreCat; f: ReturnType<typeof chartFreqs> } {
  const f = chartFreqs(chart, classId);
  const entries: [PreCat, number][] = [['raise', f.raise], ['call', f.call], ['fold', f.fold]];
  entries.sort((a, b) => b[1] - a[1]);
  const best = entries[0][0];
  const chosen = f[cat];
  if (chosen >= entries[0][1] - 0.001) return { loss: 0, best, f };
  if (chosen >= 0.35) return { loss: 0.05, best, f };
  if (chosen >= 0.15) return { loss: 0.25, best, f };
  const playRange = unionRange(chart.raise, chart.call);
  const scaleBy: Record<string, number> = { unopened: 1.6, limped: 0.9, 'vs-open': 1.3, 'vs-3bet': 3, 'vs-4bet': 6 };
  const sc = scaleBy[sitType] ?? 1;
  if (cat === 'fold') {
    // depth inside the playing range: 1 = strongest hand of the range, 0 = right at the edge
    const depth = 1 - rankWithin(playRange, classId, true);
    return { loss: 0.15 + sc * depth, best, f };
  }
  // how far outside the playing range: 0 = just outside, 1 = the worst hand
  const outside = rankWithin(playRange, classId, false);
  if (best === 'fold') {
    let cost: number;
    if (sitType === 'unopened') cost = cat === 'raise' ? 0.25 + 0.9 * outside : 0.5 + 0.7 * outside; // open-limping junk is worse than folding
    else if (cat === 'raise') cost = 0.4 + sc * 0.9 * outside;
    else cost = 0.2 + Math.min(toCallBB, 12) * 0.3 * (0.35 + outside);
    return { loss: cost, best, f };
  }
  if (sitType === 'unopened' && cat === 'call') return { loss: 0.35 + 0.3 * (1 - rankWithin(playRange, classId, true)), best, f }; // limping a raising hand
  // played the hand but chose call vs raise wrongly
  return { loss: 0.2 + 0.4 * (1 - rankWithin(playRange, classId, true)), best, f };
}

const catOf = (a: PlayerAction): PreCat => (a.type === 'fold' ? 'fold' : a.type === 'call' || a.type === 'check' ? 'call' : 'raise');
const catWord = (c: PreCat, sit: PreflopSituation, isBB: boolean): string => {
  if (c === 'fold') return 'fold';
  if (c === 'call') return sit.type === 'unopened' ? (isBB ? 'check' : 'limp') : sit.type === 'limped' ? (isBB ? 'check' : 'over-limp') : 'call';
  return sit.type === 'unopened' ? 'open-raise' : sit.type === 'limped' ? 'iso-raise' : sit.type === 'vs-open' ? '3-bet' : sit.type === 'vs-3bet' ? '4-bet' : 'jam';
};

// ---------------------------------------------------------------------------
// Postflop EV model
// ---------------------------------------------------------------------------

interface EvContext {
  s: HandState;
  hero: number;
  la: LegalActions;
  pot: number;
  bb: number;
  heroInPos: boolean;
  effBehind: number; // effective chips behind before acting
  outs: OutsReport | null;
}

interface ModelEval {
  eq: number;
  pcs: { model: VillainModel; arch: Archetype; pc: ReturnType<typeof equityPerCombo>; cont: Float64Array; strongShare: number }[];
  evOf: (cand: Cand) => number;
  implied: (callChips: number) => { add: number; info: ImpliedOddsInfo | null };
}

interface Cand {
  key: string;
  label: string;
  action: PlayerAction;
  heroAdd: number; // chips hero adds
}

function continueScores(model: VillainModel, board: readonly Card[]): Float64Array {
  const combos = model.combos;
  const scores = combos.map((c) => evaluate([c.c1, c.c2, ...board]));
  const order = scores.map((_, i) => i).sort((a, b) => scores[a] - scores[b]);
  const tw = combos.reduce((a, c) => a + c.w, 0);
  const rel = new Float64Array(combos.length);
  let cum = 0;
  for (const i of order) {
    rel[i] = (cum + combos[i].w / 2) / tw;
    cum += combos[i].w;
  }
  for (let i = 0; i < combos.length; i++) {
    const d = hasDraw(combos[i].c1, combos[i].c2, board);
    if (d.strong) rel[i] = Math.max(rel[i], 0.62);
    else if (d.weak) rel[i] = Math.max(rel[i], rel[i] + 0.12);
  }
  return rel;
}

/** Weighted share of a range holding a pair+ that uses a hole card, or a real draw. */
function realHandShare(model: VillainModel, board: readonly Card[]): number {
  const boardCat = categoryOf(evaluate(board));
  let tw = 0;
  let sw = 0;
  for (const c of model.combos) {
    tw += c.w;
    const cat = categoryOf(evaluate([c.c1, c.c2, ...board]));
    if (cat > boardCat || hasDraw(c.c1, c.c2, board).strong) sw += c.w;
  }
  return tw > 0 ? sw / tw : 0.5;
}

function evalModel(ctx: EvContext, villains: { model: VillainModel; arch: Archetype }[], mode: 'baseline' | 'exploit', rng: Rng): ModelEval {
  const { s, hero } = ctx;
  const me = playerAt(s, hero);
  const board = s.board;
  const pcs = villains.map((v) => ({ ...v, pc: equityPerCombo(me.hole, board, v.model.combos, rng, 70, 30), cont: continueScores(v.model, board), strongShare: realHandShare(v.model, board) }));
  let eq: number;
  if (pcs.length === 1) eq = pcs[0].pc.total;
  else eq = equityMultiway(me.hole, board, villains.map((v) => v.model.combos), rng, 1500).equity;
  const hu = pcs.length === 1;
  const river = s.street === 'river';
  const realization = (eqv: number) => {
    if (river) return 1;
    let r = ctx.heroInPos ? 0.97 : 0.86;
    if (!hu) r -= 0.04;
    if (eqv > 0.7) r += 0.05;
    if (ctx.outs?.isDraw && eqv < 0.45) r -= ctx.heroInPos ? 0.04 : 0.08;
    return r;
  };
  const payoff = mode === 'baseline' ? 0.4 : villains.reduce((a, v) => Math.max(a, v.arch.payoff), 0);
  const payoffSource = mode === 'baseline' ? 'baseline assumption: a typical opponent pays off ~40% of later bets' : `read model: ${villains.map((v) => v.arch.name).join(', ')} pay${villains.length > 1 ? '' : 's'} off ~${Math.round(payoff * 100)}% of later bets`;
  const implied = (callChips: number): { add: number; info: ImpliedOddsInfo | null } => {
    const outs = ctx.outs;
    if (!outs || river || outs.outs.length === 0) return { add: 0, info: null };
    const effAfter = Math.max(0, ctx.effBehind - callChips - (playerAt(s, hero).streetCommitted));
    if (effAfter <= 0) return { add: 0, info: null };
    const hit = (outs.clean + outs.tainted * 0.5) / outs.unseen;
    const potAfter = ctx.pot + callChips;
    const laterBet = Math.min(effAfter, potAfter * 0.75);
    const add = hit * payoff * laterBet;
    const taintShare = outs.outs.length ? outs.tainted / outs.outs.length : 0;
    const reverseLoss = (outs.outs.length / outs.unseen) * taintShare * 0.5 * laterBet * 0.5;
    const needed = impliedOddsNeeded(ctx.pot, callChips, Math.max(hit, 0.0001));
    const reverse: string[] = [];
    if (outs.tainted > 0) reverse.push(`${outs.tainted} of your ${outs.outs.length} outs are tainted (marked *): when they hit you can still lose a big pot — reverse implied odds.`);
    if (outs.flushDraw && !outs.flushDraw.nut) reverse.push('Your flush draw is not to the nut flush: a higher flush can stack you when you hit.');
    if (outs.straightDraw && outs.outs.some((o) => o.note?.startsWith('low end'))) reverse.push('Some straight outs make the low end of the straight (a bigger straight is possible).');
    const cover = needed > 0 ? effAfter / needed : Infinity;
    const verdict = needed <= 0
      ? 'Direct pot odds already justify the call — no implied odds needed.'
      : cover < 1
        ? `Not enough behind: you need ${(needed / ctx.bb).toFixed(1)}bb more when you hit but only ${(effAfter / ctx.bb).toFixed(1)}bb remain.`
        : payoff * Math.min(effAfter, potAfter * 0.75) >= needed
          ? `Implied odds can cover it: you need ${(needed / ctx.bb).toFixed(1)}bb extra on later streets and ${(effAfter / ctx.bb).toFixed(1)}bb are behind.`
          : `Stacks cover it (${(effAfter / ctx.bb).toFixed(1)}bb behind) but this opponent is unlikely to pay off the ${(needed / ctx.bb).toFixed(1)}bb you need.`;
    return { add: add - reverseLoss, info: { hitNext: hit, neededPayoff: needed, effBehind: effAfter, coverRatio: cover, payoffLikelihood: payoff, payoffSource, verdict, reverse } };
  };
  const foldMult = mode === 'baseline' ? 1 : villains.reduce((a, v) => a + v.arch.foldMult, 0) / villains.length;
  const evOf = (c: Cand): number => {
    const P = ctx.pot;
    if (c.action.type === 'fold') return 0;
    if (c.action.type === 'check') return realization(eq) * eq * P;
    if (c.action.type === 'call') {
      const C = c.heroAdd;
      const allInCall = C >= me.stack || villains.every((v) => playerAt(s, v.model.seat).allIn);
      const R = allInCall ? 1 : realization(eq);
      const imp = allInCall ? 0 : implied(C).add;
      return R * eq * (P + C) - C + imp;
    }
    // bet / raise
    const A = c.heroAdd;
    const to = c.action.amount!;
    const a = A / (P + A);
    // continue frequency: MDF in the baseline; MDF^foldMult for a read (stations continue more, nits less),
    // capped by the share of the range that has a real hand (pair+ using a hole card, or a draw).
    let contShare = 0;
    for (const v of pcs) contShare += v.strongShare;
    contShare /= pcs.length;
    const sticky = Math.min(1, 0.55 + 0.45 / Math.max(0.4, foldMult));
    let cont = Math.pow(1 - a, foldMult);
    // Baseline: villain defends near MDF (GTO assumption), blended with how many real hands (pair+/draws) it
    // holds — a capped, weak range cannot defend fully with pure air. Read: tight folders (fold multiplier ≥ 1)
    // give up their air entirely; stations and maniacs call with anything.
    if (mode === 'baseline') cont = 0.5 * cont + 0.5 * Math.max(0.03, Math.min(cont, contShare * 0.9 + 0.05));
    else if (foldMult >= 1) cont = Math.max(0.03, Math.min(cont, contShare * sticky + 0.03));
    let fe = Math.min(0.97, Math.max(0.02, 1 - cont));
    if (!hu) fe = Math.pow(fe, Math.max(1, villains.length * 0.75));
    // villain continuing range: top (1-fe) by continue score
    let eqCont = 0;
    let wsum = 0;
    let villainAdd = 0;
    for (const v of pcs) {
      const vp = playerAt(s, v.model.seat);
      villainAdd += Math.min(to - vp.streetCommitted, vp.stack);
      const idx = v.model.combos.map((_, i) => i).filter((i) => !Number.isNaN(v.pc.eq[i]));
      idx.sort((x, y) => v.cont[y] - v.cont[x]);
      const tw = idx.reduce((t, i) => t + v.model.combos[i].w, 0);
      let acc = 0;
      const keep: number[] = [];
      for (const i of idx) {
        if (acc >= tw * (1 - (hu ? fe : Math.pow(fe, 1 / Math.max(1, villains.length * 0.75))))) break;
        keep.push(i);
        acc += v.model.combos[i].w;
      }
      const e = keep.length ? equityVsSubset(v.pc, v.model.combos, keep) : v.pc.total;
      eqCont += e * acc;
      wsum += acc;
    }
    eqCont = wsum > 0 ? eqCont / wsum : eq;
    if (!hu) eqCont = Math.min(eqCont, eq * 1.05) * 0.9; // multiway: callers' ranges overlap; be conservative
    const allIn = to >= ctx.la.maxRaiseTo;
    const R = allIn ? 1 : realization(eqCont);
    const calledPot = P + A + Math.min(villainAdd, A + (pcs.length - 1) * A);
    return fe * P + (1 - fe) * (R * eqCont * calledPot - A);
  };
  return { eq, pcs, evOf, implied };
}

function buildCandidates(s: HandState, la: LegalActions, heroAction: PlayerAction, fmt: (c: number) => string): Cand[] {
  const me = playerAt(s, la.seat);
  const out: Cand[] = [];
  const pot = potTotal(s);
  if (la.canFold) out.push({ key: 'fold', label: 'Fold', action: { type: 'fold' }, heroAdd: 0 });
  if (la.canCheck) out.push({ key: 'check', label: 'Check', action: { type: 'check' }, heroAdd: 0 });
  if (la.canCall) out.push({ key: 'call', label: `Call ${fmt(la.callAmount)}`, action: { type: 'call' }, heroAdd: la.callAmount });
  if (la.canRaise) {
    const sizes: { key: string; to: number; label: string }[] = [];
    if (la.isBet) {
      for (const f of [0.33, 0.66, 1.0, 1.5]) {
        const to = Math.round(pot * f);
        sizes.push({ key: `bet${f}`, to, label: `Bet ${Math.round(f * 100)}% (${fmt(to)})` });
      }
    } else {
      const facing = s.currentBet;
      for (const m of [2.5, 3.5]) {
        const to = Math.round(facing * m + (pot - facing - me.streetCommitted) * (m - 2.5 > 0 ? 0.3 : 0.15));
        sizes.push({ key: `raise${m}`, to, label: `Raise to ${fmt(to)}` });
      }
    }
    sizes.push({ key: 'allin', to: la.maxRaiseTo, label: `All-in ${fmt(la.maxRaiseTo)}` });
    const seen = new Set<number>();
    for (const z of sizes) {
      const to = Math.min(la.maxRaiseTo, Math.max(la.minRaiseTo, z.to));
      if (seen.has(to)) continue;
      seen.add(to);
      out.push({ key: z.key, label: to >= la.maxRaiseTo ? `All-in ${fmt(la.maxRaiseTo)}` : z.label.replace(/\(.*\)|to .*/, (m) => (m.startsWith('to') ? `to ${fmt(to)}` : `(${fmt(to)})`)), action: { type: la.isBet ? 'bet' : 'raise', amount: to }, heroAdd: to - me.streetCommitted });
    }
    if ((heroAction.type === 'bet' || heroAction.type === 'raise') && heroAction.amount !== undefined && !seen.has(heroAction.amount)) {
      const to = heroAction.amount;
      out.push({ key: 'hero', label: `${la.isBet ? 'Bet' : 'Raise to'} ${fmt(to)} (yours)`, action: { type: la.isBet ? 'bet' : 'raise', amount: to }, heroAdd: to - me.streetCommitted });
    }
  }
  return out;
}

function heroCandKey(cands: Cand[], a: PlayerAction): string {
  if (a.type === 'fold' || a.type === 'check' || a.type === 'call') return a.type;
  const exact = cands.find((c) => (c.action.type === 'bet' || c.action.type === 'raise') && c.action.amount === a.amount);
  return exact ? exact.key : 'hero';
}

function spotTypeFor(s: HandState, hero: number, a: PlayerAction, outs: OutsReport | null): SpotType {
  const me = playerAt(s, hero);
  if (s.street === 'preflop') {
    const sit = preflopSituation(s, hero);
    if (sit.type === 'unopened') return me.position === 'BB' ? 'Vs limpers' : 'Preflop opens';
    if (sit.type === 'limped') return 'Vs limpers';
    if (sit.type === 'vs-open') return me.position === 'BB' ? 'BB defense' : 'Facing opens';
    return '3-bet pots';
  }
  const la = legalActions(s)!;
  const pre3bet = s.actions.filter((x) => x.street === 'preflop' && x.type === 'raise').length >= 2;
  if (a.type === 'call' && outs?.isDraw && s.street !== 'river') return 'Implied-odds calls';
  if (la.toCall === 0) {
    if (s.street === 'flop' && s.preflopAggressor === hero) return 'C-betting';
    const flopAgg = [...s.actions].reverse().find((x) => x.street === 'flop' && (x.type === 'bet' || x.type === 'raise'));
    if (s.street === 'turn' && flopAgg?.seat === hero) return 'Turn barrels';
    if (s.street === 'river') return 'River bets';
  } else {
    if (s.street === 'river') return 'River calls';
    if (s.street === 'flop' && s.lastAggressor === s.preflopAggressor && s.preflopAggressor !== hero) return 'Facing c-bets';
  }
  return pre3bet ? '3-bet pots' : 'Other postflop';
}

// ---------------------------------------------------------------------------

export function gradeDecision(input: DecisionInput, rng: Rng): DecisionReview {
  const { state: s, action, reads, fmt } = input;
  const hero = s.toAct!;
  const me = playerAt(s, hero);
  const la = legalActions(s)!;
  const bb = s.config.bb;
  const pot = potTotal(s);
  const potBB = pot / bb;
  const vSeat = mainVillain(s, hero);
  const opps = s.players.filter((p) => p.seat !== hero && !p.folded);
  const effStack = Math.min(me.stack + me.streetCommitted, Math.max(...opps.map((o) => o.stack + o.streetCommitted)));
  const effBB = effStack / bb;
  const heroInPos = vSeat !== null ? isInPosition(s, hero, vSeat) : true;
  const heroLabel = actionLabel(action, s, fmt);
  const texture = s.board.length ? analyzeBoard(s.board) : null;
  const outs = s.board.length >= 3 && s.board.length < 5 ? computeOuts(me.hole, s.board) : s.board.length === 5 ? computeOuts(me.hole, s.board) : null;
  const vName = vSeat !== null ? input.names[vSeat] ?? `Seat ${vSeat}` : 'the field';
  const vPos = vSeat !== null ? playerAt(s, vSeat).position : null;
  const read = vSeat !== null ? reads[vSeat] : undefined;
  const justified = !!read && readJustifiesExploit(read);
  const exploitArch = (seat: number) => (reads[seat] && readJustifiesExploit(reads[seat]) ? reads[seat].model : ARCHETYPES.reg);

  // villain range models (baseline = solid reg assumptions, exploit = HUD read)
  const dead = me.hole;
  const baseModels = opps.map((o) => ({ model: modelVillainRange(s, o.seat, ARCHETYPES.reg, input.actionIndex, dead), arch: ARCHETYPES.reg }));
  const anyExploit = opps.some((o) => reads[o.seat] && readJustifiesExploit(reads[o.seat]));
  const expModels = anyExploit ? opps.map((o) => ({ model: modelVillainRange(s, o.seat, exploitArch(o.seat), input.actionIndex, dead), arch: exploitArch(o.seat) })) : null;
  const mainBase = baseModels.find((m) => m.model.seat === vSeat)?.model ?? null;

  const toCall = la.toCall;
  const reqEq = toCall > 0 ? requiredEquity(pot, la.callAmount) : null;
  const quick: string[] = [];
  const alphaLines: string[] = [];
  const explanation: string[] = [];
  const streetName = s.street[0].toUpperCase() + s.street.slice(1);
  const preSit = s.street === 'preflop' ? preflopSituation(s, hero) : null;
  const facing = preSit
    ? preSit.type === 'unopened' ? (me.position === 'UTG' || me.position === 'BB' ? 'unopened pot (first in)' : 'folded to you (first in)') : preSit.type === 'limped' ? `${preSit.limpers.length} limper${preSit.limpers.length > 1 ? 's' : ''} in front` : `vs ${vName}'s ${preSit.type === 'vs-open' ? 'open' : preSit.type === 'vs-3bet' ? '3-bet' : '4-bet+'} from ${vPos}${preSit.callersAfterLastRaise.length ? ` + ${preSit.callersAfterLastRaise.length} caller${preSit.callersAfterLastRaise.length > 1 ? 's' : ''}` : ''}`
    : `${vPos ? `vs ${vName} (${vPos})` : ''}${opps.length > 1 ? `, ${opps.length + 1}-way` : ''}`;
  const situation = `${streetName}, ${me.position} ${facing} — pot ${fmt(pot)}${toCall > 0 ? `, ${fmt(la.callAmount)} to call` : ''}, ${effBB.toFixed(0)}bb effective`;

  let options: OptionEV[] = [];
  let baselineLoss = 0;
  let exploitLoss: number | null = null;
  let baselineRec = '';
  let exploitRec: string | null = null;
  let heroEq: number | null = null;
  let heroEqExp: number | null = null;
  let equityMethod = '';
  let implied: ImpliedOddsInfo | null = null;
  let setMining: MathBlock['setMining'] = null;
  let chartText: string | null = null;
  const exploitEvidence: string[] = read ? [...read.evidence] : [];
  let close = false;

  if (s.street === 'preflop') {
    const sit = preflopSituation(s, hero);
    const cls = classOfCards(me.hole[0], me.hole[1]);
    const chart = preflopChartFor(s, hero, sit, effBB, la.callAmount / bb);
    const cat = catOf(action);
    const isBB = me.position === 'BB';
    // equity vs the relevant raiser's range for the math display
    if (mainBase && (sit.type === 'vs-open' || sit.type === 'vs-3bet' || sit.type === 'vs-4bet')) {
      const involved = baseModels.filter((m) => m.model.seat === vSeat || sit.callersAfterLastRaise.includes(m.model.seat));
      if (involved.length > 1) {
        heroEq = equityMultiway(me.hole, [], involved.map((m) => m.model.combos), rng, 2500).equity;
        equityMethod = `Monte Carlo, 2,500 multiway samples vs the raiser and ${involved.length - 1} caller${involved.length > 2 ? 's' : ''}`;
      } else {
        const pc = equityPerCombo(me.hole, [], mainBase.combos, rng, 0, 60);
        heroEq = pc.total;
        equityMethod = `Monte Carlo: 60 random boards per combo vs ${mainBase.combos.length} modelled combos (${mainBase.preflopLabel})`;
      }
      if (expModels) {
        const em = expModels.find((m) => m.model.seat === vSeat);
        if (em) heroEqExp = equityPerCombo(me.hole, [], em.model.combos, rng, 0, 40).total;
      }
    }
    if (cls.pair && cls.hi <= 7 && toCall > 0 && sit.type !== 'unopened') {
      const ratio = setMiningRatio(effStack - la.callAmount, la.callAmount);
      const req = setMiningRequirement(heroInPos, justified ? read!.model.payoff : 0.4);
      setMining = {
        ratio,
        requirement: req,
        verdict: ratio >= req
          ? `${ratio.toFixed(1)}x behind ≥ ${req}x: set-mining is justified on stack depth (you flop a set ~${pct(SET_ON_FLOP, 1)} of the time, about 1 in 8.5).`
          : `${ratio.toFixed(1)}x behind < ${req}x: not deep enough to set-mine — you can't win enough the ~${pct(SET_ON_FLOP, 1)} of the time you flop a set.`,
      };
    }
    if (!chart) {
      // BB with an unopened pot (walk / limped to BB) — checking is free
      const good = action.type === 'check' || (action.type === 'raise' && CLASS_PERCENTILE[cls.id] < 10);
      baselineLoss = good ? 0 : action.type === 'fold' ? 0.5 : 0.3;
      baselineRec = 'Check your option (free), or raise strong hands.';
      chartText = 'BB option: free check';
    } else {
      const base = preflopLoss(chart, cls.id, cat, sit.type, la.callAmount / bb);
      baselineLoss = base.loss;
      const f = base.f;
      chartText = `${chart.source}: ${cls.label} → raise ${pct(f.raise)} / ${sit.type === 'unopened' ? 'limp' : 'call'} ${pct(f.call)} / fold ${pct(f.fold)}`;
      baselineRec = `${catWord(base.best, sit, isBB)[0].toUpperCase() + catWord(base.best, sit, isBB).slice(1)} ${cls.label} (${chart.source}).`;
      close = base.f[base.best] < 0.7;
      options = (['raise', 'call', 'fold'] as PreCat[])
        .filter((c) => (c === 'fold' ? la.canFold || sit.type === 'unopened' : c === 'raise' ? la.canRaise : true))
        .map((c) => ({ key: c, label: catWord(c, sit, isBB), baseline: -preflopLoss(chart, cls.id, c, sit.type, la.callAmount / bb).loss, exploit: null, isHero: c === cat }));
      const ex = exploitPreflopChart(s, hero, sit, chart, reads);
      if (ex) {
        const e = preflopLoss(ex.chart, cls.id, cat, sit.type, la.callAmount / bb);
        exploitLoss = e.loss;
        exploitRec = `${catWord(e.best, sit, isBB)[0].toUpperCase() + catWord(e.best, sit, isBB).slice(1)} ${cls.label} — ${ex.notes.join(' ')}`;
        options = options.map((o) => ({ ...o, exploit: -preflopLoss(ex.chart, cls.id, o.key as PreCat, sit.type, la.callAmount / bb).loss }));
        const exSeat = ex.seat;
        if (exSeat !== null && exSeat !== vSeat && reads[exSeat]) exploitEvidence.splice(0, exploitEvidence.length, `${input.names[exSeat]}: ${reads[exSeat].evidence.join('; ')}`);
      }
      // equity math explanation for calls
      if (toCall > 0 && heroEq !== null && reqEq !== null) {
        const eqLine = `You need ${pct(reqEq, 1)} equity to call ${fmt(la.callAmount)} into ${fmt(pot)} (pot odds ${potOddsRatio(pot, la.callAmount).toFixed(1)}:1). Your raw equity vs the modelled range is ${pct(heroEq, 1)}${heroInPos ? '' : ', and out of position you realise less of it'}.`;
        explanation.push(eqLine);
      }
      explanation.push(`Chart: ${chartText}.`);
      if (sit.type === 'unopened' && me.position !== 'BB') {
        const open = 2.5 * bb;
        const blinds = pot;
        explanation.push(`Open-raising to ${fmt(open)} risks ${fmt(open)} to win the ${fmt(blinds)} in blinds: it profits immediately if everyone folds ${pct(open / (open + blinds))} of the time, and keeps the initiative when called. Limping gives up that fold equity and invites a raise.`);
      } else if (sit.type === 'limped') {
        explanation.push(`With ${sit.limpers.length} limper${sit.limpers.length > 1 ? 's' : ''}, raising to ~${4 + sit.limpers.length}bb isolates a weak, capped range (limpers rarely hold premiums) and builds a pot in position with your strong hands.`);
      }
      if (toCall > 0 && heroEq === null && reqEq !== null) explanation.push(`Calling ${fmt(la.callAmount)} into ${fmt(pot)} needs ${pct(reqEq, 1)} equity on pot odds alone, before position, fold equity and implied odds.`);
      if (sit.type === 'unopened' && me.position !== 'BB') quick.push(`${me.position} opens about ${Math.round(rangePercent(chart.raise))}% of hands; ${cls.label} ranks in the top ${Math.max(1, Math.round(CLASS_PERCENTILE[cls.id]))}% of starting hands.`);
    }
    if (effBB < 40) explanation.push(`Short-stacked (${effBB.toFixed(0)}bb effective): speculative hands (small pairs, suited connectors) lose their implied odds, so the chart drops them.`);
    else if (effBB > 150) explanation.push(`Deep-stacked (${effBB.toFixed(0)}bb effective): implied odds improve for small pairs and suited connectors.`);
  } else {
    const ctx: EvContext = { s, hero, la, pot, bb, heroInPos, effBehind: effStack, outs: outs && s.street !== 'river' ? outs : null };
    const cands = buildCandidates(s, la, action, fmt);
    const baseEval = evalModel(ctx, baseModels, 'baseline', rng);
    const expEval = expModels ? evalModel(ctx, expModels, 'exploit', rng) : null;
    heroEq = baseEval.eq;
    heroEqExp = expEval ? expEval.eq : null;
    const pc0 = baseEval.pcs[0]?.pc;
    equityMethod = baseEval.pcs.length > 1
      ? `Monte Carlo, 1,500 multiway samples vs ${baseEval.pcs.length} modelled ranges`
      : pc0?.exact
        ? `exact enumeration over ${s.board.length === 4 ? 'all 44 river cards × ' : ''}${baseEval.pcs[0].model.combos.length} villain combos`
        : `Monte Carlo, 70 runouts per combo × ${baseEval.pcs[0]?.model.combos.length ?? 0} villain combos`;
    const evB = cands.map((c) => baseEval.evOf(c) / bb);
    const evE = expEval ? cands.map((c) => expEval.evOf(c) / bb) : null;
    const hk = heroCandKey(cands, action);
    const hi = cands.findIndex((c) => c.key === hk);
    const bestB = Math.max(...evB);
    baselineLoss = Math.max(0, bestB - evB[hi]);
    const bi = evB.indexOf(bestB);
    baselineRec = `${cands[bi].label} (est. ${bestB >= 0 ? '+' : ''}${bestB.toFixed(2)}bb).`;
    const sortedB = [...evB].sort((a, b) => b - a);
    close = sortedB.length > 1 && sortedB[0] - sortedB[1] < Math.max(0.3, 0.04 * potBB);
    if (evE) {
      const bestE = Math.max(...evE);
      exploitLoss = Math.max(0, bestE - evE[hi]);
      const ei = evE.indexOf(bestE);
      exploitRec = `${cands[ei].label} (est. ${bestE >= 0 ? '+' : ''}${bestE.toFixed(2)}bb vs the read).`;
    }
    options = cands.map((c, i) => ({ key: c.key, label: c.label, baseline: evB[i], exploit: evE ? evE[i] : null, isHero: i === hi }));
    // implied odds details when calling or deciding with a draw
    if (la.canCall && ctx.outs && ctx.outs.outs.length) {
      implied = (justified && expEval ? expEval : baseEval).implied(la.callAmount).info;
    }
    // MDF / alpha context
    if (toCall > 0) {
      const lastBet = [...s.actions].reverse().find((x) => x.street === s.street && (x.type === 'bet' || x.type === 'raise'));
      if (lastBet) {
        const betSize = lastBet.added;
        const potBeforeBet = lastBet.potBefore;
        alphaLines.push(`Villain bet ${fmt(betSize)} into ${fmt(potBeforeBet)} (${Math.round((betSize / Math.max(1, potBeforeBet)) * 100)}% pot): MDF = ${fmt(potBeforeBet)} / (${fmt(potBeforeBet)} + ${fmt(betSize)}) = ${pct(mdf(potBeforeBet, betSize))}. Your whole range should continue about that often; this hand is ${heroEq >= (reqEq ?? 0) ? 'inside' : 'outside'} the part that can call profitably.`);
      }
    } else if (la.canRaise) {
      const half = Math.round(pot * 0.66);
      alphaLines.push(`A ⅔-pot bet (${fmt(half)}) needs villain to fold ${pct(alpha(pot, half))} to profit as a pure bluff (alpha = bet / (pot + bet)).`);
    }
  }

  // ----- layer & grade logic -----
  const gB = gradeFromLoss(baselineLoss, potBB);
  let layer: Layer = 'baseline';
  let evLoss = baselineLoss;
  let leakType: DecisionReview['leakType'] = null;
  const goodB = gradeIdx(gB) <= 1;
  if (exploitLoss !== null && justified) {
    const gE = gradeFromLoss(exploitLoss, potBB);
    const goodE = gradeIdx(gE) <= 1;
    if (!goodB && goodE) {
      layer = 'exploit';
      evLoss = exploitLoss;
    } else if (goodB && !goodE) {
      layer = 'missed-exploit';
      evLoss = exploitLoss;
      leakType = 'adaptation';
      if (read!.confidence !== 'high') evLoss = Math.min(evLoss, Math.max(1.5, 0.11 * potBB));
    } else {
      evLoss = Math.min(exploitLoss, baselineLoss);
      if (!goodB) leakType = exploitLoss <= baselineLoss ? 'baseline' : 'baseline';
    }
  } else if (exploitLoss !== null && !justified) {
    // exploit layer computed for another player in the pot; fall back to baseline but keep info
    evLoss = baselineLoss;
    if (!goodB) leakType = 'baseline';
  } else if (!goodB) {
    leakType = 'baseline';
    // "Guessing" = a looser / more aggressive deviation that only a read could justify. Passive errors are plain baseline leaks.
    const aggressive = action.type === 'bet' || action.type === 'raise' || action.type === 'call';
    layer = aggressive ? 'guess' : 'baseline';
  }
  if (layer === 'baseline' && !goodB) leakType = 'baseline';
  if (layer === 'guess' && goodB) layer = 'baseline';
  evLoss = Math.max(0, evLoss);
  const grade = gradeFromLoss(evLoss, potBB);
  if (layer === 'guess' && gradeIdx(grade) <= 1) layer = 'baseline';

  // ----- explanation -----
  const head: string[] = [];
  head.push(`${situation}. You chose: ${heroLabel}.`);
  if (s.street !== 'preflop' && heroEq !== null) {
    head.push(`Your equity vs ${vName}'s modelled range: ${pct(heroEq, 1)} (${equityMethod}).`);
    if (reqEq !== null) {
      const ok = heroEq >= reqEq;
      head.push(`Pot odds: call ${fmt(la.callAmount)} to win ${fmt(pot + la.callAmount)} → you need ${pct(reqEq, 1)} equity. You have ${pct(heroEq, 1)}, ${ok ? 'so direct odds alone support continuing' : `so you are ${pct(reqEq - heroEq, 1)} short on direct odds${implied ? ' — implied odds have to make up the rest' : ''}`}.`);
    }
  }
  explanation.unshift(...head);
  if (implied) {
    explanation.push(
      `Implied odds: you hit on the next card ${pct(implied.hitNext, 1)} of the time. To break even you need to win about ${fmt(implied.neededPayoff)} more on later streets; effective stack behind after calling is ${fmt(implied.effBehind)} (${implied.coverRatio === Infinity ? '∞' : implied.coverRatio.toFixed(1)}x what you need). ${implied.verdict} (${implied.payoffSource}.)`,
    );
    explanation.push(...implied.reverse);
  }
  if (setMining) explanation.push(`Set-mining check: effective stack behind ÷ call = ${setMining.verdict}`);
  explanation.push(`Baseline (GTO-inspired): ${baselineRec}`);
  if (exploitRec && justified) {
    explanation.push(`Exploit layer vs ${vName} (HUD read: ${read!.guess ? ARCHETYPES[read!.guess].name : 'unknown'}, ${read!.confidence} confidence): ${exploitRec}`);
  } else if (read && !justified) {
    explanation.push(`Exploit layer: no reliable read on ${vName} yet (${read.hands} hands, ${read.confidence === 'none' ? 'sample too small' : `${read.confidence} confidence`}). Stick to the baseline until the HUD shows clear evidence.`);
  }
  if (layer === 'exploit') explanation.push(`Exploit adjustment: you deviated from the baseline, and the HUD evidence supports it (${read!.evidence.join('; ')}). This is the right kind of adaptation.`);
  if (layer === 'missed-exploit') explanation.push(`Missed exploit: your play matches the baseline, but against this opponent's tendencies (${read!.evidence.join('; ')}) the adjusted line earns more. This counts as an adaptation leak, not a baseline leak.`);
  if (layer === 'guess') explanation.push(`Deviation without evidence: this differs from the baseline and no read justifies it — treat it as guessing.`);

  const confidenceNote = close
    ? 'Close spot: the top options are within the model\'s margin of error — either is acceptable. EV figures are estimates from a solver-inspired heuristic, not a solver.'
    : opps.length > 1
      ? 'Multiway pot: range and equity estimates are rougher than heads-up. EV figures are estimates.'
      : 'EV figures are estimates from a solver-inspired heuristic model (range model + equity + fold-equity), not a true solver.';

  // ----- quick at-the-table math -----
  if (reqEq !== null) {
    const lastBet = [...s.actions].reverse().find((x) => x.street === s.street && (x.type === 'bet' || x.type === 'raise' || x.type === 'post-bb'));
    if (lastBet && s.street !== 'preflop') {
      const bm = nearestBenchmark(lastBet.potBefore, lastBet.added);
      quick.push(`Benchmark: a ${bm.size} bet needs ${pct(bm.eq)} equity to call (this bet ≈ ${Math.round(bm.actualFrac * 100)}% pot → ${pct(reqEq)}).`);
    } else quick.push(`Pot odds: ${potOddsRatio(pot, la.callAmount).toFixed(1)}:1 → need ${pct(reqEq)} equity.`);
  }
  if (outs && outs.outs.length && s.board.length < 5) {
    const n = outs.clean + Math.round(outs.tainted / 2);
    quick.push(`Rule of 2 and 4: ~${n} good outs (clean + half the tainted) × 2 ≈ ${pct(ruleOf2and4(n, 1))} to hit next card${s.board.length === 3 ? `; × 4 ≈ ${pct(ruleOf2and4(n, 2))} by the river (only if you see both cards — e.g. all-in)` : ''}.`);
  }
  if (toCall > 0 && s.board.length < 5) {
    const ratio = (effStack - la.callAmount) / Math.max(1, la.callAmount);
    if (!(preSit && (preSit.type === 'unopened' || preSit.type === 'limped'))) quick.push(`Implied-odds shortcut: effective stack ÷ call = ${ratio.toFixed(1)}x${s.street === 'preflop' ? ' (set-mine at ~15–20x+)' : ''}.`);
  }
  if (s.street !== 'preflop') quick.push(`SPR ${sprOf(effStack, pot).toFixed(1)}: ${sprOf(effStack, pot) < 3 ? 'low — top pair+ is usually good enough to get it in' : sprOf(effStack, pot) < 8 ? 'medium — two pair+ wants to build the pot; one pair plays carefully' : 'high — one pair is rarely worth stacking off; nutted hands and strong draws gain value'}.`);
  void POT_ODDS_BENCHMARKS;

  const math: MathBlock = {
    pot,
    toCall: la.callAmount,
    potOdds: toCall > 0 ? `${potOddsRatio(pot, la.callAmount).toFixed(2)} : 1` : null,
    requiredEquity: reqEq,
    heroEquity: heroEq,
    heroEquityExploit: heroEqExp,
    equityMethod,
    effStack,
    spr: s.street !== 'preflop' ? sprOf(effStack, pot) : null,
    mdf: toCall > 0 && s.street !== 'preflop' ? (() => {
      const lb = [...s.actions].reverse().find((x) => x.street === s.street && (x.type === 'bet' || x.type === 'raise'));
      return lb ? mdf(lb.potBefore, lb.added) : null;
    })() : null,
    alphaLines,
    texture: texture ? [`Texture: ${texture.label}.`, ...texture.lines] : [],
    outs: outs ? outs.lines : [],
    outsReport: outs,
    implied,
    setMining,
    blockers: blockerLines(me.hole, s.board, mainBase),
    quick,
    chart: chartText,
  };
  void CATEGORY_NAMES;
  void WeightedComboGuard;

  return {
    actionIndex: input.actionIndex,
    street: s.street,
    heroAction: heroLabel,
    situation,
    grade,
    evLossBB: +evLoss.toFixed(2),
    baselineLossBB: +baselineLoss.toFixed(2),
    exploitLossBB: exploitLoss !== null ? +exploitLoss.toFixed(2) : null,
    layer,
    leakType: gradeIdx(grade) >= 2 ? leakType ?? 'baseline' : layer === 'missed-exploit' ? 'adaptation' : null,
    close,
    confidenceNote,
    baselineRec,
    exploitRec: justified ? exploitRec : null,
    exploitEvidence: justified ? exploitEvidence : [],
    options,
    math,
    explanation,
    spotType: spotTypeFor(s, hero, action, outs && s.board.length < 5 ? outs : null),
    position: me.position,
    stackDepthBB: Math.round(effBB),
    villainSeat: vSeat,
  };
}

const WeightedComboGuard: WeightedCombo[] = [];
