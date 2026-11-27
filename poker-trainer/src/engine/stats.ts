import { HandState } from './game';

export interface PlayerStats {
  hands: number;
  vpip: number;
  pfr: number;
  limp: number;
  threeBetOpp: number;
  threeBet: number;
  foldTo3betOpp: number;
  foldTo3bet: number;
  cbetOpp: number;
  cbet: number;
  foldToCbetOpp: number;
  foldToCbet: number;
  postBetsRaises: number;
  postCalls: number;
  postChecks: number;
  sawFlop: number;
  wtsd: number;
  wonSd: number;
}

export const emptyStats = (): PlayerStats => ({
  hands: 0, vpip: 0, pfr: 0, limp: 0, threeBetOpp: 0, threeBet: 0, foldTo3betOpp: 0, foldTo3bet: 0,
  cbetOpp: 0, cbet: 0, foldToCbetOpp: 0, foldToCbet: 0, postBetsRaises: 0, postCalls: 0, postChecks: 0,
  sawFlop: 0, wtsd: 0, wonSd: 0,
});

export function addStats(a: PlayerStats, b: Partial<PlayerStats>): PlayerStats {
  const out = { ...a };
  for (const k of Object.keys(b) as (keyof PlayerStats)[]) out[k] += b[k] ?? 0;
  return out;
}

/** Stat increments for every player dealt into a finished hand, keyed by seat. */
export function handStatDeltas(s: HandState): Record<number, PlayerStats> {
  const out: Record<number, PlayerStats> = {};
  for (const p of s.players) out[p.seat] = { ...emptyStats(), hands: 1 };
  const pre = s.actions.filter((a) => a.street === 'preflop' && a.type !== 'post-sb' && a.type !== 'post-bb' && a.type !== 'return');
  let level = 0;
  let opener: number | null = null;
  const vp = new Set<number>();
  const pf = new Set<number>();
  const facedOpen = new Set<number>();
  const faced3 = new Set<number>();
  for (const a of pre) {
    const st = out[a.seat];
    if (level === 1 && !facedOpen.has(a.seat) && a.seat !== opener) {
      facedOpen.add(a.seat);
      st.threeBetOpp++;
      if (a.type === 'raise') st.threeBet++;
    }
    if (level === 2 && a.seat === opener && !faced3.has(a.seat)) {
      faced3.add(a.seat);
      st.foldTo3betOpp++;
      if (a.type === 'fold') st.foldTo3bet++;
    }
    if (a.type === 'call' || a.type === 'raise' || a.type === 'bet') vp.add(a.seat);
    if (a.type === 'raise' || a.type === 'bet') {
      pf.add(a.seat);
      level++;
      if (level === 1) opener = a.seat;
    }
    if (a.type === 'call' && level === 0) st.limp++;
  }
  for (const seat of vp) out[seat].vpip = 1;
  for (const seat of pf) out[seat].pfr = 1;
  // postflop
  const foldedPre = new Set(pre.filter((a) => a.type === 'fold').map((a) => a.seat));
  if (s.board.length >= 3) {
    const flopActs = s.actions.filter((a) => a.street === 'flop');
    const anyFlopAction = flopActs.length > 0 || s.runout;
    if (anyFlopAction) for (const p of s.players) if (!foldedPre.has(p.seat)) out[p.seat].sawFlop = 1;
    const pfa = s.preflopAggressor;
    if (pfa !== null && !foldedPre.has(pfa)) {
      // c-bet opportunity: no bet before PFA's first flop action
      let betSeen = false;
      let cbetMade = false;
      const responded = new Set<number>();
      for (const a of flopActs) {
        if (a.seat === pfa && !betSeen && (a.type === 'check' || a.type === 'bet')) {
          out[pfa].cbetOpp++;
          if (a.type === 'bet') {
            out[pfa].cbet++;
            cbetMade = true;
          }
        }
        if (cbetMade && a.seat !== pfa && !responded.has(a.seat) && a.type !== 'return') {
          responded.add(a.seat);
          out[a.seat].foldToCbetOpp++;
          if (a.type === 'fold') out[a.seat].foldToCbet++;
        }
        if (a.type === 'bet' || a.type === 'raise') {
          betSeen = true;
          if (a.seat !== pfa && !cbetMade) break; // someone donked / raised first — not a c-bet line
          if (a.type === 'raise') break;
        }
      }
    }
    for (const a of s.actions) {
      if (a.street === 'preflop' || a.type === 'return') continue;
      if (a.type === 'bet' || a.type === 'raise') out[a.seat].postBetsRaises++;
      else if (a.type === 'call') out[a.seat].postCalls++;
      else if (a.type === 'check') out[a.seat].postChecks++;
    }
  }
  if (s.result?.showdown) {
    for (const seat of s.result.revealed) {
      out[seat].wtsd = 1;
      if (s.result.pots.some((p) => p.winners.includes(seat))) out[seat].wonSd = 1;
    }
  }
  return out;
}

export interface StatView {
  key: string;
  label: string;
  value: number | null; // percentage 0..100 or factor
  sample: number;
  unit: '%' | 'x';
}

const ratio = (n: number, d: number) => (d > 0 ? (n / d) * 100 : null);

export function statViews(st: PlayerStats): StatView[] {
  return [
    { key: 'vpip', label: 'VPIP', value: ratio(st.vpip, st.hands), sample: st.hands, unit: '%' },
    { key: 'pfr', label: 'PFR', value: ratio(st.pfr, st.hands), sample: st.hands, unit: '%' },
    { key: '3b', label: '3-bet', value: ratio(st.threeBet, st.threeBetOpp), sample: st.threeBetOpp, unit: '%' },
    { key: 'f3b', label: 'Fold to 3-bet', value: ratio(st.foldTo3bet, st.foldTo3betOpp), sample: st.foldTo3betOpp, unit: '%' },
    { key: 'cb', label: 'C-bet', value: ratio(st.cbet, st.cbetOpp), sample: st.cbetOpp, unit: '%' },
    { key: 'fcb', label: 'Fold to c-bet', value: ratio(st.foldToCbet, st.foldToCbetOpp), sample: st.foldToCbetOpp, unit: '%' },
    { key: 'af', label: 'Agg. factor', value: st.postCalls > 0 ? st.postBetsRaises / st.postCalls : st.postBetsRaises > 0 ? st.postBetsRaises : null, sample: st.postBetsRaises + st.postCalls, unit: 'x' },
    { key: 'wtsd', label: 'WTSD', value: ratio(st.wtsd, st.sawFlop), sample: st.sawFlop, unit: '%' },
    { key: 'limp', label: 'Limp', value: ratio(st.limp, st.hands), sample: st.hands, unit: '%' },
  ];
}

/** Sample size below which a stat is flagged as unreliable. */
export const SMALL_SAMPLE: Record<string, number> = { vpip: 30, pfr: 30, '3b': 20, f3b: 10, cb: 12, fcb: 12, af: 25, wtsd: 15, limp: 30 };
