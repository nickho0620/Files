export type Position = 'UTG' | 'HJ' | 'CO' | 'BTN' | 'SB' | 'BB';

export const POSITION_ORDER: Position[] = ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'];

/** Labels in seat order starting at the button, for n players (2..6). */
export function positionLabels(n: number): Position[] {
  switch (n) {
    case 2:
      return ['BTN', 'BB']; // heads-up: button is also the small blind
    case 3:
      return ['BTN', 'SB', 'BB'];
    case 4:
      return ['BTN', 'SB', 'BB', 'CO'];
    case 5:
      return ['BTN', 'SB', 'BB', 'HJ', 'CO'];
    default:
      return ['BTN', 'SB', 'BB', 'UTG', 'HJ', 'CO'];
  }
}

/** Postflop order index (lower acts first): SB, BB, UTG, HJ, CO, BTN. */
export function postflopOrder(p: Position): number {
  return { SB: 0, BB: 1, UTG: 2, HJ: 3, CO: 4, BTN: 5 }[p];
}

export const POSITION_NAMES: Record<Position, string> = {
  UTG: 'Under the Gun',
  HJ: 'Hijack',
  CO: 'Cutoff',
  BTN: 'Button',
  SB: 'Small Blind',
  BB: 'Big Blind',
};
