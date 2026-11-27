import { Card, fullDeck } from './cards';
import { Rng } from './rng';

/** Fisher–Yates shuffle of a fresh 52-card deck. */
export function shuffledDeck(rng: Rng): Card[] {
  const d = fullDeck();
  for (let i = d.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    const t = d[i];
    d[i] = d[j];
    d[j] = t;
  }
  return d;
}
