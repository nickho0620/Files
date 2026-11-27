import { useEffect, useMemo, useState } from 'react';
import type { HandState, LegalActions, PlayerAction } from '../engine/game';
import { playerAt, potTotal } from '../engine/game';

interface Props {
  hand: HandState;
  la: LegalActions;
  fmt: (c: number) => string;
  onAct: (a: PlayerAction) => void;
  disabled?: boolean;
}

const QUICK = [
  { key: '1', label: '33%', frac: 0.33 },
  { key: '2', label: '50%', frac: 0.5 },
  { key: '3', label: '75%', frac: 0.75 },
  { key: '4', label: 'Pot', frac: 1 },
  { key: '5', label: '150%', frac: 1.5 },
];

/** Pot-fraction sizing: for a raise, "x% pot" means raise by x% of the pot after calling. */
function sizeTo(hand: HandState, la: LegalActions, frac: number): number {
  const me = playerAt(hand, la.seat);
  const pot = potTotal(hand);
  if (la.isBet) return Math.round(pot * frac);
  const potAfterCall = pot + la.toCall;
  return Math.round(hand.currentBet + potAfterCall * frac + 0 * me.streetCommitted);
}

export function ActionBar({ hand, la, fmt, onAct, disabled }: Props) {
  const bb = hand.config.bb;
  const preflopUnopened = hand.street === 'preflop' && hand.currentBet === bb && !hand.actions.some((a) => a.type === 'raise');
  const defaultTo = useMemo(() => {
    if (!la.canRaise) return la.minRaiseTo;
    if (preflopUnopened) return Math.min(la.maxRaiseTo, Math.max(la.minRaiseTo, Math.round(2.5 * bb + hand.actions.filter((a) => a.type === 'call').length * bb)));
    if (hand.street === 'preflop') return Math.min(la.maxRaiseTo, Math.max(la.minRaiseTo, hand.currentBet * 3));
    return Math.min(la.maxRaiseTo, Math.max(la.minRaiseTo, sizeTo(hand, la, la.isBet ? 0.5 : 0.75)));
  }, [hand, la, bb, preflopUnopened]);
  const [amount, setAmount] = useState(defaultTo);
  useEffect(() => setAmount(defaultTo), [defaultTo]);
  const clamp = (v: number) => Math.min(la.maxRaiseTo, Math.max(la.minRaiseTo, Math.round(v)));
  const step = hand.street === 'preflop' ? Math.max(1, Math.round(bb / 2)) : Math.max(1, Math.round(bb / 2));

  const doRaise = (to = amount) => onAct({ type: la.isBet ? 'bet' : 'raise', amount: clamp(to) });

  useEffect(() => {
    if (disabled) return;
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === 'INPUT' && (t as HTMLInputElement).type !== 'range')) return;
      if (t && t.tagName === 'TEXTAREA') return;
      const k = e.key.toLowerCase();
      if (k === 'f' && la.canFold) onAct({ type: 'fold' });
      else if ((k === 'c' || k === 'k') && la.canCheck) onAct({ type: 'check' });
      else if (k === 'c' && la.canCall) onAct({ type: 'call' });
      else if ((k === 'r' || k === 'enter' || k === 'b') && la.canRaise) doRaise();
      else if (k === 'a' && la.canRaise) doRaise(la.maxRaiseTo);
      else if (la.canRaise && QUICK.some((q) => q.key === k)) setAmount(clamp(sizeTo(hand, la, QUICK.find((q) => q.key === k)!.frac)));
      else if (k === '6' && la.canRaise) setAmount(la.maxRaiseTo);
      else if (k === 'arrowup' && la.canRaise) setAmount((a) => clamp(a + step));
      else if (k === 'arrowdown' && la.canRaise) setAmount((a) => clamp(a - step));
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  const pot = potTotal(hand);
  const pctOfPot = la.isBet ? amount / Math.max(1, pot) : (amount - hand.currentBet) / Math.max(1, pot + la.toCall);
  return (
    <div className={`action-bar${disabled ? ' disabled' : ''}`}>
      {la.canRaise && (
        <div className="sizing">
          <div className="quick">
            {preflopUnopened || hand.street === 'preflop'
              ? (preflopUnopened ? [2.2, 2.5, 3, 4] : [2.5, 3, 3.5, 4]).map((x) => {
                  const limpers = hand.actions.filter((a) => a.type === 'call' && a.street === 'preflop').length;
                  const to = preflopUnopened ? (x + limpers) * bb : hand.currentBet * x;
                  return (
                    <button key={x} disabled={disabled} onClick={() => setAmount(clamp(to))}>
                      {preflopUnopened ? `${x}bb${limpers ? ` +${limpers}` : ''}` : `${x}x`}
                    </button>
                  );
                })
              : QUICK.map((q) => (
                  <button key={q.key} disabled={disabled} onClick={() => setAmount(clamp(sizeTo(hand, la, q.frac)))} title={`Key ${q.key}`}>
                    {q.label}
                  </button>
                ))}
            <button disabled={disabled} onClick={() => setAmount(la.maxRaiseTo)} title="Key 6">
              All-in
            </button>
          </div>
          <div className="slider-row">
            <button className="nudge" disabled={disabled} onClick={() => setAmount((a) => clamp(a - step))} aria-label="smaller">
              −
            </button>
            <input
              type="range"
              min={la.minRaiseTo}
              max={la.maxRaiseTo}
              step={1}
              value={amount}
              disabled={disabled}
              onChange={(e) => setAmount(clamp(Number(e.target.value)))}
              aria-label="bet size"
            />
            <button className="nudge" disabled={disabled} onClick={() => setAmount((a) => clamp(a + step))} aria-label="bigger">
              +
            </button>
            <span className="size-readout">
              {fmt(amount)}
              {hand.street !== 'preflop' && <small> · {Math.round(pctOfPot * 100)}% pot</small>}
            </span>
          </div>
        </div>
      )}
      <div className="buttons">
        {la.canFold && (
          <button className="btn fold" disabled={disabled} onClick={() => onAct({ type: 'fold' })}>
            Fold <kbd>F</kbd>
          </button>
        )}
        {la.canCheck && (
          <button className="btn check" disabled={disabled} onClick={() => onAct({ type: 'check' })}>
            Check <kbd>C</kbd>
          </button>
        )}
        {la.canCall && (
          <button className="btn call" disabled={disabled} onClick={() => onAct({ type: 'call' })}>
            Call {fmt(la.callAmount)} <kbd>C</kbd>
          </button>
        )}
        {la.canRaise && (
          <button className="btn raise" disabled={disabled} onClick={() => doRaise()}>
            {amount >= la.maxRaiseTo ? 'All-in' : la.isBet ? 'Bet' : 'Raise to'} {fmt(amount)} <kbd>R</kbd>
          </button>
        )}
      </div>
    </div>
  );
}
