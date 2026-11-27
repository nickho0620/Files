import { useState } from 'react';
import type { DecisionReview } from '../engine/coach';
import { pct } from '../engine/odds';
import { CardText } from './CardView';

const GRADE_CLASS: Record<string, string> = {
  Best: 'g-best',
  Good: 'g-good',
  'Slight mistake': 'g-slight',
  Mistake: 'g-mistake',
  Blunder: 'g-blunder',
};

const LAYER_LABEL: Record<string, string> = {
  baseline: 'Baseline',
  exploit: 'Exploit adjustment',
  guess: 'Guessing',
  'missed-exploit': 'Missed exploit',
};

export function GradeBadge({ grade }: { grade: string }) {
  return <span className={`grade ${GRADE_CLASS[grade]}`}>{grade}</span>;
}

export function DecisionCard({ r, fmt, defaultOpen }: { r: DecisionReview; fmt: (c: number) => string; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(!!defaultOpen);
  const m = r.math;
  return (
    <div className={`decision ${GRADE_CLASS[r.grade]}`}>
      <button className="decision-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="street">{r.street}</span>
        <span className="what">{r.heroAction}</span>
        <GradeBadge grade={r.grade} />
        <span className="evloss" title="Estimated EV loss vs the best option">
          {r.evLossBB > 0.004 ? `−${r.evLossBB.toFixed(2)}bb` : '0bb'}
        </span>
        <span className={`layer layer-${r.layer}`}>{LAYER_LABEL[r.layer]}</span>
        <span className="chev">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className="decision-body">
          <p className="situation">
            <CardText text={r.situation} />
          </p>
          <div className="layers">
            <div className="layer-box base">
              <h5>GTO baseline</h5>
              <p>{r.baselineRec}</p>
            </div>
            <div className="layer-box exploit">
              <h5>Exploit layer</h5>
              {r.exploitRec ? (
                <>
                  <p>{r.exploitRec}</p>
                  {r.exploitEvidence.length > 0 && <p className="muted small">Evidence: {r.exploitEvidence.join('; ')}</p>}
                </>
              ) : (
                <p className="muted">No reliable read on this opponent yet — play the baseline.</p>
              )}
            </div>
          </div>
          <ul className="explain">
            {r.explanation.map((e, i) => (
              <li key={i}>
                <CardText text={e} />
              </li>
            ))}
          </ul>
          <details open>
            <summary>The math</summary>
            <div className="math-grid">
              <div>
                <b>Pot</b> {fmt(m.pot)}
              </div>
              {m.toCall > 0 && (
                <div>
                  <b>To call</b> {fmt(m.toCall)}
                </div>
              )}
              {m.potOdds && (
                <div>
                  <b>Pot odds</b> {m.potOdds}
                </div>
              )}
              {m.requiredEquity !== null && (
                <div>
                  <b>Required equity</b> {pct(m.requiredEquity, 1)}
                </div>
              )}
              {m.heroEquity !== null && (
                <div>
                  <b>Your equity</b> {pct(m.heroEquity, 1)}
                  {m.heroEquityExploit !== null && <span className="muted"> (vs read: {pct(m.heroEquityExploit, 1)})</span>}
                </div>
              )}
              <div>
                <b>Effective stack</b> {fmt(m.effStack)}
              </div>
              {m.spr !== null && (
                <div>
                  <b>SPR</b> {m.spr.toFixed(1)}
                </div>
              )}
              {m.mdf !== null && (
                <div>
                  <b>MDF</b> {pct(m.mdf)}
                </div>
              )}
            </div>
            {m.equityMethod && <p className="muted small">Equity method: {m.equityMethod}.</p>}
            {m.chart && <p className="small">{m.chart}</p>}
            {m.alphaLines.map((l, i) => (
              <p key={i} className="small">
                {l}
              </p>
            ))}
            {m.implied && (
              <div className="implied">
                <h5>Implied odds</h5>
                <ul>
                  <li>Immediate pot odds: need {m.requiredEquity !== null ? pct(m.requiredEquity, 1) : '—'}; you hit next card {pct(m.implied.hitNext, 1)}.</li>
                  <li>Payoff needed on later streets to break even: {fmt(m.implied.neededPayoff)}.</li>
                  <li>
                    Effective stack behind after calling: {fmt(m.implied.effBehind)} ({m.implied.coverRatio === Infinity ? '∞' : m.implied.coverRatio.toFixed(1)}× the payoff needed).
                  </li>
                  <li>Will this opponent pay? {m.implied.payoffSource}.</li>
                  <li>{m.implied.verdict}</li>
                  {m.implied.reverse.map((x, i) => (
                    <li key={i} className="warn-text">
                      Reverse implied odds: {x}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {m.setMining && (
              <div className="implied">
                <h5>Set-mining benchmark</h5>
                <p>{m.setMining.verdict}</p>
              </div>
            )}
            {m.texture.length > 0 && (
              <div className="texture">
                <h5>Board, card by card</h5>
                <ul>
                  {m.texture.map((t, i) => (
                    <li key={i}>
                      <CardText text={t} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {m.outs.length > 0 && (
              <div className="outs">
                <h5>Outs, card by card</h5>
                <ul>
                  {m.outs.map((t, i) => (
                    <li key={i}>
                      <CardText text={t} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {m.blockers.length > 0 && (
              <div className="blockers">
                <h5>Blockers & kickers</h5>
                <ul>
                  {m.blockers.map((t, i) => (
                    <li key={i}>
                      <CardText text={t} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </details>
          {r.options.length > 0 && (
            <details>
              <summary>All options (estimated EV in bb)</summary>
              <table className="options">
                <thead>
                  <tr>
                    <th>Option</th>
                    <th>Baseline</th>
                    <th>Vs read</th>
                  </tr>
                </thead>
                <tbody>
                  {r.options.map((o) => (
                    <tr key={o.key} className={o.isHero ? 'hero-opt' : ''}>
                      <td>
                        {o.label}
                        {o.isHero ? ' ← you' : ''}
                      </td>
                      <td>{o.baseline.toFixed(2)}</td>
                      <td>{o.exploit === null ? '—' : o.exploit.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {r.street === 'preflop' && <p className="muted small">Preflop values are relative to the chart's best action (0 = best).</p>}
            </details>
          )}
          {m.quick.length > 0 && (
            <div className="quick-math">
              <h5>At the table (fast version)</h5>
              <ul>
                {m.quick.map((q, i) => (
                  <li key={i}>{q}</li>
                ))}
              </ul>
            </div>
          )}
          <p className={`confidence${r.close ? ' close' : ''}`}>{r.confidenceNote}</p>
        </div>
      )}
    </div>
  );
}
