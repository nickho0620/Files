import { ARCHETYPES, ARCHETYPE_IDS, ArchetypeId } from './archetypes';
import { HandConfig, HandState, RakeConfig, SeatInput, startHand } from './game';
import { createRng, hashSeed } from './rng';
import { PlayerStats, addStats, emptyStats, handStatDeltas } from './stats';

export type DisplayMode = 'bb' | 'usd' | 'both';
export type FeedbackTiming = 'post-hand' | 'instant';
export type RangeCheckMode = 'off' | 'occasional' | 'always';

export interface Settings {
  sb: number; // chips (cents)
  bb: number;
  stakesPreset: string;
  startingStackBB: number;
  display: DisplayMode;
  rakeOn: boolean;
  rakePercent: number;
  rakeCapBB: number;
  feedback: FeedbackTiming;
  sessionLength: number | null; // hands
  autoTopUp: boolean;
  autoRebuy: boolean;
  botAutoRebuy: boolean;
  rangeChecks: RangeCheckMode;
  microChecks: boolean;
  botSpeed: number; // 0.5 .. 2 multiplier on delays
}

export const STAKE_PRESETS: { id: string; label: string; sb: number; bb: number }[] = [
  { id: '0.05/0.10', label: '$0.05 / $0.10', sb: 5, bb: 10 },
  { id: '0.10/0.25', label: '$0.10 / $0.25', sb: 10, bb: 25 },
  { id: '0.25/0.50', label: '$0.25 / $0.50', sb: 25, bb: 50 },
  { id: '1/2', label: '$1 / $2', sb: 100, bb: 200 },
];

export const DEFAULT_SETTINGS: Settings = {
  sb: 100,
  bb: 200,
  stakesPreset: '1/2',
  startingStackBB: 100,
  display: 'both',
  rakeOn: false,
  rakePercent: 5,
  rakeCapBB: 3,
  feedback: 'post-hand',
  sessionLength: null,
  autoTopUp: false,
  autoRebuy: false,
  botAutoRebuy: true,
  rangeChecks: 'occasional',
  microChecks: true,
  botSpeed: 1,
};

export interface SeatState {
  seat: number;
  id: string;
  name: string;
  isHero: boolean;
  stack: number;
  archetype: ArchetypeId | null; // hidden for bots, null for hero
  sittingOut: boolean;
  stats: PlayerStats;
  tag: { preset: ArchetypeId | null; note: string };
  buyIns: number; // count of full buy-ins / rebuys (bots)
}

export interface HeroLedger {
  invested: number; // chips put on the table in total (buy-ins + top-ups + rebuys)
  buyIns: number;
  topUps: number;
  topUpChips: number;
  rebuys: number;
}

export interface SessionState {
  id: string;
  seed: string;
  startedAt: number;
  endedAt: number | null;
  settings: Settings;
  /** settings to apply at the next hand (blind changes never apply mid-hand) */
  pending: Partial<Settings> | null;
  seats: SeatState[];
  buttonSeat: number;
  handNumber: number;
  hero: HeroLedger;
  /** hero stack × bb history for the session graph */
  stackHistory: number[];
  /** set when hero busts and must choose */
  heroBusted: boolean;
}

export const HERO_SEAT = 0;
const BOT_NAMES = ['Ava', 'Ben', 'Cleo', 'Dev', 'Eli', 'Fay', 'Gus', 'Hana', 'Ivo', 'Jade', 'Kai', 'Lux', 'Milo', 'Nia', 'Omar', 'Pia'];

export function startingStackChips(settings: Settings): number {
  return Math.round(settings.startingStackBB * settings.bb);
}

/** Create a new session. Archetypes are drawn once from the session seed and never change mid-session. */
export function createSession(settings: Settings, seed: string, now = Date.now()): SessionState {
  const rng = createRng(hashSeed('archetypes', seed));
  const start = startingStackChips(settings);
  // draw 5 archetypes: shuffle the 7 and take 5 so tables have variety; allow one repeat sometimes
  const pool = [...ARCHETYPE_IDS];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const chosen = pool.slice(0, 5);
  if (rng.chance(0.35)) chosen[4] = rng.pick(['station', 'nit', 'tight-passive', 'tag'] as ArchetypeId[]); // low-stakes pools skew passive
  const names = [...BOT_NAMES];
  const seats: SeatState[] = [
    { seat: HERO_SEAT, id: 'hero', name: 'You', isHero: true, stack: start, archetype: null, sittingOut: false, stats: emptyStats(), tag: { preset: null, note: '' }, buyIns: 1 },
  ];
  for (let i = 0; i < 5; i++) {
    const nm = names.splice(rng.int(names.length), 1)[0];
    seats.push({ seat: i + 1, id: `bot${i + 1}`, name: nm, isHero: false, stack: start, archetype: chosen[i], sittingOut: false, stats: emptyStats(), tag: { preset: null, note: '' }, buyIns: 1 });
  }
  return {
    id: `s_${now.toString(36)}_${seed}`,
    seed,
    startedAt: now,
    endedAt: null,
    settings,
    pending: null,
    seats,
    buttonSeat: rng.int(6),
    handNumber: 0,
    hero: { invested: start, buyIns: 1, topUps: 0, topUpChips: 0, rebuys: 0 },
    stackHistory: [start],
    heroBusted: false,
  };
}

