import { Card, RANK_CHARS, SUIT_SYMBOLS, cardPretty, cardsPretty, makeCard, rankOf } from './cards';
import { DecisionReview } from './coach';
import { HandState, PlayerAction, legalActions, playerAt, potTotal } from './game';
import { impliedOddsNeeded, pct, requiredEquity } from './odds';
import { Rng } from './rng';

export type MicroKind = 'outs' | 'required-equity' | 'implied' | 'set-mining' | 'reverse-implied' | 'bet-size' | 'blockers';

export interface MicroCheck {
  id: string;
  kind: MicroKind;
  title: string;
  context: string;
  prompt: string;
  input: 'number' | 'choice';
  choices?: string[];
  answer: number | string;
  /** absolute tolerance for numeric answers */
  tolerance?: number;
  unit?: string;
  work: string[];
}

export interface MicroInput {
  state: HandState;
  action: PlayerAction;
  review: DecisionReview;
}

function shuffle<T>(arr: T[], rng: Rng): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function pctChoices(correct: number, rng: Rng): string[] {
  const opts = new Set<string>([pct(correct)]);
  const deltas = [-0.12, -0.08, -0.05, 0.05, 0.08, 0.12, 0.17];
  while (opts.size < 4) {
    const v = Math.min(0.9, Math.max(0.05, correct + rng.pick(deltas)));
    opts.add(pct(v));
  }
  return shuffle([...opts], rng);
}

/** Generate up to `max` short questions from the hand the hero just played. */
export function generateMicroChecks(inputs: MicroInput[], bbChips: number, fmt: (c: number) => string, rng: Rng, max = 3): MicroCheck[] {
  const out: MicroCheck[] = [];
  const used = new Set<MicroKind>();
  const add = (m: MicroCheck) => {
    if (out.length < max && !used.has(m.kind)) {
      used.add(m.kind);
      out.push(m);
    }
  };
  const bb = (c: number) => +(c / bbChips).toFixed(1);
  for (const { state: s, review: r } of inputs) {
    const me = playerAt(s, s.toAct!);
    const la = legalActions(s)!;
    const pot = potTotal(s);
    const ctx = `${s.street[0].toUpperCase() + s.street.slice(1)} — you hold ${cardsPretty(me.hole)}${s.board.length ? ` on ${cardsPretty(s.board)}` : ''}; pot ${fmt(pot)}.`;
    const o = r.math.outsReport;
    // 1. outs counting
    if (o && s.board.length >= 3 && s.board.length < 5 && o.outs.some((x) => x.kind !== 'overcard pair')) {
      const counted = o.outs.filter((x) => x.kind !== 'overcard pair');
      add({
        id: `outs-${r.actionIndex}`,
        kind: 'outs',
        title: 'Count your outs',
        context: ctx,
        prompt: 'How many unseen cards improve you to two pair or better (count tainted outs too, ignore one-pair overcard outs)?',
        input: 'number',
        answer: counted.length,
        tolerance: 0,
        unit: 'outs',
        work: [...o.lines.filter((l) => !l.startsWith('overcard pair')), `Counted: ${counted.length} cards — ${counted.map((x) => cardPretty(x.card)).join(' ')}.`],
      });
    }
    // 2. required equity
    if (la.toCall > 0) {
      const req = requiredEquity(pot, la.callAmount);
      add({
        id: `req-${r.actionIndex}`,
        kind: 'required-equity',
        title: 'Required equity',
        context: ctx,
        prompt: `You face ${fmt(la.callAmount)} to call into a pot of ${fmt(pot)} (bet included). What equity do you need to break even?`,
        input: 'choice',
        choices: pctChoices(req, rng),
        answer: pct(req),
        work: [
          `Required equity = call ÷ (pot + call) = ${fmt(la.callAmount)} ÷ (${fmt(pot)} + ${fmt(la.callAmount)}) = ${pct(req, 1)}.`,
          `Pot odds: ${(pot / la.callAmount).toFixed(2)} : 1. Your estimated equity was ${r.math.heroEquity !== null ? pct(r.math.heroEquity, 1) : 'n/a'}.`,
        ],
      });
    }
    // 3. implied odds
    if (la.toCall > 0 && o && o.isDraw && s.board.length < 5) {
      const hit = o.clean / o.unseen || o.outs.length / o.unseen;
      const need = impliedOddsNeeded(pot, la.callAmount, hit);
      const eff = r.math.implied?.effBehind ?? r.math.effStack - la.callAmount;
      add({
        id: `imp-${r.actionIndex}`,
        kind: 'implied',
        title: 'Implied odds',
        context: ctx,
        prompt: `Using only your ${o.clean} clean outs (hit ${pct(hit, 1)} next card), how many big blinds must you win on later streets for this call to break even? (Effective stack behind after calling: ${bb(eff)}bb.)`,
        input: 'number',
        answer: bb(need),
        tolerance: Math.max(1, bb(need) * 0.15),
        unit: 'bb',
        work: [
          `Hit chance next card = clean outs ÷ unseen = ${o.clean} ÷ ${o.unseen} = ${pct(hit, 1)}.`,
          `Break-even: hit × (pot + W) = miss × call → W = (1 − h)·call ÷ h − pot.`,
          `W = (${(1 - hit).toFixed(3)} × ${bb(la.callAmount)}bb) ÷ ${hit.toFixed(3)} − ${bb(pot)}bb = ${bb(need)}bb.`,
          need <= 0 ? 'Direct pot odds already cover the call.' : eff >= need ? `Stack behind (${bb(eff)}bb) covers it — now ask whether this opponent pays off that much when you hit.` : `Only ${bb(eff)}bb behind: implied odds cannot cover it.`,
        ],
      });
    }
    // 4. set mining
    if (s.street === 'preflop' && r.math.setMining && la.toCall > 0) {
      const sm = r.math.setMining;
      add({
        id: `set-${r.actionIndex}`,
        kind: 'set-mining',
        title: 'Set-mining benchmark',
        context: ctx,
        prompt: `Effective stack behind ÷ call = ? Is this deep enough to call just to set-mine (benchmark ≈ ${sm.requirement}x here)?`,
        input: 'choice',
        choices: [`Yes (${sm.ratio.toFixed(0)}x)`, `No (${sm.ratio.toFixed(0)}x)`],
        answer: sm.ratio >= sm.requirement ? `Yes (${sm.ratio.toFixed(0)}x)` : `No (${sm.ratio.toFixed(0)}x)`,
        work: [`${fmt(r.math.effStack - la.callAmount)} behind ÷ ${fmt(la.callAmount)} call = ${sm.ratio.toFixed(1)}x.`, sm.verdict],
      });
    }
    // 5. reverse implied odds
    if (o && o.tainted > 0 && s.board.length < 5) {
      add({
        id: `rio-${r.actionIndex}`,
        kind: 'reverse-implied',
        title: 'Reverse implied odds',
        context: ctx,
        prompt: `Of your ${o.outs.length} outs, how many are tainted — they improve you but can still give an opponent a better hand?`,
        input: 'number',
        answer: o.tainted,
        tolerance: 0,
        unit: 'outs',
        work: o.outs.filter((x) => x.tainted).map((x) => `${cardPretty(x.card)} (${x.kind}): ${x.note}`),
      });
    }
    // 6. bet sizing
    if (la.canRaise && s.street !== 'preflop' && r.options.length >= 3) {
      const raises = r.options.filter((x) => x.key.startsWith('bet') || x.key.startsWith('raise') || x.key === 'allin');
      if (raises.length >= 2) {
        const best = [...raises].sort((a, b) => b.baseline - a.baseline)[0];
        add({
          id: `size-${r.actionIndex}`,
          kind: 'bet-size',
          title: 'Pick the size',
          context: ctx,
          prompt: 'If you bet or raise here, which size did the baseline model rate highest?',
          input: 'choice',
          choices: raises.map((x) => x.label),
          answer: best.label,
          work: raises.map((x) => `${x.label}: ${x.baseline >= 0 ? '+' : ''}${x.baseline.toFixed(2)}bb (est.)`),
        });
      }
    }
    // 7. blocker combos
    const top = me.hole.find((c) => rankOf(c) >= 11);
    if (top !== undefined && s.street !== 'preflop') {
      const other = rankOf(top) === 12 ? 11 : 12; // AK question
      const dead = [...me.hole, ...s.board];
      const aLeft = 4 - dead.filter((c) => rankOf(c) === 12).length;
      const kLeft = 4 - dead.filter((c) => rankOf(c) === 11).length;
      const ans = aLeft * kLeft;
      void other;
      add({
        id: `blk-${r.actionIndex}`,
        kind: 'blockers',
        title: 'Blocker combos',
        context: ctx,
        prompt: 'How many combinations of AK can an opponent still hold?',
        input: 'number',
        answer: ans,
        tolerance: 0,
        unit: 'combos',
        work: [
          'AK has 4 aces × 4 kings = 16 combos with no cards removed.',
          `Aces you can see: ${dead.filter((c) => rankOf(c) === 12).map(cardPretty).join(' ') || 'none'} → ${aLeft} left.`,
          `Kings you can see: ${dead.filter((c) => rankOf(c) === 11).map(cardPretty).join(' ') || 'none'} → ${kLeft} left.`,
          `${aLeft} × ${kLeft} = ${ans} combos. Your ${cardPretty(top)} is a blocker — it is not a kicker unless it plays in your made hand.`,
        ],
      });
    }
  }
  return out;
}

