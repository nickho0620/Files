import { alpha, hitProbability, impliedOddsNeeded, mdf, potOddsRatio, requiredEquity, ruleOf2and4, setMiningRatio, SET_ON_FLOP } from '../src/engine/odds';

describe('pot odds and implied odds', () => {
  it('required equity', () => {
    // villain bets 50 into 100 → pot 150, call 50 → need 50/200 = 25%
    expect(requiredEquity(150, 50)).toBeCloseTo(0.25);
    expect(requiredEquity(200, 100)).toBeCloseTo(1 / 3);
    expect(potOddsRatio(150, 50)).toBeCloseTo(3);
  });
  it('MDF and alpha', () => {
    expect(mdf(100, 50)).toBeCloseTo(2 / 3);
    expect(alpha(100, 100)).toBeCloseTo(0.5);
  });
  it('implied odds needed', () => {
    // pot 100 (incl. bet), call 50, 20% to hit → need W = 0.8*50/0.2 − 100 = 100
    expect(impliedOddsNeeded(100, 50, 0.2)).toBeCloseTo(100);
    // good direct odds → nothing extra needed
    expect(impliedOddsNeeded(300, 10, 0.2)).toBe(0);
    expect(impliedOddsNeeded(100, 50, 0)).toBe(Infinity);
  });
  it('hit probabilities', () => {
    expect(hitProbability(9, 47, 1)).toBeCloseTo(9 / 47);
    expect(hitProbability(9, 47, 2)).toBeCloseTo(1 - (38 / 47) * (37 / 46));
    expect(ruleOf2and4(9, 1)).toBeCloseTo(0.18);
    expect(ruleOf2and4(9, 2)).toBeCloseTo(0.36);
  });
  it('set mining', () => {
    expect(SET_ON_FLOP).toBeCloseTo(0.1176, 3);
    expect(setMiningRatio(200, 10)).toBe(20);
  });
});
