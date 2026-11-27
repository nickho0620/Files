import { Card } from './cards';
import { shuffledDeck } from './deck';
import { describeScore, evaluate } from './evaluator';
import { Position, positionLabels } from './positions';
import { createRng } from './rng';

export type Street = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';
export type ActionType = 'fold' | 'check' | 'call' | 'bet' | 'raise';

export interface PlayerAction {
  type: ActionType;
  /** For bet/raise: the street total the player raises TO (in chips). */
  amount?: number;
}

export interface SeatInput {
  seat: number;
  id: string;
  name: string;
  isHero: boolean;
  stack: number;
}

export interface SeatPlayer extends SeatInput {
  hole: Card[];
  folded: boolean;
  allIn: boolean;
  streetCommitted: number;
  totalCommitted: number;
  hasActed: boolean;
  actedAtRaise: number;
  position: Position;
  startStack: number;
}

export interface ActionRecord {
  seat: number;
  street: Street;
  type: ActionType | 'post-sb' | 'post-bb' | 'return';
  /** chips put in by this action (negative for an uncalled-bet return) */
  added: number;
  /** player's street commitment after the action */
  toTotal: number;
  /** total pot before the action (all committed chips) */
  potBefore: number;
  /** amount the player faced before acting */
  toCallBefore: number;
  stackAfter: number;
  allIn: boolean;
  fullRaise: boolean;
}

export interface RakeConfig {
  percent: number; // e.g. 5 for 5%
  cap: number; // chips
}

export interface HandConfig {
  handNumber: number;
  seed: number;
  sb: number;
  bb: number;
  buttonSeat: number;
  rake: RakeConfig | null;
}

export interface PotResult {
  amount: number;
  eligible: number[];
  winners: number[];
}

export interface HandResult {
  pots: PotResult[];
  rake: number;
  showdown: boolean;
  /** chips collected per seat */
  collected: Record<number, number>;
  /** hand description for players that reached showdown */
  handNames: Record<number, string>;
  revealed: number[];
}

export interface HandState {
  config: HandConfig;
  players: SeatPlayer[]; // only players dealt in, sorted by seat
  deck: Card[];
  board: Card[];
  street: Street;
  currentBet: number;
  minRaiseInc: number;
  raiseCount: number;
  toAct: number | null;
  actions: ActionRecord[];
  lastAggressor: number | null;
  preflopAggressor: number | null;
  /** board cards dealt automatically because everyone was all-in */
  runout: boolean;
  result: HandResult | null;
}

export interface LegalActions {
  seat: number;
  canFold: boolean;
  canCheck: boolean;
  canCall: boolean;
  callAmount: number;
  canRaise: boolean;
  /** true if no bet yet on this street (a raise is a "bet") */
  isBet: boolean;
  minRaiseTo: number;
  maxRaiseTo: number;
  toCall: number;
}

export class IllegalActionError extends Error {}

const clone = (s: HandState): HandState => ({
  ...s,
  config: { ...s.config },
  players: s.players.map((p) => ({ ...p, hole: p.hole.slice() })),
  deck: s.deck,
  board: s.board.slice(),
  actions: s.actions.slice(),
  result: s.result,
});

export const potTotal = (s: HandState): number => s.players.reduce((a, p) => a + p.totalCommitted, 0);

export function playerAt(s: HandState, seat: number): SeatPlayer {
  const p = s.players.find((x) => x.seat === seat);
  if (!p) throw new Error(`No player at seat ${seat}`);
  return p;
}

/** Index in s.players of the next player clockwise after `seat` satisfying pred. */
function nextIdx(s: HandState, seat: number, pred: (p: SeatPlayer) => boolean): number {
  const n = s.players.length;
  // players sorted by seat; find first with seat > `seat`, wrapping
  let start = s.players.findIndex((p) => p.seat > seat);
  if (start < 0) start = 0;
  for (let k = 0; k < n; k++) {
    const i = (start + k) % n;
    if (pred(s.players[i])) return i;
  }
  return -1;
}

const needsToAct = (s: HandState) => (p: SeatPlayer) => !p.folded && !p.allIn && (!p.hasActed || p.streetCommitted < s.currentBet);

