import { ARCHETYPES } from './archetypes';
import { Card } from './cards';
import { DecisionReview, gradeDecision, GRADES } from './coach';
import { ActionRecord, HandResult, HandState, PlayerAction, SeatInput, applyAction, startHand, HandConfig } from './game';
import { MicroCheck, generateMicroChecks } from './microChecks';
import { Position } from './positions';
import { RangeScore } from './rangeCheck';
import { Read, readJustifiesExploit } from './reads';
import { createRng, hashSeed } from './rng';
import { RangeSnapshot, modelVillainRange } from './villainRange';

export interface DecisionCapture {
  state: HandState;
  action: PlayerAction;
  actionIndex: number;
  review?: DecisionReview; // filled immediately in instant-coach mode
}

export interface RangeCheckRecord {
  seat: number;
  name: string;
  label: string;
  street: string;
  score: RangeScore;
  painted: number[];
}

export interface HandRecord {
  id: string;
  sessionId: string;
  handNumber: number;
  timestamp: number;
  config: HandConfig;
  seats: SeatInput[];
  players: { seat: number; name: string; isHero: boolean; position: Position; startStack: number; endStack: number; hole: Card[] }[];
  board: Card[];
  actions: ActionRecord[];
  result: HandResult;
  heroSeat: number;
  heroNet: number;
  reviews: DecisionReview[];
  ranges: { seat: number; name: string; modelName: string; snapshots: RangeSnapshot[] }[];
  microChecks: MicroCheck[];
  microAnswers: Record<string, { given: string; correct: boolean }>;
  rangeChecks: RangeCheckRecord[];
  outcomeNote: string | null;
  totalEvLoss: number;
  worstGrade: string | null;
}

export interface ReviewContext {
  sessionId: string;
  reads: Record<number, Read>;
  names: Record<number, string>;
  fmt: (chips: number) => string;
  microChecks: boolean;
  seats: SeatInput[];
}

/** Grade one decision (used directly by the instant coach). */
export function reviewDecision(cap: DecisionCapture, ctx: Pick<ReviewContext, 'reads' | 'names' | 'fmt'>, handSeed: number): DecisionReview {
  const rng = createRng(hashSeed(handSeed, 'coach', cap.actionIndex));
  return gradeDecision({ state: cap.state, action: cap.action, actionIndex: cap.actionIndex, reads: ctx.reads, names: ctx.names, fmt: ctx.fmt }, rng);
}

/** Assemble the full post-hand review. */
export function buildHandRecord(hand: HandState, caps: DecisionCapture[], ctx: ReviewContext): HandRecord {
  const hero = hand.players.find((p) => p.isHero)!;
  const reviews = caps.map((c) => c.review ?? reviewDecision(c, ctx, hand.config.seed));
  caps.forEach((c, i) => (c.review = reviews[i]));
  const net = hero.stack - hero.startStack;
  // outcome vs decision quality
  let outcomeNote: string | null = null;
  const worst = reviews.reduce<DecisionReview | null>((w, r) => (!w || GRADES.indexOf(r.grade) > GRADES.indexOf(w.grade) ? r : w), null);
  if (worst && GRADES.indexOf(worst.grade) >= 3 && net > 0) {
    outcomeNote = `You won ${ctx.fmt(net)} this hand, but the ${worst.street} decision (${worst.heroAction}) was still a ${worst.grade.toLowerCase()} — the result does not change the grade. Over many repetitions this play loses about ${worst.evLossBB.toFixed(1)}bb.`;
  } else if (worst && GRADES.indexOf(worst.grade) <= 1 && net < 0 && reviews.length) {
    outcomeNote = `You lost ${ctx.fmt(-net)}, but your decisions graded well — this was variance, not a mistake.`;
  }
  // range snapshots for each opponent who stayed past preflop or raised preflop
  const ranges: HandRecord['ranges'] = [];
  for (const p of hand.players) {
    if (p.isHero) continue;
    const acted = hand.actions.some((a) => a.seat === p.seat && (a.type === 'raise' || a.type === 'bet' || a.type === 'call'));
    if (!acted) continue;
    const read = ctx.reads[p.seat];
    const arch = read && readJustifiesExploit(read) ? read.model : ARCHETYPES.reg;
    const model = modelVillainRange(hand, p.seat, arch, hand.actions.length, hero.hole);
    ranges.push({ seat: p.seat, name: ctx.names[p.seat], modelName: arch.id === 'reg' ? 'baseline (solid reg) model' : `HUD read model (${arch.name})`, snapshots: model.snapshots });
  }
  const microChecks = ctx.microChecks
    ? generateMicroChecks(caps.map((c) => ({ state: c.state, action: c.action, review: c.review! })), hand.config.bb, ctx.fmt, createRng(hashSeed(hand.config.seed, 'micro')))
    : [];
  const revealed = new Set(hand.result?.revealed ?? []);
  return {
    id: `${ctx.sessionId}_h${hand.config.handNumber}`,
    sessionId: ctx.sessionId,
    handNumber: hand.config.handNumber,
    timestamp: Date.now(),
    config: hand.config,
    seats: ctx.seats,
    players: hand.players.map((p) => ({
      seat: p.seat,
      name: p.name,
      isHero: p.isHero,
      position: p.position,
      startStack: p.startStack,
      endStack: p.stack,
      hole: p.isHero || revealed.has(p.seat) ? p.hole : [],
    })),
    board: hand.board,
    actions: hand.actions,
    result: hand.result!,
    heroSeat: hero.seat,
    heroNet: net,
    reviews,
    ranges,
    microChecks,
    microAnswers: {},
    rangeChecks: [],
    outcomeNote,
    totalEvLoss: +reviews.reduce((a, r) => a + r.evLossBB, 0).toFixed(2),
    worstGrade: worst?.grade ?? null,
  };
}

/** Rebuild every intermediate state of a recorded hand for replay. */
export function replayStates(rec: HandRecord): { state: HandState; actionIndex: number }[] {
  let s = startHand(rec.seats, rec.config);
  const out = [{ state: s, actionIndex: s.actions.length - 1 }];
  for (let i = 0; i < rec.actions.length; i++) {
    const a = rec.actions[i];
    if (a.type === 'post-sb' || a.type === 'post-bb' || a.type === 'return') continue;
    if (i < s.actions.length) continue;
    s = applyAction(s, a.type === 'bet' || a.type === 'raise' ? { type: a.type, amount: a.toTotal } : { type: a.type as PlayerAction['type'] });
    out.push({ state: s, actionIndex: i });
  }
  return out;
}
