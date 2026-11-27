import { Archetype } from './archetypes';
import { Card } from './cards';
import { classOfCards } from './ranges';
import { CLASS_PERCENTILE } from './preflop';
import { HandState, LegalActions, PlayerAction, legalActions, playerAt, potTotal } from './game';
import { equityVsRandom } from './equity';
import { computeOuts } from './texture';
import { Rng } from './rng';
import { POS_MULT, preflopSituation } from './situation';
import { Position } from './positions';

/** Fast lookup: preflop percentile for any two cards. */
const PCT_TABLE = (() => {
  const t = new Float64Array(52 * 52);
  for (let a = 0; a < 52; a++) for (let b = 0; b < 52; b++) if (a !== b) t[a * 52 + b] = CLASS_PERCENTILE[classOfCards(a, b).id];
  return t;
})();
export const pctOf = (a: Card, b: Card): number => PCT_TABLE[a * 52 + b];

/** Overall width multiplier: measured VPIP in 6-max lands below the archetype target without it. */
export const WIDTH = 1.25;

/** Preflop range widths (percent of hands) an archetype uses from a position — shared with the range model. */
export function preflopWidths(arch: Archetype, pos: Position) {
  const posMult = POS_MULT[pos];
  const openW = Math.min(85, arch.pfr * WIDTH * posMult * (pos === 'SB' ? 1.15 : 1));
  const vpipW = Math.min(95, arch.vpip * WIDTH * posMult);
  const late = pos === 'BTN' || pos === 'CO';
  const threeW = arch.threeBet * (late ? 1.2 : pos === 'BB' || pos === 'SB' ? 1.0 : 0.85);
  let callW = arch.vpip * WIDTH * posMult * 0.72;
  if (pos === 'BB') callW *= 1.55;
  if (pos === 'SB') callW *= 0.7;
  const contW = Math.max(2.5, openW * (1 - arch.foldTo3bet));
  const fourW = Math.min(contW * 0.35, 2.2 + arch.threeBet * 0.18);
  const jamW = arch.id === 'maniac' ? 7 : arch.id === 'lag' ? 4 : arch.id === 'nit' ? 1.5 : 2.6;
  return { openW, vpipW, threeW, callW: Math.max(threeW, callW), contW, fourW, jamW };
}

function clampRaise(la: LegalActions, to: number, stackBehindTotal: number): PlayerAction {
  let amt = Math.round(to);
  if (amt < la.minRaiseTo) amt = la.minRaiseTo;
  if (amt > la.maxRaiseTo) amt = la.maxRaiseTo;
  // if raising most of the stack, just go all-in
  if (amt >= 0.7 * stackBehindTotal) amt = la.maxRaiseTo;
  return { type: la.isBet ? 'bet' : 'raise', amount: amt };
}

function passive(la: LegalActions): PlayerAction {
  return la.canCheck ? { type: 'check' } : { type: 'fold' };
}

/** Decide a bot action. Always returns a legal action. */
export function decideBot(s: HandState, arch: Archetype, rng: Rng): PlayerAction {
  const la = legalActions(s);
  if (!la) throw new Error('Bot asked to act with no legal actions');
  const action = s.street === 'preflop' ? preflopDecision(s, arch, rng, la) : postflopDecision(s, arch, rng, la);
  return sanitize(action, la);
}

function sanitize(a: PlayerAction, la: LegalActions): PlayerAction {
  if ((a.type === 'bet' || a.type === 'raise') && !la.canRaise) return la.canCall ? { type: 'call' } : { type: 'check' };
  if (a.type === 'call' && !la.canCall) return { type: 'check' };
  if (a.type === 'check' && !la.canCheck) return { type: 'fold' };
  if (a.type === 'fold' && !la.canFold) return { type: 'check' };
  if (a.type === 'bet' || a.type === 'raise') {
    const amt = Math.min(la.maxRaiseTo, Math.max(la.minRaiseTo, Math.round(a.amount ?? la.minRaiseTo)));
    return { type: la.isBet ? 'bet' : 'raise', amount: amt };
  }
  return a;
}