export function startHand(seats: SeatInput[], config: HandConfig): HandState {
  const active = seats.filter((p) => p.stack > 0).sort((a, b) => a.seat - b.seat);
  if (active.length < 2) throw new Error('Need at least two players with chips');
  if (!active.some((p) => p.seat === config.buttonSeat)) throw new Error('Button must be on an active seat');
  const rng = createRng(config.seed);
  const deck = shuffledDeck(rng);
  const n = active.length;
  const btnIdx = active.findIndex((p) => p.seat === config.buttonSeat);
  const labels = positionLabels(n);
  const players: SeatPlayer[] = active.map((p) => ({
    ...p,
    hole: [],
    folded: false,
    allIn: false,
    streetCommitted: 0,
    totalCommitted: 0,
    hasActed: false,
    actedAtRaise: 0,
    position: labels[(active.indexOf(p) - btnIdx + n) % n],
    startStack: p.stack,
  }));
  // deal two cards each, starting left of the button (deterministic from seed)
  let d = 0;
  for (let round = 0; round < 2; round++) {
    for (let k = 1; k <= n; k++) players[(btnIdx + k) % n].hole.push(deck[d++]);
  }
  const s: HandState = {
    config,
    players,
    deck,
    board: [],
    street: 'preflop',
    currentBet: config.bb,
    minRaiseInc: config.bb,
    raiseCount: 0,
    toAct: null,
    actions: [],
    lastAggressor: null,
    preflopAggressor: null,
    runout: false,
    result: null,
  };
  const sbIdx = n === 2 ? btnIdx : (btnIdx + 1) % n;
  const bbIdx = n === 2 ? (btnIdx + 1) % n : (btnIdx + 2) % n;
  post(s, sbIdx, config.sb, 'post-sb');
  post(s, bbIdx, config.bb, 'post-bb');
  const first = nextIdx(s, players[bbIdx].seat, needsToAct(s));
  s.toAct = first >= 0 ? players[first].seat : null;
  if (s.toAct === null) return advanceAfterRound(s);
  return s;
}

function post(s: HandState, idx: number, amount: number, type: 'post-sb' | 'post-bb') {
  const p = s.players[idx];
  const amt = Math.min(amount, p.stack);
  const potBefore = potTotal(s);
  p.stack -= amt;
  p.streetCommitted += amt;
  p.totalCommitted += amt;
  if (p.stack === 0) p.allIn = true;
  s.actions.push({ seat: p.seat, street: 'preflop', type, added: amt, toTotal: p.streetCommitted, potBefore, toCallBefore: 0, stackAfter: p.stack, allIn: p.allIn, fullRaise: false });
}

export function legalActions(s: HandState, seat?: number): LegalActions | null {
  const st = seat ?? s.toAct;
  if (st === null || st === undefined || s.result) return null;
  const p = playerAt(s, st);
  if (p.folded || p.allIn) return null;
  const toCall = Math.max(0, s.currentBet - p.streetCommitted);
  const others = s.players.filter((x) => x.seat !== p.seat && !x.folded && !x.allIn);
  const reopened = !p.hasActed || p.actedAtRaise < s.raiseCount;
  const canRaise = p.stack > toCall && reopened && others.length > 0;
  const maxRaiseTo = p.streetCommitted + p.stack;
  let minRaiseTo = s.currentBet === 0 ? Math.min(s.config.bb, maxRaiseTo) : s.currentBet + s.minRaiseInc;
  if (minRaiseTo > maxRaiseTo) minRaiseTo = maxRaiseTo;
  return {
    seat: st,
    canFold: toCall > 0,
    canCheck: toCall === 0,
    canCall: toCall > 0,
    callAmount: Math.min(toCall, p.stack),
    canRaise,
    isBet: s.currentBet === 0,
    minRaiseTo,
    maxRaiseTo,
    toCall,
  };
}

export function isLegal(s: HandState, a: PlayerAction): boolean {
  const la = legalActions(s);
  if (!la) return false;
  switch (a.type) {
    case 'fold':
      return la.canFold;
    case 'check':
      return la.canCheck;
    case 'call':
      return la.canCall;
    case 'bet':
    case 'raise': {
      if (!la.canRaise || a.amount === undefined || !Number.isFinite(a.amount)) return false;
      if ((a.type === 'bet') !== la.isBet) return false;
      return a.amount >= la.minRaiseTo && a.amount <= la.maxRaiseTo;
    }
  }
}