export function checkAnswer(m: MicroCheck, given: string): boolean {
  if (m.input === 'choice') return given === m.answer;
  const v = parseFloat(given);
  if (!Number.isFinite(v)) return false;
  return Math.abs(v - (m.answer as number)) <= (m.tolerance ?? 0) + 1e-9;
}

// ---------------------------------------------------------------------------
// Drill mode: random odds spots (separate from Play mode, which stays random gameplay)
// ---------------------------------------------------------------------------

export function generateDrillSpot(rng: Rng): { hole: Card[]; board: Card[]; pot: number; bet: number } {
  // build a hand with a draw most of the time
  for (let attempt = 0; attempt < 200; attempt++) {
    const deck = Array.from({ length: 52 }, (_, i) => i);
    for (let i = deck.length - 1; i > 0; i--) {
      const j = rng.int(i + 1);
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    const hole = deck.slice(0, 2);
    const board = deck.slice(2, 2 + (rng.chance(0.6) ? 3 : 4));
    const suits = [0, 0, 0, 0];
    for (const c of [...hole, ...board]) suits[c & 3]++;
    const fd = suits.some((n) => n === 4);
    if (fd || rng.chance(0.25)) {
      const pot = 2 * (5 + rng.int(20));
      const bet = Math.max(1, Math.round(pot * rng.pick([0.33, 0.5, 0.66, 0.75, 1])));
      return { hole, board, pot, bet };
    }
  }
  return { hole: [makeCard(12, 3), makeCard(11, 3)], board: [makeCard(2, 3), makeCard(7, 3), makeCard(9, 0)], pot: 20, bet: 10 };
}

export const SUIT_HELP = SUIT_SYMBOLS.join(' ') + ' ' + RANK_CHARS;
