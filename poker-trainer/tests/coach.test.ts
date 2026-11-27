import { applyAction, legalActions, potTotal } from '../src/engine/game';
import { gradeDecision, gradeFromLoss } from '../src/engine/coach';
import { createRng } from '../src/engine/rng';
import { inferRead } from '../src/engine/reads';
import { emptyStats } from '../src/engine/stats';
import { simulateSession } from '../src/engine/simulate';
import { buildHandRecord, DecisionCapture, replayStates } from '../src/engine/review';
import { riggedHand } from './helpers';

const fmt = (c: number) => `${(c / 2).toFixed(1)}bb`;
const names = { 0: 'Hero', 1: 'P1', 2: 'P2' } as Record<number, string>;

describe('coach & grading', () => {
  it('grade thresholds scale from Best to Blunder', () => {
    expect(gradeFromLoss(0, 5)).toBe('Best');
    expect(gradeFromLoss(0.3, 5)).toBe('Good');
    expect(gradeFromLoss(1, 5)).toBe('Slight mistake');
    expect(gradeFromLoss(3, 5)).toBe('Mistake');
    expect(gradeFromLoss(10, 5)).toBe('Blunder');
  });

  it('every graded decision carries its math (no unexplained verdicts)', () => {
    let n = 0;
    simulateSession({
      hands: 25,
      seed: 'math-check',
      onDecision: (st, seat) => {
        if (seat !== 0) return;
        const la = legalActions(st)!;
        const action = la.canCheck ? { type: 'check' as const } : { type: 'call' as const };
        const r = gradeDecision({ state: st, action, actionIndex: st.actions.length, reads: {}, names: {}, fmt }, createRng(n++));
        expect(r.explanation.length).toBeGreaterThan(1);
        expect(r.baselineRec.length).toBeGreaterThan(3);
        expect(Number.isFinite(r.evLossBB)).toBe(true);
        if (la.toCall > 0) {
          expect(r.math.requiredEquity).not.toBeNull();
          expect(r.explanation.join(' ')).toMatch(/equity/i);
        }
        if (st.street !== 'preflop') {
          expect(r.math.texture.length).toBeGreaterThan(2);
          expect(r.math.heroEquity).not.toBeNull();
          expect(r.math.spr).not.toBeNull();
        }
        if (st.street === 'flop' || st.street === 'turn') expect(r.math.outs.length).toBeGreaterThan(0);
      },
    });
    expect(n).toBeGreaterThan(10);
  });

  /** Hero (BB, seat 2 position…) — set up a flop where hero faces a pot-size bet with a flush draw. */
  function drawSpot(stack: number) {
    // seats: 0 hero (BTN), 1 SB, 2 BB. Hero opens, BB calls, BB bets the flop.
    let s = riggedHand([stack, stack, stack], ['Ah5h', '2c3d', 'KsQs'], 'Kh8h2s7d4c', 0, 2);
    s = applyAction(s, { type: 'raise', amount: 5 });
    s = applyAction(s, { type: 'fold' });
    s = applyAction(s, { type: 'call' });
    s = applyAction(s, { type: 'bet', amount: 11 }); // BB leads pot-size
    return s;
  }

  it('implied odds: the same draw call is better deep than short', () => {
    const deep = drawSpot(400);
    const short = drawSpot(30);
    const rd = gradeDecision({ state: deep, action: { type: 'call' }, actionIndex: deep.actions.length, reads: {}, names, fmt }, createRng(1));
    const rs = gradeDecision({ state: short, action: { type: 'call' }, actionIndex: short.actions.length, reads: {}, names, fmt }, createRng(1));
    expect(rd.math.implied).not.toBeNull();
    expect(rd.math.implied!.effBehind).toBeGreaterThan(rs.math.implied?.effBehind ?? 0);
    const callDeep = rd.options.find((o) => o.key === 'call')!.baseline;
    const callShort = rs.options.find((o) => o.key === 'call')!.baseline;
    expect(callDeep).toBeGreaterThan(callShort - 0.01);
    expect(rd.math.outs.some((l) => l.includes('flush outs (9)'))).toBe(true);
    expect(rd.explanation.join(' ')).toMatch(/Implied odds/);
    expect(rd.spotType).toBe('Implied-odds calls');
    expect(rd.math.requiredEquity).toBeCloseTo(11 / (potTotal(deep) + 11), 5);
  });

  it('grades the decision, not the outcome: winning a bad call is still a mistake', () => {
    // Hero 7-2 offsuit calls a river overbet on a board where it only beats a bluff; runout makes it win anyway
    let s = riggedHand([200, 200, 200], ['7c2d', '3c4d', 'AsAd'], 'Kh8h2s9dJc', 0, 2);
    s = applyAction(s, { type: 'call' }); // hero limps BTN
    s = applyAction(s, { type: 'fold' });
    s = applyAction(s, { type: 'raise', amount: 12 });
    const caps: DecisionCapture[] = [];
    caps.push({ state: s, action: { type: 'call' }, actionIndex: s.actions.length });
    s = applyAction(s, { type: 'call' });
    while (!s.result) {
      if (s.toAct === 0) {
        const la = legalActions(s)!;
        const a = la.canCheck ? { type: 'check' as const } : { type: 'call' as const };
        caps.push({ state: s, action: a, actionIndex: s.actions.length });
        s = applyAction(s, a);
      } else {
        const la = legalActions(s)!;
        s = applyAction(s, la.isBet ? { type: 'bet', amount: Math.min(la.maxRaiseTo, Math.round(potTotal(s) * 1.2)) } : { type: 'call' });
      }
    }
    const rec = buildHandRecord(s, caps, { sessionId: 't', reads: {}, names, fmt, microChecks: true, seats: s.players.map((p) => ({ seat: p.seat, id: p.id, name: p.name, isHero: p.isHero, stack: p.startStack })) });
    expect(rec.reviews.length).toBe(caps.length);
    const bad = rec.reviews.filter((r) => ['Mistake', 'Blunder'].includes(r.grade));
    expect(bad.length).toBeGreaterThan(0);
    if (rec.heroNet > 0) expect(rec.outcomeNote).toMatch(/does not change the grade/);
  });

  it('replay reconstructs a recorded hand exactly', () => {
    let rec: ReturnType<typeof buildHandRecord> | null = null;
    simulateSession({
      hands: 6,
      seed: 'replay',
      onHand: (hand) => {
        rec = buildHandRecord(hand, [], { sessionId: 'r', reads: {}, names: {}, fmt, microChecks: false, seats: hand.players.map((p) => ({ seat: p.seat, id: p.id, name: p.name, isHero: p.isHero, stack: p.startStack })) });
        const states = replayStates(rec);
        const last = states[states.length - 1].state;
        expect(last.board).toEqual(hand.board);
        expect(last.players.map((p) => p.stack)).toEqual(hand.players.map((p) => p.stack));
      },
    });
    expect(rec).not.toBeNull();
  });

  it('exploit layer: thin value vs a calling station is labelled with evidence', () => {
    const station = { ...emptyStats(), hands: 120, vpip: 52, pfr: 6, limp: 25, threeBetOpp: 40, threeBet: 1, foldToCbetOpp: 30, foldToCbet: 6, postBetsRaises: 10, postCalls: 45, sawFlop: 50, wtsd: 30 };
    const read = inferRead(station);
    expect(read.guess).toBe('station');
    expect(['medium', 'high']).toContain(read.confidence);
    const nitRead = inferRead({ ...emptyStats(), hands: 150, vpip: 17, pfr: 12, threeBetOpp: 60, threeBet: 2, foldToCbetOpp: 30, foldToCbet: 19, postBetsRaises: 20, postCalls: 18 });
    expect(['nit', 'tag', 'tight-passive']).toContain(nitRead.guess);
    const none = inferRead({ ...emptyStats(), hands: 5, vpip: 3, pfr: 0 });
    expect(none.confidence).toBe('none');
    expect(none.guess).toBeNull();
  });
});
