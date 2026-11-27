export type ArchetypeId = 'nit' | 'tight-passive' | 'station' | 'tag' | 'lag' | 'maniac' | 'reg';

/**
 * An archetype is a parameter set that drives bot decisions. Percentages are 0..100,
 * frequencies 0..1. Values reflect typical low-stakes tendencies.
 */
export interface Archetype {
  id: ArchetypeId;
  name: string;
  short: string;
  vpip: number;
  pfr: number;
  threeBet: number;
  /** share of non-raising VPIP hands entered by limping when first in */
  limpFreq: number;
  foldTo3bet: number;
  foldToCbet: number;
  cbetFreq: number;
  turnBarrel: number;
  riverBet: number;
  /** pure-bluff frequency when checked to with air */
  bluffFreq: number;
  /** how often draws are played aggressively */
  semiBluff: number;
  /** 0..1 tendency to call down with marginal hands (1 = never folds) */
  callDown: number;
  /** postflop raise aggression 0..1 */
  aggression: number;
  /** slowplay strong hands (check/call instead of bet) */
  slowplay: number;
  /** pot-fraction sizes used postflop */
  sizing: { value: number; bluff: number; small: number };
  /** preflop open size in bb (before limper adjustments) */
  openSize: number;
  /** human-readable sizing tell */
  tell: string;
  /** how much of a later-street value bet this player pays off (implied odds modelling) */
  payoff: number;
  /** multiplier on GTO fold frequency when facing a bet (exploit modelling) */
  foldMult: number;
  description: string;
  exploit: string;
}

