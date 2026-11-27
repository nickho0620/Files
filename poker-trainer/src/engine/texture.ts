import { Card, RANK_CHARS, SUIT_NAMES, SUIT_SYMBOLS, cardPretty, rankOf, suitOf } from './cards';
import { CATEGORY_NAMES, categoryOf, evaluate, straightHigh } from './evaluator';

export interface BoardTexture {
  suitCounts: number[];
  suitLine: string;
  flushLines: string[];
  paired: boolean;
  pairLine: string;
  straightLines: string[];
  highCard: number;
  /** 0 = very dry … 1 = very wet */
  wetness: number;
  label: string;
  /** card-by-card verification lines */
  lines: string[];
}

function windowsWithRanks(ranks: Set<number>): { lo: number; count: number }[] {
  const out: { lo: number; count: number }[] = [];
  // windows lo..lo+4, with ace-low window represented by lo = -1 (A,2,3,4,5)
  for (let lo = -1; lo <= 8; lo++) {
    let count = 0;
    for (let r = lo; r < lo + 5; r++) {
      const rr = r === -1 ? 12 : r;
      if (ranks.has(rr)) count++;
    }
    out.push({ lo, count });
  }
  return out;
}

const windowLabel = (lo: number) => {
  const rs = [];
  for (let r = lo; r < lo + 5; r++) rs.push(RANK_CHARS[r === -1 ? 12 : r]);
  return rs.join('');
};

export function analyzeBoard(board: readonly Card[]): BoardTexture {
  const suitCounts = [0, 0, 0, 0];
  const rankCounts = new Array(13).fill(0);
  for (const c of board) {
    suitCounts[suitOf(c)]++;
    rankCounts[rankOf(c)]++;
  }
  const lines: string[] = [];
  lines.push(`Board: ${board.map(cardPretty).join(' ')}`);
  const suitParts = suitCounts
    .map((n, s) => (n > 0 ? `${n} ${SUIT_NAMES[s]} (${board.filter((c) => suitOf(c) === s).map(cardPretty).join(' ')})` : ''))
    .filter(Boolean);
  const maxSuit = Math.max(...suitCounts);
  const nSuits = suitCounts.filter((n) => n > 0).length;
  let suitWord: string;
  if (board.length === 0) suitWord = '';
  else if (maxSuit === board.length && board.length >= 3) suitWord = 'monotone';
  else if (maxSuit >= 3) suitWord = `${maxSuit}-flush board`;
  else if (maxSuit === 2) suitWord = nSuits === board.length - 1 ? 'two-tone' : 'double two-tone';
  else suitWord = 'rainbow';
  const suitLine = `Suits on board: ${suitParts.join(', ')} → ${suitWord}.`;
  lines.push(suitLine);
  const flushLines: string[] = [];
  suitCounts.forEach((n, s) => {
    const sym = SUIT_SYMBOLS[s];
    if (n >= 3) flushLines.push(`A ${sym} flush is possible now for anyone holding ${5 - n === 1 ? 'one' : 'two'} ${sym}.`);
    else if (n === 2 && board.length < 5) flushLines.push(`Two ${sym} on board: a player holding two ${sym} has a flush draw and needs one more ${sym}.`);
    else if (n === 1 && board.length === 3) flushLines.push(`One ${sym} on board: backdoor only — needs two more ${sym} (turn and river) with two ${sym} in hand.`);
  });
  if (board.length >= 3 && maxSuit <= 1) flushLines.push('No flush draws: every suit appears at most once (only backdoor flush draws exist).');
  lines.push(...flushLines);
  const pairs = rankCounts.map((n, r) => ({ n, r })).filter((x) => x.n >= 2);
  const paired = pairs.length > 0;
  const pairLine = paired
    ? `Paired board: ${pairs.map((p) => (p.n === 3 ? `trip ${RANK_CHARS[p.r]}s` : p.n === 4 ? `quad ${RANK_CHARS[p.r]}s` : `pair of ${RANK_CHARS[p.r]}s`)).join(', ')} → full houses${pairs.some((p) => p.n >= 3) ? ' and quads' : ''} are possible.`
    : 'Unpaired board: no full house or quads possible yet.';
  lines.push(pairLine);
  const ranks = new Set(board.map(rankOf));
  const wins = windowsWithRanks(ranks);
  const straightLines: string[] = [];
  const madeWins = wins.filter((w) => w.count >= 3);
  if (board.length >= 3) {
    if (madeWins.length) {
      const one = wins.filter((w) => w.count >= 4);
      straightLines.push(`Straight possible now with two hole cards (three board ranks fit inside ${madeWins.map((w) => windowLabel(w.lo)).join(' / ')}).`);
      if (one.length) straightLines.push(`One-card straight possible (four board ranks inside ${one.map((w) => windowLabel(w.lo)).join(' / ')}).`);
    } else {
      straightLines.push('No straight possible yet (no five-rank window holds three board cards).');
    }
    if (board.length < 5) {
      const completing: number[] = [];
      for (let r = 0; r < 13; r++) {
        if (ranks.has(r)) continue;
        const nr = new Set(ranks);
        nr.add(r);
        if (windowsWithRanks(nr).some((w) => w.count >= 3) && !madeWins.length) completing.push(r);
      }
      if (completing.length && !madeWins.length) straightLines.push(`Next card that would make a straight possible: ${completing.map((r) => RANK_CHARS[r]).join(', ')}.`);
    }
  }
  lines.push(...straightLines);
  const sortedRanks = [...ranks].sort((a, b) => b - a);
  const highCard = sortedRanks[0] ?? -1;
  let wet = 0;
  if (maxSuit === 2) wet += 0.25;
  if (maxSuit >= 3) wet += 0.45;
  const bestWin = Math.max(0, ...wins.map((w) => w.count));
  if (bestWin >= 3) wet += 0.35;
  else if (bestWin === 2) wet += 0.15;
  if (paired) wet -= 0.1;
  const wetness = Math.max(0, Math.min(1, wet));
  const label = board.length
    ? `${suitWord}, ${paired ? 'paired' : 'unpaired'}, ${bestWin >= 3 ? 'connected' : bestWin === 2 ? 'semi-connected' : 'disconnected'} (${wetness >= 0.5 ? 'wet' : wetness >= 0.25 ? 'medium' : 'dry'})`
    : 'preflop';
  return { suitCounts, suitLine, flushLines, paired, pairLine, straightLines, highCard, wetness, label, lines };
}

