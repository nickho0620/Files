import { parseRange, rangeComboCount, classByLabel, liveCombosOfClass } from '../src/engine/ranges';
import { parseCards } from '../src/engine/cards';
import { topRange, CLASS_PERCENTILE } from '../src/engine/preflop';

describe('range notation', () => {
  it('counts combos', () => {
    expect(rangeComboCount(parseRange('22+'))).toBe(78);
    expect(rangeComboCount(parseRange('AKs'))).toBe(4);
    expect(rangeComboCount(parseRange('AKo'))).toBe(12);
    expect(rangeComboCount(parseRange('AK'))).toBe(16);
    expect(rangeComboCount(parseRange('A2s+'))).toBe(48);
    expect(rangeComboCount(parseRange('T9s-65s'))).toBe(20);
    expect(rangeComboCount(parseRange('77-TT'))).toBe(24);
    expect(rangeComboCount(parseRange('AQo:0.5'))).toBe(6);
  });
  it('top range has the requested size', () => {
    expect(rangeComboCount(topRange(10))).toBeCloseTo(132.6, 1);
    expect(CLASS_PERCENTILE[classByLabel('AA').id]).toBeLessThan(1);
    expect(CLASS_PERCENTILE[classByLabel('72o').id]).toBeGreaterThan(90);
  });
  it('blocker counting removes combos', () => {
    expect(liveCombosOfClass(classByLabel('AKo'), parseCards('As'))).toHaveLength(9);
    expect(liveCombosOfClass(classByLabel('AA'), parseCards('As'))).toHaveLength(3);
    expect(liveCombosOfClass(classByLabel('AKs'), parseCards('AsKs'))).toHaveLength(3);
  });
});
