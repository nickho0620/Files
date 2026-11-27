import { cardPretty, parseCards } from '../src/engine/cards';
import { analyzeBoard, computeOuts } from '../src/engine/texture';

describe('board texture & outs', () => {
  it('nut flush draw has 9 clean flush outs listed card by card', () => {
    const o = computeOuts(parseCards('AhKh'), parseCards('2h7h9d'));
    const flush = o.outs.filter((x) => x.kind === 'flush');
    expect(flush).toHaveLength(9);
    expect(flush.every((x) => (x.card & 3) === 2)).toBe(true);
    expect(o.flushDraw?.nut).toBe(true);
    expect(o.lines.some((l) => l.includes('flush outs (9)'))).toBe(true);
  });

  it('open-ended straight draw has 8 outs', () => {
    const o = computeOuts(parseCards('9c8d'), parseCards('7h6s2c'));
    const st = o.outs.filter((x) => x.kind === 'straight');
    expect(st).toHaveLength(8);
    expect(o.straightDraw).toBe('open-ended');
  });

  it('gutshot has 4 outs', () => {
    const o = computeOuts(parseCards('9c8d'), parseCards('6h5sKc'));
    expect(o.outs.filter((x) => x.kind === 'straight')).toHaveLength(4);
    expect(o.straightDraw).toBe('gutshot');
  });

  it('combo draw counts each card once (15 outs)', () => {
    const o = computeOuts(parseCards('9h8h'), parseCards('7h6c2h'));
    const strong = o.outs.filter((x) => x.kind === 'flush' || x.kind === 'straight' || x.kind === 'straight flush');
    expect(strong).toHaveLength(15);
    const cards = new Set(strong.map((x) => x.card));
    expect(cards.size).toBe(15);
  });

  it('marks straight outs that complete a flush for someone else as tainted', () => {
    const o = computeOuts(parseCards('9c8d'), parseCards('7h6h2h'));
    const tainted = o.outs.filter((x) => x.kind === 'straight' && x.tainted);
    expect(tainted.map((x) => cardPretty(x.card)).sort()).toEqual(['5♥', 'T♥'].sort());
  });

  it('non-nut flush draw is tainted', () => {
    const o = computeOuts(parseCards('8h7h'), parseCards('2h5hKd'));
    expect(o.flushDraw?.nut).toBe(false);
    expect(o.outs.filter((x) => x.kind === 'flush').every((x) => x.tainted)).toBe(true);
  });

  it('verifies suits on board card by card', () => {
    const t = analyzeBoard(parseCards('Ks9h4d'));
    expect(t.suitLine).toContain('rainbow');
    expect(t.paired).toBe(false);
    const t2 = analyzeBoard(parseCards('Kh9h4h'));
    expect(t2.suitLine).toContain('monotone');
    expect(t2.flushLines[0]).toContain('possible now');
    const t3 = analyzeBoard(parseCards('8s8d3c'));
    expect(t3.paired).toBe(true);
    const t4 = analyzeBoard(parseCards('Js Ts 9d'));
    expect(t4.straightLines[0]).toContain('Straight possible now');
    expect(t4.flushLines.some((l) => l.includes('Two ♠'))).toBe(true);
  });
});
