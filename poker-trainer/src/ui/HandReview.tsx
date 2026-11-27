import { useState } from 'react';
import type { HandRecord } from '../engine/review';
import { classOfCards } from '../engine/ranges';
import { DecisionCard } from './DecisionCard';
import { MicroChecksView } from './MicroChecksView';
import { RangeGrid } from './RangeGrid';
import { signed } from './format';

interface Props {
  rec: HandRecord;
  fmt: (c: number) => string;
  onMicroAnswer?: (id: string, given: string, correct: boolean) => void;
  compact?: boolean;
}

export function HandReview({ rec, fmt, onMicroAnswer, compact }: Props) {
  const [rangeSeat, setRangeSeat] = useState<number | null>(rec.ranges[0]?.seat ?? null);
  const heroHole = rec.players.find((p) => p.isHero)?.hole ?? [];
  const heroClass = heroHole.length === 2 ? classOfCards(heroHole[0], heroHole[1]).id : undefined;
  const selected = rec.ranges.find((r) => r.seat === rangeSeat);
  return (
    <div className="hand-review">
      <div className="review-head">
        <h3>Hand #{rec.handNumber} review</h3>
        <span className={`net ${rec.heroNet > 0 ? 'pos' : rec.heroNet < 0 ? 'neg' : ''}`}>{signed(fmt(rec.heroNet), rec.heroNet)}</span>
      </div>
      {rec.outcomeNote && <p className="outcome-note">{rec.outcomeNote}</p>}
      {rec.reviews.length === 0 ? (
        <p className="muted">No decisions for you this hand (you were not dealt in or everyone folded before you acted).</p>
      ) : (
        <div className="decisions">
          {rec.reviews.map((r, i) => (
            <DecisionCard key={i} r={r} fmt={fmt} defaultOpen={!compact && (i === rec.reviews.findIndex((x) => x.grade !== 'Best' && x.grade !== 'Good') || rec.reviews.length === 1)} />
          ))}
        </div>
      )}
      {rec.rangeChecks.length > 0 && (
        <div className="range-check-results">
          <h4>Your range reads this hand</h4>
          {rec.rangeChecks.map((c, i) => (
            <p key={i}>
              {c.name} — {c.label}: <b>{c.score.score}/100</b> ({c.score.tooWide.length} cells too wide, {c.score.tooNarrow.length} too narrow)
            </p>
          ))}
        </div>
      )}
      {rec.ranges.length > 0 && (
        <div className="range-narrowing">
          <h4>How the ranges narrowed</h4>
          <div className="chips">
            {rec.ranges.map((r) => (
              <button key={r.seat} className={`chip${r.seat === rangeSeat ? ' on' : ''}`} onClick={() => setRangeSeat(r.seat)}>
                {r.name}
              </button>
            ))}
          </div>
          {selected && (
            <>
              <p className="muted small">Model: {selected.modelName}. Darker = more combos of that hand remain.</p>
              <div className="snapshots">
                {selected.snapshots.map((sn, i) => (
                  <div key={i} className="snapshot">
                    <div className="snap-label">
                      {sn.label} <span className="muted">· ~{sn.combos} combos</span>
                    </div>
                    <RangeGrid weights={sn.range} small highlight={heroClass !== undefined ? [] : []} />
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
      {onMicroAnswer && <MicroChecksView checks={rec.microChecks} answers={rec.microAnswers} onAnswer={onMicroAnswer} />}
    </div>
  );
}
