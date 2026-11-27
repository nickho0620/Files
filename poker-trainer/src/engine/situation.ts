import { HandState, playerAt } from './game';
import { Position } from './positions';

export type PreflopType = 'unopened' | 'limped' | 'vs-open' | 'vs-3bet' | 'vs-4bet';

export interface PreflopSituation {
  type: PreflopType;
  level: number; // number of raises so far
  limpers: number[];
  callersAfterLastRaise: number[];
  openerSeat: number | null;
  openerPos: Position | null;
  lastRaiserSeat: number | null;
  lastRaiserPos: Position | null;
  lastRaiseTo: number;
  seatRaisedBefore: boolean;
  seatCalledBefore: boolean;
  seatIsOpener: boolean;
}

/** Describe the preflop action facing `seat` (based on actions so far this hand). */
export function preflopSituation(s: HandState, seat: number, uptoIndex?: number): PreflopSituation {
  const acts = s.actions.slice(0, uptoIndex ?? s.actions.length).filter((a) => a.street === 'preflop' && a.type !== 'post-sb' && a.type !== 'post-bb' && a.type !== 'return');
  const raises = acts.filter((a) => a.type === 'raise' || a.type === 'bet');
  const firstRaiseIdx = acts.findIndex((a) => a.type === 'raise' || a.type === 'bet');
  const limpers = acts.filter((a, i) => a.type === 'call' && (firstRaiseIdx < 0 || i < firstRaiseIdx)).map((a) => a.seat);
  let lastRaiseIdx = -1;
  acts.forEach((a, i) => {
    if (a.type === 'raise' || a.type === 'bet') lastRaiseIdx = i;
  });
  const callersAfterLastRaise = lastRaiseIdx >= 0 ? acts.slice(lastRaiseIdx + 1).filter((a) => a.type === 'call').map((a) => a.seat) : [];
  const level = raises.length;
  const opener = raises[0]?.seat ?? null;
  const last = raises[raises.length - 1]?.seat ?? null;
  const type: PreflopType = level === 0 ? (limpers.length ? 'limped' : 'unopened') : level === 1 ? 'vs-open' : level === 2 ? 'vs-3bet' : 'vs-4bet';
  return {
    type,
    level,
    limpers,
    callersAfterLastRaise,
    openerSeat: opener,
    openerPos: opener !== null ? playerAt(s, opener).position : null,
    lastRaiserSeat: last,
    lastRaiserPos: last !== null ? playerAt(s, last).position : null,
    lastRaiseTo: raises.length ? raises[raises.length - 1].toTotal : s.config.bb,
    seatRaisedBefore: raises.some((a) => a.seat === seat),
    seatCalledBefore: acts.some((a) => a.seat === seat && a.type === 'call'),
    seatIsOpener: opener === seat,
  };
}

/** Did `seat` act after `other` postflop (i.e. is in position)? */
export function isInPosition(s: HandState, seat: number, other: number): boolean {
  const order: Record<Position, number> = { SB: 0, BB: 1, UTG: 2, HJ: 3, CO: 4, BTN: 5 };
  return order[playerAt(s, seat).position] > order[playerAt(s, other).position];
}

export const POS_MULT: Record<Position, number> = { UTG: 0.62, HJ: 0.8, CO: 1.05, BTN: 1.5, SB: 0.95, BB: 1.0 };
