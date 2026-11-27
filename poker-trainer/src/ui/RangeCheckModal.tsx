import { useState } from 'react';
import type { ClassRange } from '../engine/ranges';
import { RangeScore, scoreRange } from '../engine/rangeCheck';
import { RangeGrid } from './RangeGrid';

interface Props {
  name: string;
  label: string;
  context: string;
  model: ClassRange;
  modelName: string;
  onDone: (painted: number[], score: RangeScore | null) => void;
}

export function RangeCheckModal({ name, label, context, model, modelName, onDone }: Props) {
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [score, setScore] = useState<RangeScore | null>(null);
  return (
    <div className="modal-backdrop">
      <div className="modal range-modal" role="dialog" aria-label="Range check">
        <header>
          <h3>Range check: {name}</h3>
        </header>
        <p>
          <b>{label}</b> — {context}
        </p>
        {!score ? (
          <>
            <p className="muted small">Paint every hand you think {name} plays this way (drag to paint). Then compare with the model range.</p>
            <RangeGrid selected={sel} onChange={setSel} />
            <div className="modal-actions">
              <button className="btn ghost" onClick={() => onDone([], null)}>
                Skip
              </button>
              <button className="btn" onClick={() => setSel(new Set())}>
                Clear
              </button>
              <button className="btn primary" disabled={sel.size === 0} onClick={() => setScore(scoreRange(sel, model))}>
                Score my range
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="score-line">
              <span className="big-score">{score.score}</span>/100 · you picked {score.userPct.toFixed(0)}% of hands, the model has ~{score.modelPct.toFixed(0)}%
            </div>
            <p className="small">
              Precision {Math.round(score.precision * 100)}% (how much of your range is really there) · recall {Math.round(score.recall * 100)}% (how much of the real range you found).
            </p>
            <div className="compare">
              <div>
                <h5>Model range ({modelName})</h5>
                <RangeGrid weights={model} small marks={{ wide: new Set(score.tooWide), narrow: new Set(score.tooNarrow) }} />
              </div>
            </div>
            {score.tooWide.length > 0 && <p className="small">Too wide (rarely in this range): {score.tooWide.slice(0, 18).join(', ')}{score.tooWide.length > 18 ? '…' : ''}</p>}
            {score.tooNarrow.length > 0 && <p className="small">Missed (usually in this range): {score.tooNarrow.slice(0, 18).join(', ')}{score.tooNarrow.length > 18 ? '…' : ''}</p>}
            <div className="modal-actions">
              <button className="btn primary" onClick={() => onDone([...sel], score)}>
                Continue the hand
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