/** Apply an action for the player to act. Returns a new state. */
export function applyAction(state: HandState, a: PlayerAction): HandState {
  if (state.toAct === null || state.result) throw new IllegalActionError('No action pending');
  // Normalise bet/raise naming so callers can pass either.
  const la0 = legalActions(state)!;
  if ((a.type === 'bet' || a.type === 'raise') && la0.canRaise) a = { ...a, type: la0.isBet ? 'bet' : 'raise', amount: Math.round(a.amount ?? 0) };
  if (!isLegal(state, a)) throw new IllegalActionError(`Illegal action ${a.type}${a.amount !== undefined ? ' ' + a.amount : ''} for seat ${state.toAct}`);
  const s = clone(state);
  const p = playerAt(s, s.toAct!);
  const potBefore = potTotal(s);
  const toCallBefore = Math.max(0, s.currentBet - p.streetCommitted);
  let added = 0;
  let fullRaise = false;
  switch (a.type) {
    case 'fold':
      p.folded = true;
      break;
    case 'check':
      break;
    case 'call': {
      added = Math.min(toCallBefore, p.stack);
      break;
    }
    case 'bet':
    case 'raise': {
      const to = a.amount!;
      added = to - p.streetCommitted;
      const inc = to - s.currentBet;
      if (inc >= s.minRaiseInc || s.currentBet === 0 && to >= s.config.bb) {
        fullRaise = true;
        s.minRaiseInc = Math.max(inc, s.config.bb);
        s.raiseCount++;
      }
      s.currentBet = Math.max(s.currentBet, to);
      s.lastAggressor = p.seat;
      if (s.street === 'preflop') s.preflopAggressor = p.seat;
      break;
    }
  }
  p.stack -= added;
  p.streetCommitted += added;
  p.totalCommitted += added;
  if (p.stack === 0 && !p.folded) p.allIn = true;
  p.hasActed = true;
  p.actedAtRaise = s.raiseCount;
  s.actions.push({ seat: p.seat, street: s.street, type: a.type, added, toTotal: p.streetCommitted, potBefore, toCallBefore, stackAfter: p.stack, allIn: p.allIn, fullRaise });

  const live = s.players.filter((x) => !x.folded);
  if (live.length === 1) {
    returnUncalled(s);
    return finishHand(s);
  }
  const ni = nextIdx(s, p.seat, needsToAct(s));
  if (ni >= 0) {
    s.toAct = s.players[ni].seat;
    return s;
  }
  return advanceAfterRound(s);
}

function returnUncalled(s: HandState) {
  const sorted = [...s.players].sort((a, b) => b.streetCommitted - a.streetCommitted);
  if (sorted.length < 2) return;
  const top = sorted[0];
  const diff = top.streetCommitted - sorted[1].streetCommitted;
  if (diff > 0) {
    const potBefore = potTotal(s);
    top.streetCommitted -= diff;
    top.totalCommitted -= diff;
    top.stack += diff;
    if (top.stack > 0) top.allIn = false;
    s.actions.push({ seat: top.seat, street: s.street, type: 'return', added: -diff, toTotal: top.streetCommitted, potBefore, toCallBefore: 0, stackAfter: top.stack, allIn: false, fullRaise: false });
  }
}

const BOARD_POS = { flop: [1, 2, 3], turn: [5], river: [7] } as const; // burn cards at 0, 4, 6

function dealStreet(s: HandState, street: 'flop' | 'turn' | 'river') {
  const base = s.players.length * 2;
  for (const off of BOARD_POS[street]) s.board.push(s.deck[base + off]);
  s.street = street;
}

function advanceAfterRound(s: HandState): HandState {
  returnUncalled(s);
  const live = s.players.filter((x) => !x.folded);
  if (live.length === 1) return finishHand(s);
  for (const p of s.players) {
    p.streetCommitted = 0;
    p.hasActed = false;
    p.actedAtRaise = 0;
  }
  s.currentBet = 0;
  s.minRaiseInc = s.config.bb;
  s.raiseCount = 0;
  s.lastAggressor = null;
  const canAct = live.filter((x) => !x.allIn);
  if (s.street === 'river') return finishHand(s);
  if (canAct.length <= 1) {
    s.runout = true;
    while (s.board.length < 5) dealStreet(s, s.board.length === 0 ? 'flop' : s.board.length === 3 ? 'turn' : 'river');
    return finishHand(s);
  }
  dealStreet(s, s.street === 'preflop' ? 'flop' : s.street === 'flop' ? 'turn' : 'river');
  const btn = s.config.buttonSeat;
  const first = nextIdx(s, btn, (p) => !p.folded && !p.allIn);
  s.toAct = s.players[first].seat;
  return s;
}

