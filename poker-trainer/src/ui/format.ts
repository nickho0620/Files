import type { DisplayMode } from '../engine/session';

export function makeFmt(mode: DisplayMode, bb: number) {
  const bbStr = (c: number) => {
    const v = c / bb;
    const r = Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(1).replace(/\.0$/, '');
    return `${r}bb`;
  };
  const usd = (c: number) => {
    const v = c / 100;
    const neg = v < 0 ? '-' : '';
    const a = Math.abs(v);
    return `${neg}$${a >= 100 ? a.toFixed(0) : a.toFixed(2)}`;
  };
  return (c: number): string => {
    if (mode === 'bb') return bbStr(c);
    if (mode === 'usd') return usd(c);
    return `${usd(c)} (${bbStr(c)})`;
  };
}

/** Compact form for chips on the table. */
export function makeShortFmt(mode: DisplayMode, bb: number) {
  const usd = makeFmt('usd', bb);
  const b = makeFmt('bb', bb);
  return (c: number) => (mode === 'both' ? `${usd(c)} · ${b(c)}` : mode === 'usd' ? usd(c) : b(c));
}

export const signed = (s: string, v: number) => (v > 0 ? `+${s}` : s);