export const ARCHETYPES: Record<ArchetypeId, Archetype> = {
  nit: {
    id: 'nit', name: 'Nit', short: 'Nit',
    vpip: 12, pfr: 10, threeBet: 3, limpFreq: 0.1, foldTo3bet: 0.6, foldToCbet: 0.58, cbetFreq: 0.5, turnBarrel: 0.35, riverBet: 0.3,
    bluffFreq: 0.04, semiBluff: 0.2, callDown: 0.2, aggression: 0.25, slowplay: 0.1,
    sizing: { value: 0.8, bluff: 0.5, small: 0.5 }, openSize: 3,
    tell: 'Big bets and raises are almost always the nuts; small bets are often weak made hands.',
    payoff: 0.25, foldMult: 1.45,
    description: 'Plays very few hands, rarely bluffs, folds too often to aggression.',
    exploit: 'Steal and c-bet more, bluff more often, value bet thinner only rarely, and fold to their big bets and raises.',
  },
  'tight-passive': {
    id: 'tight-passive', name: 'Tight-Passive', short: 'TP',
    vpip: 17, pfr: 6, threeBet: 2, limpFreq: 0.6, foldTo3bet: 0.55, foldToCbet: 0.5, cbetFreq: 0.35, turnBarrel: 0.25, riverBet: 0.25,
    bluffFreq: 0.03, semiBluff: 0.1, callDown: 0.4, aggression: 0.15, slowplay: 0.3,
    sizing: { value: 0.6, bluff: 0.4, small: 0.4 }, openSize: 3,
    tell: 'Limps and calls a lot; any raise from this player represents a strong hand.',
    payoff: 0.35, foldMult: 1.25,
    description: 'Selective but passive: limps, calls, and only raises with strong hands.',
    exploit: 'Isolate their limps, c-bet often, and respect their raises — they rarely raise as a bluff.',
  },
  station: {
    id: 'station', name: 'Loose-Passive Calling Station', short: 'Station',
    vpip: 45, pfr: 7, threeBet: 2, limpFreq: 0.75, foldTo3bet: 0.35, foldToCbet: 0.22, cbetFreq: 0.3, turnBarrel: 0.25, riverBet: 0.25,
    bluffFreq: 0.05, semiBluff: 0.15, callDown: 0.9, aggression: 0.12, slowplay: 0.4,
    sizing: { value: 0.33, bluff: 0.33, small: 0.33 }, openSize: 3,
    tell: 'Bets small when they finally have something; rarely bluffs.',
    payoff: 0.8, foldMult: 0.35,
    description: 'Plays lots of hands and calls down with weak pairs and draws.',
    exploit: 'Value bet thinner and bigger, bluff much less, and do not try to push them off hands.',
  },
  tag: {
    id: 'tag', name: 'TAG', short: 'TAG',
    vpip: 22, pfr: 18, threeBet: 7, limpFreq: 0.03, foldTo3bet: 0.5, foldToCbet: 0.45, cbetFreq: 0.65, turnBarrel: 0.5, riverBet: 0.45,
    bluffFreq: 0.22, semiBluff: 0.55, callDown: 0.45, aggression: 0.5, slowplay: 0.15,
    sizing: { value: 0.7, bluff: 0.6, small: 0.33 }, openSize: 2.5,
    tell: 'Fairly honest sizing: larger turn and river bets lean towards value.',
    payoff: 0.4, foldMult: 1.05,
    description: 'Solid, straightforward aggressive regular; slightly under-bluffs rivers.',
    exploit: 'Play close to baseline; fold slightly more to river raises and attack their limited bluffs on later streets.',
  },
  lag: {
    id: 'lag', name: 'LAG', short: 'LAG',
    vpip: 31, pfr: 25, threeBet: 11, limpFreq: 0.03, foldTo3bet: 0.4, foldToCbet: 0.35, cbetFreq: 0.75, turnBarrel: 0.6, riverBet: 0.5,
    bluffFreq: 0.38, semiBluff: 0.7, callDown: 0.55, aggression: 0.65, slowplay: 0.1,
    sizing: { value: 0.75, bluff: 0.75, small: 0.5 }, openSize: 2.5,
    tell: 'Uses the same sizes for value and bluffs; aggression alone does not mean strength.',
    payoff: 0.5, foldMult: 0.85,
    description: 'Plays many hands aggressively with frequent 3-bets and barrels.',
    exploit: 'Call down a bit wider with bluff-catchers, 3-bet them lighter for value, and bluff them less often.',
  },
  maniac: {
    id: 'maniac', name: 'Maniac', short: 'Maniac',
    vpip: 55, pfr: 40, threeBet: 20, limpFreq: 0.05, foldTo3bet: 0.2, foldToCbet: 0.2, cbetFreq: 0.9, turnBarrel: 0.8, riverBet: 0.65,
    bluffFreq: 0.6, semiBluff: 0.85, callDown: 0.7, aggression: 0.9, slowplay: 0.05,
    sizing: { value: 1.0, bluff: 1.1, small: 0.75 }, openSize: 4,
    tell: 'Overbets and raises constantly with any two cards; sizing carries little information.',
    payoff: 0.6, foldMult: 0.55,
    description: 'Hyper-aggressive: raises, re-raises, and overbets with a very wide range.',
    exploit: 'Tighten up preflop, call down much wider with medium-strength hands, let them bluff, and rarely bluff them.',
  },
  reg: {
    id: 'reg', name: 'Reg / GTO-ish', short: 'Reg',
    vpip: 24, pfr: 20, threeBet: 8, limpFreq: 0.0, foldTo3bet: 0.45, foldToCbet: 0.42, cbetFreq: 0.6, turnBarrel: 0.5, riverBet: 0.45,
    bluffFreq: 0.33, semiBluff: 0.6, callDown: 0.5, aggression: 0.55, slowplay: 0.15,
    sizing: { value: 0.66, bluff: 0.66, small: 0.33 }, openSize: 2.5,
    tell: 'Balanced: sizes are not a reliable tell.',
    payoff: 0.4, foldMult: 1.0,
    description: 'Balanced, solver-like baseline player.',
    exploit: 'No big exploits — stick to the baseline and avoid spew.',
  },
};

export const ARCHETYPE_IDS = Object.keys(ARCHETYPES) as ArchetypeId[];

/** Archetypes that are "neighbours" for read scoring (half credit). */
export const NEIGHBOURS: Record<ArchetypeId, ArchetypeId[]> = {
  nit: ['tight-passive', 'tag'],
  'tight-passive': ['nit', 'station'],
  station: ['tight-passive'],
  tag: ['reg', 'nit'],
  lag: ['maniac', 'reg'],
  maniac: ['lag'],
  reg: ['tag', 'lag'],
};