function preflopDecision(s: HandState, arch: Archetype, rng: Rng, la: LegalActions): PlayerAction {
  const me = playerAt(s, la.seat);
  const bb = s.config.bb;
  const cls = classOfCards(me.hole[0], me.hole[1]);
  const pct = Math.max(0, CLASS_PERCENTILE[cls.id] + rng.range(-2.5, 2.5));
  const sit = preflopSituation(s, la.seat);
  const posMult = POS_MULT[me.position];
  const openW = Math.min(85, arch.pfr * WIDTH * posMult * (me.position === 'SB' ? 1.15 : 1));
  const vpipW = Math.min(95, arch.vpip * WIDTH * posMult);
  const total = me.stack + me.streetCommitted;
  const raise = (toBB: number) => clampRaise(la, toBB * bb, total);
  switch (sit.type) {
    case 'unopened': {
      if (me.position === 'BB') return pct < openW * 0.5 ? raise(3) : passive(la);
      if (pct < openW) {
        if (arch.limpFreq > 0.5 && rng.chance(arch.slowplay * 0.4)) return { type: 'call' };
        return raise(arch.openSize + (me.position === 'SB' ? 0.5 : 0));
      }
      if (pct < vpipW && rng.chance(Math.max(arch.limpFreq, me.position === 'SB' ? 0.5 : 0))) return { type: 'call' };
      return passive(la);
    }
    case 'limped': {
      const limpers = sit.limpers.length;
      if (pct < openW * 0.75) return raise(arch.openSize + 1 + limpers);
      if (la.canCheck) return { type: 'check' };
      if (pct < vpipW * 1.1) return { type: 'call' };
      return { type: 'fold' };
    }
    case 'vs-open': {
      const raiseToBB = sit.lastRaiseTo / bb;
      const sizeFactor = Math.min(1.2, Math.max(0.45, 3 / raiseToBB));
      const late = me.position === 'BTN' || me.position === 'CO';
      const threeW = arch.threeBet * (late ? 1.2 : me.position === 'BB' || me.position === 'SB' ? 1.0 : 0.85) * Math.min(1, sizeFactor + 0.2);
      const callers = sit.callersAfterLastRaise.length;
      let callW = arch.vpip * WIDTH * posMult * 0.72 * sizeFactor;
      if (me.position === 'BB') callW *= 1.55;
      if (me.position === 'SB') callW *= 0.7;
      if (callers > 0) callW *= 1.1;
      const inPos = late;
      const raiseTo = sit.lastRaiseTo * (inPos ? 3 : 3.8) + callers * sit.lastRaiseTo;
      if (pct < threeW) return clampRaise(la, raiseTo, total);
      if (pct > 35 && pct < 65 && rng.chance(arch.bluffFreq * 0.12)) return clampRaise(la, raiseTo, total);
      if (pct < Math.max(threeW, callW)) return { type: 'call' };
      return { type: 'fold' };
    }
    case 'vs-3bet': {
      const myOpenW = sit.seatIsOpener ? openW : 6;
      const contW = Math.max(2.5, myOpenW * (1 - arch.foldTo3bet));
      const fourW = Math.min(contW * 0.35, 2.2 + arch.threeBet * 0.18);
      if (pct < fourW) return clampRaise(la, sit.lastRaiseTo * 2.3, total);
      if (pct < contW) return la.canCall ? { type: 'call' } : passive(la);
      return { type: 'fold' };
    }
    case 'vs-4bet':
    default: {
      const jamW = arch.id === 'maniac' ? 7 : arch.id === 'lag' ? 4 : arch.id === 'nit' ? 1.5 : 2.6;
      if (pct < jamW) return la.canRaise ? { type: 'raise', amount: la.maxRaiseTo } : { type: 'call' };
      if (pct < jamW * 1.6 && la.callAmount <= total * 0.35) return { type: 'call' };
      return { type: 'fold' };
    }
  }
}

