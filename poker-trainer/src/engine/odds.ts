/** Pure odds math used by the coach, micro-checks and tests. All amounts in the same unit. */

/** Equity needed to break even on a call: call / (pot after calling). `pot` includes the bet faced. */
export function requiredEquity(pot: number, toCall: number): number {
  if (toCall <= 0) return 0;
  return toCall / (pot + toCall);
}

/** Pot odds as "X : 1" (reward : risk). */
export function potOddsRatio(pot: number, toCall: number): number {
  return toCall > 0 ? pot / toCall : Infinity;
}

/** Minimum defence frequency against a bet of `bet` into `potBefore` (pot before the bet). */
export function mdf(potBefore: number, bet: number): number {
  return potBefore / (potBefore + bet);
}

/** Bluff break-even fold frequency (alpha) for a bet of `bet` into `potBefore`. */
export function alpha(potBefore: number, bet: number): number {
  return bet / (potBefore + bet);
}

/**
 * Implied odds: extra amount you must win on later streets, when you hit, for a call to break even.
 * EV = h·(pot + W) − (1 − h)·call = 0  →  W = (1 − h)·call / h − pot.
 * `pot` includes the bet you face (not your call).
 */
export function impliedOddsNeeded(pot: number, toCall: number, hitProb: number): number {
  if (hitProb <= 0) return Infinity;
  return Math.max(0, ((1 - hitProb) * toCall) / hitProb - pot);
}

/** Rule of 2 and 4 approximation of hit probability from a number of outs. */
export function ruleOf2and4(outs: number, cardsToCome: 1 | 2): number {
  return Math.min(1, (outs * (cardsToCome === 2 ? 4 : 2)) / 100);
}

/** Exact probability of hitting at least one of `outs` in `cardsToCome` cards from `unseen`. */
export function hitProbability(outs: number, unseen: number, cardsToCome: 1 | 2): number {
  if (outs <= 0) return 0;
  if (cardsToCome === 1) return outs / unseen;
  return 1 - ((unseen - outs) / unseen) * ((unseen - 1 - outs) / (unseen - 1));
}

/** Set-mining: probability of flopping a set or better with a pocket pair. */
export const SET_ON_FLOP = 1 - (48 / 50) * (47 / 49) * (46 / 48); // ≈ 11.8%

/** Set-mining benchmark: effective stack behind ÷ call (rule of thumb wants ≥ 15–20). */
export function setMiningRatio(effectiveStack: number, toCall: number): number {
  return toCall > 0 ? effectiveStack / toCall : Infinity;
}

/**
 * Required set-mining ratio, adjusted: 15x in position vs a payer-offer, up to ~22x out of position
 * or against tight/folding opponents.
 */
export function setMiningRequirement(inPosition: boolean, payoff: number): number {
  let req = inPosition ? 15 : 18;
  if (payoff < 0.35) req += 4;
  else if (payoff > 0.6) req -= 2;
  return req;
}

/** Stack-to-pot ratio. */
export function spr(effectiveStack: number, pot: number): number {
  return pot > 0 ? effectiveStack / pot : Infinity;
}

/** Memorised pot-odds benchmarks for common bet sizes (pot fraction → required equity). */
export const POT_ODDS_BENCHMARKS: { size: string; frac: number; eq: number }[] = [
  { size: '1/4 pot', frac: 0.25, eq: 0.25 / 1.5 },
  { size: '1/3 pot', frac: 1 / 3, eq: (1 / 3) / (5 / 3) },
  { size: '1/2 pot', frac: 0.5, eq: 0.25 },
  { size: '2/3 pot', frac: 2 / 3, eq: (2 / 3) / (7 / 3) },
  { size: '3/4 pot', frac: 0.75, eq: 0.75 / 2.5 },
  { size: 'pot', frac: 1, eq: 1 / 3 },
  { size: '1.5x pot', frac: 1.5, eq: 1.5 / 4 },
  { size: '2x pot', frac: 2, eq: 0.4 },
];

export function nearestBenchmark(potBefore: number, bet: number) {
  const frac = potBefore > 0 ? bet / potBefore : 1;
  let best = POT_ODDS_BENCHMARKS[0];
  for (const b of POT_ODDS_BENCHMARKS) if (Math.abs(b.frac - frac) < Math.abs(best.frac - frac)) best = b;
  return { ...best, actualFrac: frac };
}

export const pct = (x: number, digits = 0): string => `${(x * 100).toFixed(digits)}%`;
