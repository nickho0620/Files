import { ARCHETYPES, ARCHETYPE_IDS, Archetype, ArchetypeId, NEIGHBOURS } from './archetypes';
import { PlayerStats } from './stats';

/**
 * Stats each archetype actually produces, measured by scripts/calibrate.ts (12k hands each).
 * The read model compares an opponent's HUD to these profiles.
 */
export const EXPECTED_STATS: Record<ArchetypeId, { vpip: number; pfr: number; threeBet: number; foldToCbet: number; af: number; limp: number }> = {
  nit: { vpip: 11.8, pfr: 7.8, threeBet: 3.2, foldToCbet: 61, af: 1.08, limp: 0.4 },
  'tight-passive': { vpip: 15.8, pfr: 4.5, threeBet: 2.0, foldToCbet: 51.9, af: 0.47, limp: 5.3 },
  station: { vpip: 40.9, pfr: 4.9, threeBet: 1.9, foldToCbet: 34.7, af: 0.29, limp: 19.2 },
  tag: { vpip: 21.3, pfr: 14.9, threeBet: 7.0, foldToCbet: 53.9, af: 1.48, limp: 1.1 },
  lag: { vpip: 29.5, pfr: 21.1, threeBet: 11.2, foldToCbet: 51.4, af: 1.84, limp: 1.3 },
  maniac: { vpip: 52.8, pfr: 36.1, threeBet: 21.4, foldToCbet: 45.7, af: 3.05, limp: 2.4 },
  reg: { vpip: 24.0, pfr: 16.8, threeBet: 8.8, foldToCbet: 47.6, af: 1.54, limp: 0.9 },
};

export type ReadConfidence = 'none' | 'low' | 'medium' | 'high';

export interface Read {
  /** most likely archetype given the HUD (null when the sample is too small) */
  guess: ArchetypeId | null;
  probs: Record<ArchetypeId, number>;
  confidence: ReadConfidence;
  /** archetype the coach models this player with for exploit advice */
  model: Archetype;
  evidence: string[];
  hands: number;
}

function binomLogLik(k: number, n: number, pPct: number): number {
  if (n === 0) return 0;
  const p = Math.min(0.97, Math.max(0.015, pPct / 100));
  return k * Math.log(p) + (n - k) * Math.log(1 - p);
}

/** Bayesian-ish read from HUD counts. Uses binomial likelihoods of the counted stats. */
export function inferRead(st: PlayerStats): Read {
  const ll: Record<string, number> = {};
  for (const id of ARCHETYPE_IDS) {
    const e = EXPECTED_STATS[id];
    let l = 0;
    l += binomLogLik(st.vpip, st.hands, e.vpip);
    l += binomLogLik(st.pfr, st.hands, e.pfr);
    l += binomLogLik(st.threeBet, st.threeBetOpp, e.threeBet);
    l += binomLogLik(st.foldToCbet, st.foldToCbetOpp, e.foldToCbet);
    // aggression: share of bets+raises among bets/raises/calls
    const aggShare = (e.af / (1 + e.af)) * 100;
    l += binomLogLik(st.postBetsRaises, st.postBetsRaises + st.postCalls, aggShare);
    ll[id] = l;
  }
  const max = Math.max(...Object.values(ll));
  let z = 0;
  const probs = {} as Record<ArchetypeId, number>;
  for (const id of ARCHETYPE_IDS) {
    probs[id] = Math.exp(ll[id] - max);
    z += probs[id];
  }
  for (const id of ARCHETYPE_IDS) probs[id] /= z;
  const sorted = [...ARCHETYPE_IDS].sort((a, b) => probs[b] - probs[a]);
  const top = sorted[0];
  const n = st.hands;
  let confidence: ReadConfidence = n < 12 ? 'none' : n < 30 ? 'low' : n < 80 ? 'medium' : 'high';
  if (confidence !== 'none' && probs[top] < 0.45) confidence = confidence === 'high' ? 'medium' : 'low';
  const evidence: string[] = [];
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');
  evidence.push(`VPIP ${pct(st.vpip, st.hands)} / PFR ${pct(st.pfr, st.hands)} over ${n} hands`);
  if (st.threeBetOpp >= 5) evidence.push(`3-bet ${pct(st.threeBet, st.threeBetOpp)} (${st.threeBetOpp} chances)`);
  if (st.foldToCbetOpp >= 4) evidence.push(`folds to c-bets ${pct(st.foldToCbet, st.foldToCbetOpp)} (${st.foldToCbetOpp} chances)`);
  if (st.postCalls + st.postBetsRaises >= 6) evidence.push(`postflop aggression factor ${(st.postBetsRaises / Math.max(1, st.postCalls)).toFixed(1)}`);
  const usable = confidence === 'medium' || confidence === 'high' || (confidence === 'low' && probs[top] > 0.6);
  return {
    guess: confidence === 'none' ? null : top,
    probs,
    confidence,
    model: usable ? ARCHETYPES[top] : ARCHETYPES.reg,
    evidence,
    hands: n,
  };
}

/** Whether a read is strong enough to justify deviating from the baseline. */
export function readJustifiesExploit(r: Read): boolean {
  return r.guess !== null && r.guess !== 'reg' && (r.confidence === 'medium' || r.confidence === 'high' || (r.confidence === 'low' && r.probs[r.guess] > 0.6));
}

/** Score a hero tag against the true archetype: 1 exact, 0.5 neighbour, 0 otherwise. */
export function scoreTag(tag: ArchetypeId | null, truth: ArchetypeId): number {
  if (!tag) return 0;
  if (tag === truth) return 1;
  return NEIGHBOURS[truth].includes(tag) ? 0.5 : 0;
}

/** Map free-text tags to an archetype, e.g. "station", "fish", "aggro". */
export function parseTagText(text: string): ArchetypeId | null {
  const t = text.toLowerCase();
  if (/station|fish|calls? (too much|everything)|loose.?passive/.test(t)) return 'station';
  if (/maniac|crazy|spew|psycho/.test(t)) return 'maniac';
  if (/\blag\b|loose.?aggr/.test(t)) return 'lag';
  if (/\btag\b|tight.?aggr/.test(t)) return 'tag';
  if (/\bnit\b|rock|super.?tight/.test(t)) return 'nit';
  if (/tight.?passive|weak.?tight|passive/.test(t)) return 'tight-passive';
  if (/\breg\b|gto|solid|balanced/.test(t)) return 'reg';
  return null;
}
