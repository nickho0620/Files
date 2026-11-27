import { parseCards } from '../src/engine/cards';
import { categoryOf, describeHand, evaluate, HAND_CATEGORY } from '../src/engine/evaluator';

const ev = (s: string) => evaluate(parseCards(s));
const cat = (s: string) => categoryOf(ev(s));

describe('7-card hand evaluator', () => {
  it('classifies every category', () => {
    expect(cat('AsKsQsJsTs2d3c')).toBe(HAND_CATEGORY.STRAIGHT_FLUSH);
    expect(cat('9h9d9s9c2d3c4h')).toBe(HAND_CATEGORY.QUADS);
    expect(cat('KhKdKs2c2d7h8s')).toBe(HAND_CATEGORY.FULL_HOUSE);
    expect(cat('Ah9h5h3h2hKdQc')).toBe(HAND_CATEGORY.FLUSH);
    expect(cat('9d8c7h6s5d2c2h')).toBe(HAND_CATEGORY.STRAIGHT);
    expect(cat('7h7d7s2c4d9hKs')).toBe(HAND_CATEGORY.TRIPS);
    expect(cat('7h7d4s4c2dKhQs')).toBe(HAND_CATEGORY.TWO_PAIR);
    expect(cat('7h7d4s3c2dKhQs')).toBe(HAND_CATEGORY.PAIR);
    expect(cat('Ah9d4s3c2hKhQs')).toBe(HAND_CATEGORY.HIGH_CARD);
  });

  it('handles the wheel and steel wheel', () => {
    expect(cat('As2d3c4h5s9hKd')).toBe(HAND_CATEGORY.STRAIGHT);
    expect(ev('As2d3c4h5s9hKd')).toBeLessThan(ev('2d3c4h5s6s9hKd'));
    expect(cat('As2s3s4s5s9hKd')).toBe(HAND_CATEGORY.STRAIGHT_FLUSH);
    expect(describeHand(parseCards('As2d3c4h5s9hKd'))).toBe('Straight, five high');
  });

  it('picks the best five of seven', () => {
    // flush beats straight when both available
    expect(cat('5h6h7h8h9d2hKc')).toBe(HAND_CATEGORY.FLUSH);
    // two trips make a full house with the higher trips
    expect(describeHand(parseCards('KhKdKs7c7d7hAs'))).toBe('Full house, kings full of sevens');
    // three pairs → best two pair plus best kicker
    expect(ev('AhAd9s9c4d4hKs')).toBeGreaterThan(ev('AhAd9s9c4d4h2s'));
    expect(ev('AhAd9s9c4d4h2s')).toBe(ev('AhAd9s9c2d3h4s'));
  });

  it('compares kickers correctly', () => {
    expect(ev('AhKd7s5c2dQhJs')).toBeGreaterThan(ev('AhQd7s5c2dJhTs'));
    expect(ev('8h8dAs5c2dKh9s')).toBeGreaterThan(ev('8h8dAs5c2dQh9s'));
    // board plays: split
    expect(ev('2c3dAhKhQhJhTh')).toBe(ev('4c5dAhKhQhJhTh'));
    expect(ev('KhKd2s')).toBeGreaterThan(ev('QhQd2s'));
  });

  it('describes hands', () => {
    expect(describeHand(parseCards('AsKsQsJsTs'))).toBe('Royal flush');
    expect(describeHand(parseCards('7h7d4s4c2d'))).toBe('Two pair, sevens and fours');
  });
});
