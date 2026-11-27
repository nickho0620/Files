import { useMemo, useState } from 'react';
import { HandRecord, replayStates } from '../engine/review';
import { emptyStats } from '../engine/stats';
import type { SeatState } from '../engine/session';
import { HandReview } from './HandReview';
import { Table } from './Table';
import { makeFmt, makeShortFmt } from './format';

export function ReplayView({ rec, onBack }: { rec: HandRecord; onBack: () => void }) {
  const states = useMemo(() => replayStates(rec), [rec]);
  const [i, setI] = useState(states.length - 1);
  const s = states[i].state;
  const bb = rec.config.bb;
  const fmt = makeFmt('both', bb);
  const shortFmt = makeShortFmt('bb', bb);
  const revealedSeats = new Set(rec.players.filter((p) => p.hole.length === 2).map((p) => p.seat));
  // hide unrevealed opponents' cards during replay
  const hidden = { ...s, players: s.players.map((p) => (revealedSeats.has(p.seat) ? p : { ...p, hole: p.hole })) };
  const seats: SeatState[] = rec.players.map((p) => ({ seat: p.seat, id: `${p.seat}`, name: p.name, isHero: p.isHero, stack: p.startStack, archetype: null, sittingOut: false, stats: emptyStats(), tag: { preset: null, note: '' }, buyIns: 1 }));
  const heroDecisionAt = new Map(rec.reviews.map((r) => [r.actionIndex, r]));
  const current = heroDecisionAt.get(states[Math.min(states.length - 1, i + 1)]?.actionIndex ?? -1);
  return (
    <div className="replay page">
      <header className="page-head">
        <h2>Replay · hand #{rec.handNumber}</h2>
        <button className="btn" onClick={onBack}>
          Back
        </button>
      </header>
      <Table hand={hidden} seats={seats} buttonSeat={rec.config.buttonSeat} fmt={shortFmt} onSeatClick={() => {}} showAllCards={false} />
      <div className="replay-controls">
        <button className="btn" onClick={() => setI(0)} disabled={i === 0}>
          ⏮
        </button>
        <button className="btn" onClick={() => setI(Math.max(0, i - 1))} disabled={i === 0}>
          ◀ Step
        </button>
        <span>
          {i}/{states.length - 1}
        </span>
        <button className="btn" onClick={() => setI(Math.min(states.length - 1, i + 1))} disabled={i === states.length - 1}>
          Step ▶
        </button>
        <button className="btn" onClick={() => setI(states.length - 1)} disabled={i === states.length - 1}>
          ⏭
        </button>
      </div>
      {current && <p className="muted small">Next: your decision ({current.heroAction}) — graded {current.grade}.</p>}
      <HandReview rec={rec} fmt={fmt} />
    </div>
  );
}
