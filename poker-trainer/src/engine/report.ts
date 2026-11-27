import { ARCHETYPES, ArchetypeId } from './archetypes';
import { DecisionReview, GRADES, Grade, SpotType } from './coach';
import { HandRecord } from './review';
import { scoreTag } from './reads';
import { SessionState, heroNet } from './session';

export interface Bucket {
  n: number;
  loss: number;
  baselineLoss: number;
  adaptationLoss: number;
}

const emptyBucket = (): Bucket => ({ n: 0, loss: 0, baselineLoss: 0, adaptationLoss: 0 });

export interface ReadScore {
  seat: number;
  name: string;
  truth: ArchetypeId;
  tag: ArchetypeId | null;
  note: string;
  score: number;
}

export interface SessionReport {
  sessionId: string;
  handsPlayed: number;
  decisions: number;
  buyIns: number;
  rebuys: number;
  topUps: number;
  topUpChips: number;
  invested: number;
  netChips: number;
  netBB: number;
  avgEvLoss: number;
  evLossPer100: number;
  gradeCounts: Record<Grade, number>;
  biggest: { handId: string; handNumber: number; review: DecisionReview }[];
  byPosition: Record<string, Bucket>;
  byStreet: Record<string, Bucket>;
  byDepth: Record<string, Bucket>;
  bySpot: Record<string, Bucket>;
  baselineLeaks: { spot: string; loss: number; n: number }[];
  adaptationLeaks: { spot: string; loss: number; n: number }[];
  exploitAdjustments: number;
  guesses: number;
  reads: ReadScore[];
  readScorePct: number | null;
  focus: { spot: string; text: string };
  microAccuracy: { correct: number; total: number };
  rangeCheckAvg: number | null;
}

export function depthBucket(bb: number): string {
  if (bb < 40) return '<40bb';
  if (bb < 80) return '40–80bb';
  if (bb < 130) return '80–130bb';
  return '130bb+';
}

const FOCUS_TIPS: Record<SpotType | 'none', string> = {
  'Preflop opens': 'Drill your open-raise ranges by position: tighten UTG/HJ, widen on the BTN, and stop open-limping.',
  'Vs limpers': 'Against limpers, isolate strong hands with bigger sizes (4bb + 1bb per limper) and check your option in the BB with weak hands.',
  'BB defense': 'Review BB defense: you get a discount, so defend wide versus late-position opens but fold dominated offsuit hands versus early opens.',
  'Facing opens': 'Work on cold-call vs 3-bet vs fold decisions: 3-bet strong and blocker hands, flat speculative hands only with position and depth.',
  '3-bet pots': 'Study 3-bet pots: ranges are narrower, SPR is low, so commit with top pair+ and avoid thin calls out of position.',
  'C-betting': 'Refine c-betting: bet small and often on dry boards where you have the range advantage; check more on wet, low boards.',
  'Facing c-bets': 'Defend closer to MDF against c-bets: keep pairs, draws and good backdoor hands; fold the true air.',
  'Turn barrels': 'Plan turn barrels: keep betting cards that improve your range or add equity to your bluffs; give up on bricks with no equity.',
  'River bets': 'On the river, value bet hands that get called by worse, and bluff with hands that block villain\'s calling range.',
  'River calls': 'For river calls, compare your equity to the pot odds and ask how many bluffs this villain really has — adjust versus nits and maniacs.',
  'Implied-odds calls': 'Before calling with a draw, compute pot odds, then check stack behind ÷ call and whether this opponent will pay you off.',
  'Other postflop': 'Review your postflop lines in multiway and unraised pots: value bet more, bluff less multiway.',
  none: 'Keep playing — not enough graded decisions yet for a clear leak.',
};