function postflopDecision(s: HandState, arch: Archetype, rng: Rng, la: LegalActions): PlayerAction {
  const me = playerAt(s, la.seat);
  const opps = s.players.filter((p) => p.seat !== me.seat && !p.folded).length;
  // Opponents' hands are modelled as "hands that continued": top ~45% preflop, ~30% when they bet.
  const facingBet = la.toCall > 0;
  const width = facingBet ? 30 : 45;
  const eq = equityVsRandom(me.hole, s.board, Math.min(opps, 3), rng, 160, (a, b) => pctOf(a, b) < width);
  const outs = s.street !== 'river' ? computeOuts(me.hole, s.board) : null;
  const strongDraw = !!outs && outs.isDraw && outs.outs.length >= 8;
  const pot = potTotal(s);
  const total = me.stack + me.streetCommitted;
  const wasPfa = s.preflopAggressor === me.seat;
  const prevAggr = lastStreetAggressor(s) === me.seat;
  if (la.toCall > 0) {
    const req = la.toCall / (pot + la.toCall);
    const facingPfaCbet = s.street === 'flop' && s.lastAggressor === s.preflopAggressor && s.lastAggressor !== me.seat;
    if (eq > 0.82 && la.canRaise && rng.chance(arch.aggression * (1 - arch.slowplay))) {
      return clampRaise(la, s.currentBet * 2.8 + (pot - s.currentBet) * 0.4, total);
    }
    if (strongDraw && la.canRaise && rng.chance(arch.semiBluff * arch.aggression * 0.35)) {
      return clampRaise(la, s.currentBet * 2.8, total);
    }
    if (eq < 0.45 && la.canRaise && rng.chance(arch.bluffFreq * arch.aggression * 0.12)) {
      return clampRaise(la, s.currentBet * 2.6, total);
    }
    const stick = 0.68 + arch.callDown * 0.75;
    let effEq = eq * stick;
    if (outs && outs.isDraw) effEq += outs.hitNext * arch.payoff * 0.5; // implied odds feeling
    if (facingPfaCbet && eq < 0.66 && rng.chance(arch.foldToCbet)) return { type: 'fold' };
    if (s.street === 'river' && eq < 0.55 && rng.chance((1 - arch.callDown) * 0.6)) return { type: 'fold' };
    // big bets scare tight players
    const betFrac = la.toCall / Math.max(1, pot - la.toCall);
    if (betFrac > 0.9 && arch.callDown < 0.4) effEq *= 0.85;
    if (effEq >= req) return { type: 'call' };
    return { type: 'fold' };
  }
  // checked to us / first to act
  if (!la.canRaise) return { type: 'check' };
  const sizeOf = (frac: number) => clampRaise(la, Math.max(s.config.bb, pot * frac), total);
  const valueT = 0.72 - arch.aggression * 0.15;
  if (eq >= valueT) {
    if (rng.chance(arch.slowplay * (eq > 0.85 ? 1 : 0.5) + (1 - arch.aggression) * 0.35)) return { type: 'check' };
    const frac = eq > 0.8 ? arch.sizing.value : (arch.sizing.value + arch.sizing.small) / 2;
    return sizeOf(frac * rng.range(0.9, 1.1));
  }
  let barrelFreq = 0;
  if (s.street === 'flop' && wasPfa) barrelFreq = arch.cbetFreq;
  else if (s.street === 'turn' && prevAggr) barrelFreq = arch.turnBarrel;
  else if (s.street === 'river' && prevAggr) barrelFreq = arch.riverBet * 0.8;
  if (opps > 1) barrelFreq *= 0.6;
  if (barrelFreq > 0 && rng.chance(barrelFreq)) return sizeOf((eq > 0.5 ? arch.sizing.small : arch.sizing.bluff) * rng.range(0.9, 1.1));
  if (strongDraw && rng.chance(arch.semiBluff * 0.6)) return sizeOf(arch.sizing.bluff);
  if (eq < 0.35 && rng.chance(arch.bluffFreq * (opps > 1 ? 0.3 : 0.6))) return sizeOf(arch.sizing.bluff);
  // stab when everyone checked to us on the turn/river
  const checkedTo = s.actions.filter((a) => a.street === s.street).every((a) => a.type === 'check');
  if (s.street !== 'flop' && checkedTo && s.toAct !== null && isLastToAct(s, me.seat) && rng.chance(arch.bluffFreq * 0.7 + arch.aggression * 0.15)) return sizeOf(arch.sizing.small);
  return { type: 'check' };
}

function isLastToAct(s: HandState, seat: number): boolean {
  const order: Record<string, number> = { SB: 0, BB: 1, UTG: 2, HJ: 3, CO: 4, BTN: 5 };
  const me = order[playerAt(s, seat).position];
  return s.players.filter((p) => !p.folded && !p.allIn && p.seat !== seat).every((p) => order[p.position] < me);
}

function lastStreetAggressor(s: HandState): number | null {
  const order = ['preflop', 'flop', 'turn', 'river'];
  const idx = order.indexOf(s.street);
  if (idx <= 0) return null;
  const prev = order[idx - 1];
  let last: number | null = null;
  for (const a of s.actions) if (a.street === prev && (a.type === 'bet' || a.type === 'raise')) last = a.seat;
  return last;
}
