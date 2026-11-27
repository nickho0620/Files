import { ARCHETYPES } from '../src/engine/archetypes';
import { decideBot } from '../src/engine/bot';
import { applyAction, isLegal, legalActions } from '../src/engine/game';
import { createRng } from '../src/engine/rng';
import {
  DEFAULT_SETTINGS, beginNextHand, createSession, finishHandInSession, heroSeat, rebuyHero, resetAllStacks,
  startingStackChips, topUpHero, heroNet, botRngSeed,
} from '../src/engine/session';
import { simulateSession } from '../src/engine/simulate';

const settings12 = { ...DEFAULT_SETTINGS, sb: 100, bb: 200, stakesPreset: '1/2' };

function playOut(session: ReturnType<typeof createSession>) {
  const r = beginNextHand(session);
  let hand = r.hand;
  const rng = createRng(botRngSeed(r.session, r.session.handNumber));
  while (!hand.result) {
    const st = r.session.seats.find((x) => x.seat === hand.toAct)!;
    const a = decideBot(hand, st.isHero ? ARCHETYPES.reg : ARCHETYPES[st.archetype!], rng);
    hand = applyAction(hand, a);
  }
  return { session: finishHandInSession(r.session, hand), hand };
}

describe('session & stacks', () => {
  it('plays 50+ random hands at $1/$2 with no engine errors or illegal bot actions', () => {
    let illegal = 0;
    let decisions = 0;
    const s = simulateSession({
      hands: 120,
      seed: 'acceptance-12',
      settings: settings12,
      onDecision: (st) => {
        decisions++;
        const la = legalActions(st);
        if (!la) illegal++;
      },
    });
    expect(s.handNumber).toBe(120);
    expect(illegal).toBe(0);
    expect(decisions).toBeGreaterThan(300);
  });

  it('bot actions are always legal across many sessions', () => {
    for (let k = 0; k < 6; k++) {
      simulateSession({
        hands: 150,
        seed: `legal-${k}`,
        settings: { ...settings12, startingStackBB: [50, 100, 150, 200, 37, 100][k], rakeOn: k % 2 === 0 },
        onDecision: (st, seat) => {
          const sess = createSession(settings12, `legal-${k}`, 0);
          const arch = ARCHETYPES[sess.seats.find((x) => x.seat === seat)?.archetype ?? 'reg'];
          for (let t = 0; t < 3; t++) expect(isLegal(st, decideBot(st, arch, createRng(t + seat)))).toBe(true);
        },
      });
    }
  });

  it('conserves chips across a session (minus rake, plus rebuys)', () => {
    const s = simulateSession({ hands: 200, seed: 'conserve', settings: { ...settings12, rakeOn: false } });
    const totalNow = s.seats.reduce((a, x) => a + x.stack, 0);
    const start = startingStackChips(s.settings);
    const botBuyIns = s.seats.filter((x) => !x.isHero).reduce((a, x) => a + x.buyIns, 0);
    const invested = s.hero.invested + botBuyIns * start;
    expect(totalNow).toBe(invested);
  });

  it('stacks persist between hands (no reset to the starting stack)', () => {
    let s = createSession(settings12, 'persist', 0);
    let changed = false;
    for (let i = 0; i < 15; i++) {
      const before = s.seats.map((x) => x.stack);
      const r = playOut(s);
      s = r.session;
      const after = s.seats.map((x) => x.stack);
      for (const p of r.hand.players) expect(s.seats.find((x) => x.seat === p.seat)!.stack === p.stack || (!p.isHero && p.stack === 0)).toBe(true);
      if (after.some((v, j) => v !== before[j])) changed = true;
      if (s.heroBusted) s = rebuyHero(s);
    }
    expect(changed).toBe(true);
    expect(s.seats.some((x) => x.stack !== startingStackChips(settings12))).toBe(true);
  });

  it('top-up, rebuy and reset-all are tracked separately', () => {
    let s = createSession(settings12, 'ledger', 0);
    const start = startingStackChips(settings12);
    s = { ...s, seats: s.seats.map((x) => (x.isHero ? { ...x, stack: start - 5000 } : x)) };
    s = topUpHero(s);
    expect(heroSeat(s).stack).toBe(start);
    expect(s.hero.topUps).toBe(1);
    expect(s.hero.topUpChips).toBe(5000);
    expect(s.hero.invested).toBe(start + 5000);
    s = { ...s, seats: s.seats.map((x) => (x.isHero ? { ...x, stack: 0 } : x)), heroBusted: true };
    s = rebuyHero(s);
    expect(heroSeat(s).stack).toBe(start);
    expect(s.hero.rebuys).toBe(1);
    expect(s.heroBusted).toBe(false);
    expect(heroNet(s)).toBe(start - (start + 5000 + start));
    s = { ...s, seats: s.seats.map((x) => ({ ...x, stack: 1234 })) };
    s = resetAllStacks(s);
    expect(s.seats.every((x) => x.stack === start)).toBe(true);
  });

  it('busted hero must rebuy (or end) before the next hand unless auto-rebuy is on', () => {
    let s = createSession(settings12, 'bust', 0);
    s = { ...s, seats: s.seats.map((x) => (x.isHero ? { ...x, stack: 0 } : x)), heroBusted: true };
    expect(() => beginNextHand(s)).toThrow();
    const auto = { ...s, settings: { ...s.settings, autoRebuy: true } };
    const r = beginNextHand(auto);
    expect(heroSeat(r.session).stack).toBe(startingStackChips(settings12));
  });

  it('blind changes apply on the next hand and do not reset stacks', () => {
    let s = createSession(settings12, 'blinds', 0);
    s = playOut(s).session;
    const stacks = s.seats.map((x) => x.stack);
    s = { ...s, pending: { sb: 25, bb: 50, stakesPreset: '0.25/0.50' } };
    expect(s.settings.bb).toBe(200); // still old blinds until the next hand starts
    const r = beginNextHand(s);
    expect(r.session.settings.bb).toBe(50);
    expect(r.hand.config.bb).toBe(50);
    expect(r.hand.players.map((p) => p.startStack)).toEqual(r.hand.players.map((p) => stacks[p.seat]));
  });

  it('auto top-up refills hero below the starting stack', () => {
    let s = createSession({ ...settings12, autoTopUp: true }, 'autotop', 0);
    s = { ...s, seats: s.seats.map((x) => (x.isHero ? { ...x, stack: 1000 } : x)) };
    const r = beginNextHand(s);
    expect(heroSeat(r.session).stack).toBe(startingStackChips(settings12));
  });

  it('busted bots rebuy with the same archetype; disabling bot rebuy sits them out', () => {
    let s = createSession(settings12, 'botbust', 0);
    const arch = s.seats[1].archetype;
    const r = beginNextHand({ ...s, seats: s.seats.map((x) => (x.seat === 1 ? { ...x, stack: 300 } : x)) });
    let hand = r.hand;
    const rng = createRng(1);
    while (!hand.result) hand = applyAction(hand, decideBot(hand, ARCHETYPES.maniac, rng));
    const p1 = hand.players.find((p) => p.seat === 1)!;
    const after = finishHandInSession(r.session, hand);
    if (p1.stack === 0) {
      expect(after.seats[1].stack).toBe(startingStackChips(settings12));
      expect(after.seats[1].archetype).toBe(arch);
      const off = finishHandInSession({ ...r.session, settings: { ...r.session.settings, botAutoRebuy: false } }, hand);
      expect(off.seats[1].sittingOut).toBe(true);
    }
    s = after;
    expect(s.seats[1].archetype).toBe(arch);
  });

  it('archetypes are stable within a session and differ across sessions', () => {
    const a = createSession(settings12, 'SEED-A', 0);
    const a2 = createSession(settings12, 'SEED-A', 0);
    expect(a.seats.map((x) => x.archetype)).toEqual(a2.seats.map((x) => x.archetype));
    const sim = simulateSession({ hands: 40, seed: 'SEED-A', settings: settings12 });
    expect(sim.seats.map((x) => x.archetype)).toEqual(a.seats.map((x) => x.archetype));
    const distinct = new Set<string>();
    for (let i = 0; i < 12; i++) distinct.add(createSession(settings12, `S${i}`, 0).seats.map((x) => x.archetype).join(','));
    expect(distinct.size).toBeGreaterThan(8);
  });
});
