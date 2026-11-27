import { Card, parseCards } from '../src/engine/cards';
import { HandState, SeatInput, startHand } from '../src/engine/game';

/** Start a hand with chosen hole cards and runout (for deterministic coach tests). */
export function riggedHand(stacks: number[], holes: string[], board: string, button = 0, bb = 2): HandState {
  const seats: SeatInput[] = stacks.map((s, i) => ({ seat: i, id: `p${i}`, name: `P${i}`, isHero: i === 0, stack: s }));
  const s = startHand(seats, { handNumber: 1, seed: 1, sb: bb / 2, bb, buttonSeat: button, rake: null });
  const hs = holes.map(parseCards);
  const b = parseCards(board);
  const used = new Set<Card>([...hs.flat(), ...b]);
  const rest = s.deck.filter((c) => !used.has(c));
  const n = s.players.length;
  const deck: Card[] = new Array(52);
  // board positions: base+1,2,3 (flop) base+5 (turn) base+7 (river); burns at base, base+4, base+6
  const base = n * 2;
  const pos = [1, 2, 3, 5, 7];
  for (let i = 0; i < b.length; i++) deck[base + pos[i]] = b[i];
  let k = 0;
  for (let i = 0; i < 52; i++) if (deck[i] === undefined) deck[i] = rest[k++] ?? 0;
  s.deck = deck;
  s.players.forEach((p, i) => (p.hole = hs[i] ?? p.hole));
  return s;
}
