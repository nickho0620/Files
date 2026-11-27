import { parseCards } from '../src/engine/cards';
import { equityMultiway, equityPerCombo, equityVsRandom } from '../src/engine/equity';
import { classByLabel, classCombos, parseRange, rangeToCombos, rangeComboCount } from '../src/engine/ranges';
import { createRng } from '../src/engine/rng';

const combosOf = (label: string, dead: number[] = []) => rangeToCombos(parseRange(label), dead);

describe('equity', () => {
  it('AA vs KK preflop ≈ 82%', () => {
    const hero = parseCards('AsAh');
    const r = equityMultiway(hero, [], [combosOf('KK', hero)], createRng(1), 20000);
    expect(r.equity).toBeGreaterThan(0.79);
    expect(r.equity).toBeLessThan(0.85);
  });

  it('AKs vs QQ ≈ 46%', () => {
    const hero = parseCards('AsKs');
    const r = equityMultiway(hero, [], [combosOf('QQ', hero)], createRng(2), 20000);
    expect(r.equity).toBeGreaterThan(0.43);
    expect(r.equity).toBeLessThan(0.5);
  });

  it('exact river equity', () => {
    const hero = parseCards('AhKh');
    const board = parseCards('2h7h9hQd3c');
    const v = [{ c1: parseCards('Ts')[0], c2: parseCards('Tc')[0], w: 1, classId: classByLabel('TT').id }];
    const pc = equityPerCombo(hero, board, v, createRng(3));
    expect(pc.exact).toBe(true);
    expect(pc.total).toBe(1);
  });

  it('exact turn enumeration: flush draw vs set', () => {
    const hero = parseCards('AhKh');
    const board = parseCards('2h7h9dQs');
    const v = [{ c1: parseCards('9s')[0], c2: parseCards('9c')[0], w: 1, classId: classByLabel('99').id }];
    const pc = equityPerCombo(hero, board, v, createRng(4));
    // 9 unseen hearts (3 4 5 6 8 9 T J Q). 9h gives villain quads, Qh pairs the board (99 full of queens):
    // hero wins on exactly 7 of 44 rivers.
    expect(pc.exact).toBe(true);
    expect(pc.total).toBeCloseTo(7 / 44, 5);
  });

  it('weighted range sampling uses weights', () => {
    const hero = parseCards('QsQh');
    const range = parseRange('AA, 22:0.0001');
    expect(rangeComboCount(range)).toBeCloseTo(6.0006, 3);
    const r = equityMultiway(hero, [], [rangeToCombos(range, hero)], createRng(5), 5000);
    expect(r.equity).toBeLessThan(0.25);
  });

  it('equity vs random hand for AA ≈ 85%', () => {
    const e = equityVsRandom(parseCards('AcAd'), [], 1, createRng(6), 20000);
    expect(e).toBeGreaterThan(0.83);
    expect(e).toBeLessThan(0.87);
  });

  it('class combos', () => {
    expect(classCombos(classByLabel('AKs'))).toHaveLength(4);
    expect(classCombos(classByLabel('AKo'))).toHaveLength(12);
    expect(classCombos(classByLabel('77'))).toHaveLength(6);
  });
});
