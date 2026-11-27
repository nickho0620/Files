import { parseCards } from '../src/engine/cards';
import { HandState, SeatInput, applyAction, computePots, legalActions, potTotal, startHand, IllegalActionError } from '../src/engine/game';

const seats = (stacks: number[]): SeatInput[] => stacks.map((s, i) => ({ seat: i, id: `p${i}`, name: `P${i}`, isHero: i === 0, stack: s }));
const cfg = (button = 0, seed = 1) => ({ handNumber: 1, seed, sb: 1, bb: 2, buttonSeat: button, rake: null });
const total = (s: HandState) => s.players.reduce((a, p) => a + p.stack, 0) + potTotal(s);

describe('betting engine', () => {
  it('posts blinds and sets the first actor (6-max)', () => {
    const s = startHand(seats([200, 200, 200, 200, 200, 200]), cfg(0));
    expect(s.players[1].streetCommitted).toBe(1);
    expect(s.players[2].streetCommitted).toBe(2);
    expect(s.toAct).toBe(3);
    expect(s.players.map((p) => p.position)).toEqual(['BTN', 'SB', 'BB', 'UTG', 'HJ', 'CO']);
    expect(s.players.every((p) => p.hole.length === 2)).toBe(true);
  });

  it('heads-up: button posts the small blind and acts first preflop, last postflop', () => {
    let s = startHand(seats([100, 100]), cfg(0));
    expect(s.players[0].streetCommitted).toBe(1);
    expect(s.toAct).toBe(0);
    s = applyAction(s, { type: 'call' });
    expect(s.toAct).toBe(1); // BB option
    s = applyAction(s, { type: 'check' });
    expect(s.street).toBe('flop');
    expect(s.toAct).toBe(1); // BB first postflop
  });

  it('enforces min-raise and gives the BB its option', () => {
    let s = startHand(seats([200, 200, 200]), cfg(0));
    // UTG = BTN in 3-handed (seat 0 acts first)
    const la = legalActions(s)!;
    expect(la.minRaiseTo).toBe(4);
    expect(() => applyAction(s, { type: 'raise', amount: 3 })).toThrow(IllegalActionError);
    s = applyAction(s, { type: 'raise', amount: 6 }); // raise of 4
    s = applyAction(s, { type: 'call' }); // SB
    const bbLa = legalActions(s)!;
    expect(bbLa.minRaiseTo).toBe(10); // 6 + 4
    s = applyAction(s, { type: 'call' });
    expect(s.street).toBe('flop');
    expect(potTotal(s)).toBe(18);
  });

  it('an incomplete all-in raise does not reopen the betting', () => {
    let s = startHand(seats([200, 200, 13]), cfg(0)); // seat2 = BB with short stack
    s = applyAction(s, { type: 'raise', amount: 8 }); // BTN raises to 8 (inc 6)
    s = applyAction(s, { type: 'call' }); // SB calls 8
    // BB all-in to 13: increment 5 < 6 → not a full raise
    s = applyAction(s, { type: 'raise', amount: 13 });
    expect(s.toAct).toBe(0);
    const la = legalActions(s)!;
    expect(la.canRaise).toBe(false);
    expect(la.canCall).toBe(true);
    s = applyAction(s, { type: 'call' });
    const la2 = legalActions(s)!;
    expect(la2.canRaise).toBe(false);
    s = applyAction(s, { type: 'call' });
    expect(s.street).toBe('flop');
  });

  it('a full all-in raise does reopen the betting', () => {
    let s = startHand(seats([200, 200, 30]), cfg(0));
    s = applyAction(s, { type: 'raise', amount: 8 });
    s = applyAction(s, { type: 'call' });
    s = applyAction(s, { type: 'raise', amount: 30 }); // inc 22 ≥ 6
    expect(legalActions(s)!.canRaise).toBe(true);
  });

  it('returns an uncalled bet', () => {
    let s = startHand(seats([200, 200, 200]), cfg(0));
    s = applyAction(s, { type: 'raise', amount: 6 });
    s = applyAction(s, { type: 'fold' });
    s = applyAction(s, { type: 'fold' });
    expect(s.result).not.toBeNull();
    expect(s.players[0].stack).toBe(203); // won the blinds, got the raise back
    expect(s.actions.some((a) => a.type === 'return' && a.added === -4)).toBe(true);
  });

  it('computes side pots correctly', () => {
    const pots = computePots([
      { seat: 0, totalCommitted: 50, folded: false },
      { seat: 1, totalCommitted: 100, folded: false },
      { seat: 2, totalCommitted: 200, folded: false },
      { seat: 3, totalCommitted: 200, folded: true },
    ]);
    expect(pots).toEqual([
      { amount: 200, eligible: [0, 1, 2] },
      { amount: 150, eligible: [1, 2] },
      { amount: 200, eligible: [2] },
    ]);
  });

  it('awards side pots at showdown and conserves chips', () => {
    // three-way all-in with different stacks
    for (let seed = 1; seed <= 200; seed++) {
      let s = startHand(seats([50, 100, 200]), cfg(0, seed));
      const before = 350;
      s = applyAction(s, { type: 'raise', amount: 50 }); // BTN all-in
      s = applyAction(s, { type: 'raise', amount: 100 }); // SB all-in
      s = applyAction(s, { type: 'call' }); // BB calls 100
      expect(s.result).not.toBeNull();
      expect(s.board).toHaveLength(5);
      const after = s.players.reduce((a, p) => a + p.stack, 0);
      expect(after).toBe(before);
      // BB's extra 100 was uncalled and returned
      expect(s.players[2].stack).toBeGreaterThanOrEqual(100);
      const main = s.result!.pots[0];
      expect(main.amount).toBe(150);
      expect(main.eligible.sort()).toEqual([0, 1, 2]);
    }
  });

  it('splits pots with odd chips', () => {
    // craft a seed where board plays: search for a split
    let found = false;
    for (let seed = 1; seed < 3000 && !found; seed++) {
      let s = startHand(seats([101, 101, 101]), cfg(0, seed));
      s = applyAction(s, { type: 'raise', amount: 101 });
      s = applyAction(s, { type: 'call' });
      s = applyAction(s, { type: 'fold' });
      const res = s.result!;
      if (res.pots[0].winners.length === 2) {
        found = true;
        const sum = s.players.reduce((a, p) => a + p.stack, 0);
        expect(sum).toBe(303);
      }
    }
    expect(found).toBe(true);
  });

  it('rake is taken only when a flop is dealt and respects the cap', () => {
    let s = startHand(seats([200, 200, 200]), { ...cfg(0, 7), rake: { percent: 5, cap: 3 } });
    s = applyAction(s, { type: 'raise', amount: 200 });
    s = applyAction(s, { type: 'call' });
    s = applyAction(s, { type: 'call' });
    expect(s.result!.rake).toBe(3);
    expect(s.players.reduce((a, p) => a + p.stack, 0)).toBe(597);
    let t = startHand(seats([200, 200, 200]), { ...cfg(0, 7), rake: { percent: 5, cap: 3 } });
    t = applyAction(t, { type: 'raise', amount: 6 });
    t = applyAction(t, { type: 'fold' });
    t = applyAction(t, { type: 'fold' });
    expect(t.result!.rake).toBe(0);
  });

  it('the deck is reproducible from the seed', () => {
    const a = startHand(seats([200, 200, 200]), cfg(0, 99));
    const b = startHand(seats([200, 200, 200]), cfg(0, 99));
    expect(a.players.map((p) => p.hole)).toEqual(b.players.map((p) => p.hole));
    expect(total(a)).toBe(600);
    void parseCards;
  });
});