export type OutKind = 'straight flush' | 'quads' | 'full house' | 'flush' | 'straight' | 'set/trips' | 'two pair' | 'overcard pair' | 'pair';

export interface OutCard {
  card: Card;
  kind: OutKind;
  tainted: boolean;
  note?: string;
}

export interface OutsReport {
  currentCategory: number;
  currentName: string;
  outs: OutCard[];
  clean: number;
  tainted: number;
  /** probability of hitting on the next card (any listed out) */
  hitNext: number;
  /** probability of hitting by the river (only meaningful on the flop) */
  hitByRiver: number;
  flushDraw: { suit: number; nut: boolean } | null;
  straightDraw: 'open-ended' | 'gutshot' | 'double gutshot' | null;
  lines: string[];
  unseen: number;
  isDraw: boolean;
}

const KIND_BY_CAT: Record<number, OutKind> = { 8: 'straight flush', 7: 'quads', 6: 'full house', 5: 'flush', 4: 'straight', 3: 'set/trips', 2: 'two pair' };

/**
 * Enumerates every unseen card and lists which ones improve hero, card by card.
 * Improvements must use a hole card (board-only improvements are not outs).
 */
export function computeOuts(hole: readonly Card[], board: readonly Card[]): OutsReport {
  const empty: OutsReport = {
    currentCategory: 0, currentName: '', outs: [], clean: 0, tainted: 0, hitNext: 0, hitByRiver: 0, flushDraw: null, straightDraw: null, lines: [], unseen: 0, isDraw: false,
  };
  if (board.length < 3 || board.length >= 5) {
    if (board.length >= 3) {
      const sc = evaluate([...hole, ...board]);
      empty.currentCategory = categoryOf(sc);
      empty.currentName = CATEGORY_NAMES[empty.currentCategory];
    }
    return empty;
  }
  const cur = evaluate([...hole, ...board]);
  const curCat = categoryOf(cur);
  const boardRanks = board.map(rankOf);
  const boardMax = Math.max(...boardRanks);
  const used = new Set<number>([...hole, ...board]);
  const suitCounts = [0, 0, 0, 0];
  for (const c of board) suitCounts[suitOf(c)]++;
  const outs: OutCard[] = [];
  let unseen = 0;
  for (let c = 0; c < 52; c++) {
    if (used.has(c)) continue;
    unseen++;
    const nb = [...board, c];
    const sc = evaluate([...hole, ...nb]);
    const cat = categoryOf(sc);
    const boardOnlyCat = categoryOf(evaluate(nb));
    let kind: OutKind | null = null;
    if (cat > curCat && cat >= 2 && cat > boardOnlyCat) {
      kind = KIND_BY_CAT[cat] ?? null;
      // two pair made only by pairing the board while hero holds one pair counts as weak — skip
      if (cat === 2 && rankOf(c) !== rankOf(hole[0]) && rankOf(c) !== rankOf(hole[1])) kind = null;
    } else if (curCat === 0 && cat === 1 && (rankOf(c) === rankOf(hole[0]) || rankOf(c) === rankOf(hole[1]))) {
      kind = rankOf(c) > boardMax ? 'overcard pair' : 'pair';
      if (kind === 'pair') kind = null; // under-pairs are rarely good: not counted as outs
    }
    if (!kind) continue;
    let tainted = false;
    let note: string | undefined;
    const pairsBoard = boardRanks.includes(rankOf(c));
    const newSuitCount = suitCounts[suitOf(c)] + 1;
    const heroHasSuit = hole.some((h) => suitOf(h) === suitOf(c));
    if ((kind === 'flush' || kind === 'straight') && pairsBoard) {
      tainted = true;
      note = 'pairs the board (full house possible)';
    }
    if (kind === 'straight' && newSuitCount >= 3 && !heroHasSuit) {
      tainted = true;
      note = `puts ${newSuitCount} ${SUIT_SYMBOLS[suitOf(c)]} on board (flush possible)`;
    }
    if (kind === 'flush') {
      // non-nut flush check: is there a higher unseen card of the suit that a villain could hold?
      const s = suitOf(c);
      const heroTop = Math.max(...hole.filter((h) => suitOf(h) === s).map(rankOf));
      const higherOut = [];
      for (let r = heroTop + 1; r <= 12; r++) {
        const card = (r << 2) | s;
        if (!used.has(card) && card !== c) higherOut.push(r);
      }
      if (higherOut.length > 0 && heroTop < 11) {
        tainted = true;
        note = `non-nut flush (${higherOut.map((r) => RANK_CHARS[r]).join('')} of ${SUIT_SYMBOLS[s]} beat it)`;
      }
    }
    if (kind === 'overcard pair') {
      tainted = true;
      note = 'one pair only — may be dominated or not enough';
    }
    if (kind === 'straight') {
      // low end of a straight: a higher straight possible with this card?
      const nbRanks = new Set(nb.map(rankOf));
      let mask = 0;
      for (const r of nbRanks) mask |= 1 << r;
      const heroHigh = Math.floor((sc % 1048576) / 65536);
      for (let r = 0; r < 13; r++) {
        if (nbRanks.has(r)) continue;
        for (let r2 = 0; r2 < 13; r2++) {
          if (nbRanks.has(r2) || r2 === r) continue;
          const sh = straightHigh(mask | (1 << r) | (1 << r2));
          if (sh > heroHigh) {
            tainted = true;
            note = note ?? 'low end of the straight (a higher straight is possible)';
          }
        }
      }
    }
    outs.push({ card: c, kind, tainted, note });
  }
  const clean = outs.filter((o) => !o.tainted).length;
  const tainted = outs.length - clean;
  const n = outs.length;
  const hitNext = n / unseen;
  const hitByRiver = board.length === 3 ? 1 - ((unseen - n) / unseen) * ((unseen - 1 - n) / (unseen - 1)) : hitNext;
  // draw classification
  let flushDraw: OutsReport['flushDraw'] = null;
  for (let s = 0; s < 4; s++) {
    const inHand = hole.filter((h) => suitOf(h) === s);
    if (inHand.length && suitCounts[s] + inHand.length === 4 && curCat < 5) {
      const top = Math.max(...inHand.map(rankOf));
      let nut = true;
      for (let r = top + 1; r <= 12; r++) if (!used.has((r << 2) | s)) nut = false;
      flushDraw = { suit: s, nut };
    }
  }
  const strOuts = new Set(outs.filter((o) => o.kind === 'straight' || (o.kind === 'flush' && false)).map((o) => rankOf(o.card)));
  const straightRanks = new Set<number>();
  for (let c = 0; c < 52; c++) {
    if (used.has(c)) continue;
    const cat = categoryOf(evaluate([...hole, ...board, c]));
    if (cat === 4 || cat === 8) straightRanks.add(rankOf(c));
  }
  let straightDraw: OutsReport['straightDraw'] = null;
  if (curCat < 4) {
    const k = straightRanks.size;
    if (k >= 2) {
      const sorted = [...straightRanks].sort((a, b) => a - b);
      const spread = sorted[sorted.length - 1] - sorted[0];
      straightDraw = spread === 5 || spread === 4 || (sorted.includes(12) && sorted.includes(3)) ? 'open-ended' : 'double gutshot';
    } else if (k === 1) straightDraw = 'gutshot';
  }
  void strOuts;
  const lines: string[] = [];
  const byKind = new Map<OutKind, OutCard[]>();
  for (const o of outs) {
    if (!byKind.has(o.kind)) byKind.set(o.kind, []);
    byKind.get(o.kind)!.push(o);
  }
  lines.push(`Your hand now: ${CATEGORY_NAMES[curCat].toLowerCase()} (${hole.map(cardPretty).join(' ')} on ${board.map(cardPretty).join(' ')}).`);
  if (!outs.length) lines.push('No cards improve you to a clearly better hand class — you have no real outs.');
  for (const [kind, cs] of byKind) {
    lines.push(
      `${kind} outs (${cs.length}): ${cs.map((o) => cardPretty(o.card) + (o.tainted ? '*' : '')).join(' ')}`,
    );
    const notes = [...new Set(cs.filter((o) => o.note).map((o) => `${cardPretty(o.card)}: ${o.note}`))];
    if (notes.length) lines.push(`  * tainted — ${notes.join('; ')}`);
  }
  if (outs.length) lines.push(`Total: ${n} outs (${clean} clean, ${tainted} tainted) out of ${unseen} unseen cards.`);
  const isDraw = curCat <= 1 && (flushDraw !== null || straightDraw === 'open-ended' || straightDraw === 'double gutshot' || straightDraw === 'gutshot');
  return { currentCategory: curCat, currentName: CATEGORY_NAMES[curCat], outs, clean, tainted, hitNext, hitByRiver, flushDraw, straightDraw, lines, unseen, isDraw };
}