/** Split total contributions into main + side pots. */
export function computePots(players: readonly Pick<SeatPlayer, 'seat' | 'totalCommitted' | 'folded'>[]): { amount: number; eligible: number[] }[] {
  const levels = [...new Set(players.filter((p) => !p.folded && p.totalCommitted > 0).map((p) => p.totalCommitted))].sort((a, b) => a - b);
  const maxAll = Math.max(0, ...players.map((p) => p.totalCommitted));
  if (levels.length === 0 || levels[levels.length - 1] < maxAll) levels.push(maxAll);
  const pots: { amount: number; eligible: number[] }[] = [];
  let prev = 0;
  for (const L of levels) {
    let amount = 0;
    for (const p of players) amount += Math.max(0, Math.min(p.totalCommitted, L) - prev);
    const eligible = players.filter((p) => !p.folded && p.totalCommitted >= L).map((p) => p.seat);
    if (amount > 0) {
      if (eligible.length === 0 && pots.length > 0) pots[pots.length - 1].amount += amount;
      else pots.push({ amount, eligible });
    }
    prev = L;
  }
  return pots;
}

function finishHand(s: HandState): HandState {
  s.toAct = null;
  const live = s.players.filter((x) => !x.folded);
  const pots = computePots(s.players);
  const total = pots.reduce((a, p) => a + p.amount, 0);
  let rake = 0;
  if (s.config.rake && s.board.length >= 3) rake = Math.min(Math.floor((total * s.config.rake.percent) / 100), s.config.rake.cap);
  // take rake from the main pot first
  let rem = rake;
  for (const pot of pots) {
    const t = Math.min(rem, pot.amount);
    pot.amount -= t;
    rem -= t;
  }
  const collected: Record<number, number> = {};
  const handNames: Record<number, string> = {};
  const showdown = live.length > 1;
  const scores = new Map<number, number>();
  if (showdown) {
    s.street = 'showdown';
    for (const p of live) {
      const sc = evaluate([...p.hole, ...s.board]);
      scores.set(p.seat, sc);
      handNames[p.seat] = describeScore(sc);
    }
  }
  const results: PotResult[] = [];
  // order for odd chips: clockwise from the button
  const orderFromBtn = (seats: number[]) => {
    const btn = s.config.buttonSeat;
    return [...seats].sort((a, b) => ((a - btn + 12) % 6 || 6) - ((b - btn + 12) % 6 || 6));
  };
  for (const pot of pots) {
    let winners: number[];
    if (!showdown) winners = pot.eligible.length ? pot.eligible : [live[0].seat];
    else {
      let best = -1;
      winners = [];
      for (const seat of pot.eligible) {
        const sc = scores.get(seat)!;
        if (sc > best) {
          best = sc;
          winners = [seat];
        } else if (sc === best) winners.push(seat);
      }
    }
    winners = orderFromBtn(winners);
    const share = Math.floor(pot.amount / winners.length);
    let odd = pot.amount - share * winners.length;
    for (const w of winners) {
      const amt = share + (odd > 0 ? 1 : 0);
      if (odd > 0) odd--;
      collected[w] = (collected[w] ?? 0) + amt;
    }
    results.push({ amount: pot.amount, eligible: pot.eligible, winners });
  }
  for (const p of s.players) {
    p.stack += collected[p.seat] ?? 0;
    p.streetCommitted = 0;
  }
  s.result = { pots: results, rake, showdown, collected, handNames, revealed: showdown ? live.map((p) => p.seat) : [] };
  return s;
}

/** Net chip result for a seat in a finished hand. */
export function netForSeat(s: HandState, seat: number): number {
  const p = playerAt(s, seat);
  return p.stack - p.startStack;
}

export function activeOpponents(s: HandState, seat: number): SeatPlayer[] {
  return s.players.filter((p) => p.seat !== seat && !p.folded);
}

export function effectiveStack(s: HandState, seat: number): number {
  const me = playerAt(s, seat);
  const opp = activeOpponents(s, seat);
  const myBehind = me.stack + me.streetCommitted;
  const maxOpp = Math.max(0, ...opp.map((o) => o.stack + o.streetCommitted));
  return Math.min(myBehind, maxOpp);
}
