import { simulateSession } from '../src/engine/simulate';
import { gradeDecision } from '../src/engine/coach';
import { createRng } from '../src/engine/rng';
import { legalActions } from '../src/engine/game';
import { cardsPretty } from '../src/engine/cards';
let n = 0; const dist: Record<string, number> = {}; let shown = 0;
simulateSession({ hands: 120, seed: 'blund', onDecision: (st, seat) => {
  if (seat !== 0 || st.street === 'preflop') return;
  const la = legalActions(st)!;
  const r0 = createRng(n * 7).next();
  const action = r0 < 0.4 ? (la.canCheck ? { type: 'check' as const } : { type: 'fold' as const }) : la.canCall ? { type: 'call' as const } : { type: 'check' as const };
  const r = gradeDecision({ state: st, action, actionIndex: st.actions.length, reads: {}, names: {}, fmt: (c) => (c / 200).toFixed(1) + 'bb' }, createRng(n++));
  dist[r.grade] = (dist[r.grade] ?? 0) + 1;
  if (r.grade === 'Blunder' && shown++ < 6) {
    const me = st.players.find(p => p.seat === 0)!;
    console.log('---', cardsPretty(me.hole), '|', cardsPretty(st.board), r.heroAction, '-', r.evLossBB, 'eq', r.math.heroEquity?.toFixed(2), 'pot', (r.math.pot/200).toFixed(1));
    console.log(r.options.map(o => `${o.label}: ${o.baseline.toFixed(1)}`).join(' | '));
  }
}});
console.log(dist);