export const heroSeat = (s: SessionState): SeatState => s.seats.find((x) => x.isHero)!;

export function handSeed(session: SessionState, handNumber: number): number {
  return hashSeed(session.seed, 'hand', handNumber);
}

export function botRngSeed(session: SessionState, handNumber: number): number {
  return hashSeed(session.seed, 'bots', handNumber);
}

function nextButton(session: SessionState): number {
  const active = session.seats.filter((x) => !x.sittingOut && x.stack > 0).map((x) => x.seat);
  for (let k = 1; k <= 6; k++) {
    const seat = (session.buttonSeat + k) % 6;
    if (active.includes(seat)) return seat;
  }
  return active[0];
}

/** Apply pending settings (between hands only). Stacks are never changed by a blind change. */
export function applyPending(session: SessionState): SessionState {
  if (!session.pending) return session;
  return { ...session, settings: { ...session.settings, ...session.pending }, pending: null };
}

export function topUpHero(session: SessionState): SessionState {
  const target = startingStackChips(session.settings);
  const h = heroSeat(session);
  if (h.stack >= target) return session;
  const add = target - h.stack;
  return {
    ...session,
    seats: session.seats.map((x) => (x.isHero ? { ...x, stack: target } : x)),
    hero: { ...session.hero, invested: session.hero.invested + add, topUps: session.hero.topUps + 1, topUpChips: session.hero.topUpChips + add },
  };
}

export function rebuyHero(session: SessionState): SessionState {
  const target = startingStackChips(session.settings);
  const h = heroSeat(session);
  const add = target - h.stack;
  if (add <= 0) return { ...session, heroBusted: false };
  return {
    ...session,
    heroBusted: false,
    seats: session.seats.map((x) => (x.isHero ? { ...x, stack: target } : x)),
    hero: { ...session.hero, invested: session.hero.invested + add, rebuys: session.hero.rebuys + 1, buyIns: session.hero.buyIns + 1 },
  };
}

/** Reset every stack (hero included) to the starting stack. Hero's difference is booked as a top-up. */
export function resetAllStacks(session: SessionState): SessionState {
  const target = startingStackChips(session.settings);
  const h = heroSeat(session);
  const heroAdd = target - h.stack;
  return {
    ...session,
    heroBusted: false,
    seats: session.seats.map((x) => ({ ...x, stack: target, sittingOut: false })),
    hero: {
      ...session.hero,
      invested: session.hero.invested + heroAdd,
      topUps: heroAdd > 0 ? session.hero.topUps + 1 : session.hero.topUps,
      topUpChips: session.hero.topUpChips + heroAdd,
    },
  };
}

/** Start the next hand: applies pending settings, auto top-up/rebuy, rotates the button. */
export function beginNextHand(session0: SessionState): { session: SessionState; hand: HandState } {
  let session = applyPending(session0);
  const h = heroSeat(session);
  if (h.stack <= 0) {
    if (session.settings.autoRebuy) session = rebuyHero(session);
    else throw new Error('Hero is busted: rebuy or end the session first');
  } else if (session.settings.autoTopUp && h.stack < startingStackChips(session.settings)) session = topUpHero(session);
  const buttonSeat = nextButton(session);
  const handNumber = session.handNumber + 1;
  const st = session.settings;
  const rake: RakeConfig | null = st.rakeOn ? { percent: st.rakePercent, cap: Math.round(st.rakeCapBB * st.bb) } : null;
  const config: HandConfig = { handNumber, seed: handSeed(session, handNumber), sb: st.sb, bb: st.bb, buttonSeat, rake };
  const seats: SeatInput[] = session.seats.filter((x) => !x.sittingOut && x.stack > 0).map((x) => ({ seat: x.seat, id: x.id, name: x.name, isHero: x.isHero, stack: x.stack }));
  const hand = startHand(seats, config);
  return { session: { ...session, buttonSeat, handNumber }, hand };
}

/** Fold a finished hand back into the session: stacks, stats, bot rebuys, hero bust. */
export function finishHandInSession(session: SessionState, hand: HandState): SessionState {
  if (!hand.result) throw new Error('Hand not finished');
  const deltas = handStatDeltas(hand);
  const start = startingStackChips(session.settings);
  const seats = session.seats.map((x) => {
    const p = hand.players.find((pp) => pp.seat === x.seat);
    if (!p) return x;
    let next: SeatState = { ...x, stack: p.stack, stats: addStats(x.stats, deltas[x.seat]) };
    if (!x.isHero && next.stack <= 0) {
      if (session.settings.botAutoRebuy) next = { ...next, stack: start, buyIns: next.buyIns + 1 };
      else next = { ...next, sittingOut: true };
    }
    return next;
  });
  const hero = seats.find((x) => x.isHero)!;
  return {
    ...session,
    seats,
    heroBusted: hero.stack <= 0,
    stackHistory: [...session.stackHistory, hero.stack],
  };
}

export function heroNet(session: SessionState): number {
  return heroSeat(session).stack - session.hero.invested;
}

export function archetypeOf(session: SessionState, seat: number) {
  const a = session.seats.find((x) => x.seat === seat)?.archetype;
  return a ? ARCHETYPES[a] : null;
}
