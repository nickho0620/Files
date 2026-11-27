// Measures the HUD stats each archetype actually produces (for read inference calibration).
import { ARCHETYPE_IDS } from '../src/engine/archetypes';
import { simulateSession } from '../src/engine/simulate';
import { PlayerStats, addStats, emptyStats } from '../src/engine/stats';
import { createSession, DEFAULT_SETTINGS } from '../src/engine/session';

const agg: Record<string, PlayerStats> = {};
for (const id of ARCHETYPE_IDS) agg[id] = emptyStats();
let t = Date.now();
for (let k = 0; k < 60; k++) {
  const seed = 'cal' + k;
  const s = simulateSession({ hands: 200, seed });
  const s0 = createSession(DEFAULT_SETTINGS, seed, 0);
  for (const seat of s.seats) {
    if (seat.isHero) continue;
    const id = s0.seats.find((x) => x.seat === seat.seat)!.archetype!;
    agg[id] = addStats(agg[id], seat.stats);
  }
}
const r = (a: number, b: number) => (b ? +((a / b) * 100).toFixed(1) : null);
const out: Record<string, unknown> = {};
for (const id of ARCHETYPE_IDS) {
  const s = agg[id];
  out[id] = { n: s.hands, vpip: r(s.vpip, s.hands), pfr: r(s.pfr, s.hands), threeBet: r(s.threeBet, s.threeBetOpp), foldTo3bet: r(s.foldTo3bet, s.foldTo3betOpp), cbet: r(s.cbet, s.cbetOpp), foldToCbet: r(s.foldToCbet, s.foldToCbetOpp), af: +(s.postBetsRaises / Math.max(1, s.postCalls)).toFixed(2), wtsd: r(s.wtsd, s.sawFlop), limp: r(s.limp, s.hands) };
}
console.log(JSON.stringify(out, null, 1));
console.log('ms', Date.now() - t);
