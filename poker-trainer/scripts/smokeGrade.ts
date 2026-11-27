import { simulateSession } from '../src/engine/simulate';
import { gradeDecision } from '../src/engine/coach';
import { createRng } from '../src/engine/rng';
import { inferRead } from '../src/engine/reads';
import { cardsPretty } from '../src/engine/cards';

let n = 0; let t = Date.now(); let maxT = 0;
const counts: Record<string, number> = {};
simulateSession({ hands: 40, seed: 'smoke1', onDecision: (st, seat) => {
  if (seat !== 0) return;
  // pretend the hero takes a call/check
  const reads: any = {};
  const names: any = {};
  for (const p of st.players) { names[p.seat] = 'P' + p.seat; reads[p.seat] = inferRead({ hands: 60, vpip: 30, pfr: 3, limp: 10, threeBetOpp: 20, threeBet: 0, foldTo3betOpp: 0, foldTo3bet: 0, cbetOpp: 0, cbet: 0, foldToCbetOpp: 10, foldToCbet: 2, postBetsRaises: 3, postCalls: 20, postChecks: 10, sawFlop: 30, wtsd: 15, wonSd: 7 } as any); }
  const t0 = Date.now();
  const action = st.currentBet > st.players.find(p=>p.seat===0)!.streetCommitted ? { type: 'call' as const } : { type: 'check' as const };
  const r = gradeDecision({ state: st, action, actionIndex: st.actions.length, reads, names, fmt: (c) => (c / 200).toFixed(1) + 'bb' }, createRng(n));
  const dt = Date.now() - t0; maxT = Math.max(maxT, dt);
  n++;
  counts[r.grade + '/' + r.layer] = (counts[r.grade + '/' + r.layer] ?? 0) + 1;
  if (n % 9 === 1) {
    console.log('----', cardsPretty(st.players.find(p=>p.seat===0)!.hole), cardsPretty(st.board), r.grade, r.layer, r.evLossBB, r.spotType, dt + 'ms');
    console.log(r.explanation.join('\n'));
    console.log(r.math.quick.join('\n'));
    console.log(r.math.outs.join('\n'));
    console.log(r.options.map(o => `${o.label}: ${o.baseline.toFixed(2)} / ${o.exploit?.toFixed(2)}`).join(' | '));
  }
}});
console.log(n, 'decisions', Date.now() - t, 'ms; max', maxT, counts);