export function buildSessionReport(session: SessionState, hands: HandRecord[]): SessionReport {
  const bb = session.settings.bb;
  const gradeCounts = Object.fromEntries(GRADES.map((g) => [g, 0])) as Record<Grade, number>;
  const byPosition: Record<string, Bucket> = {};
  const byStreet: Record<string, Bucket> = {};
  const byDepth: Record<string, Bucket> = {};
  const bySpot: Record<string, Bucket> = {};
  const all: { handId: string; handNumber: number; review: DecisionReview }[] = [];
  let exploitAdjustments = 0;
  let guesses = 0;
  let microC = 0;
  let microT = 0;
  const rc: number[] = [];
  const add = (m: Record<string, Bucket>, k: string, r: DecisionReview) => {
    const b = (m[k] ??= emptyBucket());
    b.n++;
    b.loss += r.evLossBB;
    if (r.leakType === 'adaptation') b.adaptationLoss += r.evLossBB;
    else if (r.leakType === 'baseline') b.baselineLoss += r.evLossBB;
  };
  for (const h of hands) {
    for (const r of h.reviews) {
      gradeCounts[r.grade]++;
      add(byPosition, r.position, r);
      add(byStreet, r.street, r);
      add(byDepth, depthBucket(r.stackDepthBB), r);
      add(bySpot, r.spotType, r);
      all.push({ handId: h.id, handNumber: h.handNumber, review: r });
      if (r.layer === 'exploit') exploitAdjustments++;
      if (r.layer === 'guess') guesses++;
    }
    for (const m of h.microChecks) {
      const a = h.microAnswers[m.id];
      if (a) {
        microT++;
        if (a.correct) microC++;
      }
    }
    for (const r of h.rangeChecks) rc.push(r.score.score);
  }
  const decisions = all.length;
  const totalLoss = all.reduce((a, x) => a + x.review.evLossBB, 0);
  const leaks = (key: 'baselineLoss' | 'adaptationLoss') =>
    Object.entries(bySpot)
      .map(([spot, b]) => ({ spot, loss: +b[key].toFixed(2), n: b.n }))
      .filter((x) => x.loss > 0.05)
      .sort((a, b) => b.loss - a.loss);
  const baselineLeaks = leaks('baselineLoss');
  const adaptationLeaks = leaks('adaptationLoss');
  const worstSpot = Object.entries(bySpot).sort((a, b) => b[1].loss - a[1].loss)[0];
  const focusSpot = worstSpot && worstSpot[1].loss > 0.5 ? (worstSpot[0] as SpotType) : 'none';
  const focusText = FOCUS_TIPS[focusSpot as SpotType | 'none'] +
    (adaptationLeaks.length && adaptationLeaks[0].loss > (baselineLeaks[0]?.loss ?? 0) ? ' Your biggest losses came from not adapting to reads — use the HUD more.' : '');
  const reads: ReadScore[] = session.seats
    .filter((x) => !x.isHero && x.archetype)
    .map((x) => ({ seat: x.seat, name: x.name, truth: x.archetype!, tag: x.tag.preset, note: x.tag.note, score: scoreTag(x.tag.preset, x.archetype!) }));
  const tagged = reads.filter((r) => r.tag);
  const net = heroNet(session);
  return {
    sessionId: session.id,
    handsPlayed: session.handNumber,
    decisions,
    buyIns: session.hero.buyIns,
    rebuys: session.hero.rebuys,
    topUps: session.hero.topUps,
    topUpChips: session.hero.topUpChips,
    invested: session.hero.invested,
    netChips: net,
    netBB: net / bb,
    avgEvLoss: decisions ? totalLoss / decisions : 0,
    evLossPer100: decisions ? (totalLoss / decisions) * 100 : 0,
    gradeCounts,
    biggest: all.sort((a, b) => b.review.evLossBB - a.review.evLossBB).slice(0, 5),
    byPosition,
    byStreet,
    byDepth,
    bySpot,
    baselineLeaks,
    adaptationLeaks,
    exploitAdjustments,
    guesses,
    reads,
    readScorePct: reads.length ? Math.round((reads.reduce((a, r) => a + r.score, 0) / reads.length) * 100) : null,
    focus: { spot: focusSpot, text: focusText },
    microAccuracy: { correct: microC, total: microT },
    rangeCheckAvg: rc.length ? Math.round(rc.reduce((a, b) => a + b, 0) / rc.length) : null,
  } satisfies SessionReport & { _t?: typeof tagged };
}

export interface TrendPoint {
  sessionId: string;
  date: number;
  hands: number;
  decisions: number;
  evLossPer100: number;
  bySpot: Record<string, { n: number; per100: number }>;
  netBB: number;
  readScorePct: number | null;
}

export function trendPoint(session: SessionState, r: SessionReport): TrendPoint {
  const bySpot: TrendPoint['bySpot'] = {};
  for (const [k, b] of Object.entries(r.bySpot)) bySpot[k] = { n: b.n, per100: b.n ? (b.loss / b.n) * 100 : 0 };
  return { sessionId: session.id, date: session.endedAt ?? Date.now(), hands: r.handsPlayed, decisions: r.decisions, evLossPer100: r.evLossPer100, bySpot, netBB: r.netBB, readScorePct: r.readScorePct };
}

export const archetypeName = (id: ArchetypeId) => ARCHETYPES[id].name;
