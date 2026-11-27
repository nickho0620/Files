import { useState } from 'react';
import { ARCHETYPES } from '../engine/archetypes';
import { GRADES } from '../engine/coach';
import type { Bucket } from '../engine/report';
import type { HandRecord } from '../engine/review';
import type { SessionSummary } from '../storage/db';
import { GradeBadge } from './DecisionCard';
import { makeFmt, signed } from './format';

interface Props {
  summary: SessionSummary;
  bb: number;
  hands: HandRecord[];
  onReplay: (handId: string) => void;
  onHome: () => void;
}

function BucketTable({ title, data }: { title: string; data: Record<string, Bucket> }) {
  const rows = Object.entries(data).sort((a, b) => b[1].loss - a[1].loss);
  if (!rows.length) return null;
  const max = Math.max(0.01, ...rows.map(([, b]) => b.loss));
  return (
    <div className="bucket">
      <h4>{title}</h4>
      <table>
        <thead>
          <tr>
            <th></th>
            <th>Decisions</th>
            <th>EV lost</th>
            <th>Baseline</th>
            <th>Adaptation</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([k, b]) => (
            <tr key={k}>
              <td>{k}</td>
              <td>{b.n}</td>
              <td>
                <span className="bar" style={{ ['--p' as string]: `${(b.loss / max) * 100}%` }} />
                {b.loss.toFixed(1)}bb
              </td>
              <td>{b.baselineLoss.toFixed(1)}</td>
              <td>{b.adaptationLoss.toFixed(1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ReportScreen({ summary, bb, hands, onReplay, onHome }: Props) {
  const r = summary.report;
  const fmt = makeFmt('both', bb);
  const [tab, setTab] = useState<'overview' | 'leaks' | 'reads'>('overview');
  return (
    <div className="report page">
      <header className="page-head">
        <h2>Session report</h2>
        <button className="btn" onClick={onHome}>
          Home
        </button>
      </header>
      <div className="kpis">
        <div className="kpi">
          <span className="label">Hands</span>
          <span className="value">{r.handsPlayed}</span>
        </div>
        <div className="kpi">
          <span className="label">Net</span>
          <span className={`value ${r.netChips > 0 ? 'pos' : r.netChips < 0 ? 'neg' : ''}`}>{signed(fmt(r.netChips), r.netChips)}</span>
        </div>
        <div className="kpi">
          <span className="label">Buy-ins / top-ups</span>
          <span className="value">
            {r.buyIns} / {r.topUps}
          </span>
          <span className="sub">invested {fmt(r.invested)}</span>
        </div>
        <div className="kpi">
          <span className="label">Avg EV loss / decision</span>
          <span className="value">{r.avgEvLoss.toFixed(2)}bb</span>
          <span className="sub">{r.decisions} decisions · {r.evLossPer100.toFixed(0)}bb per 100</span>
        </div>
        <div className="kpi">
          <span className="label">Read score</span>
          <span className="value">{r.readScorePct === null ? '—' : `${r.readScorePct}%`}</span>
          <span className="sub">{r.tagged ?? 0} of {r.reads.length} opponents tagged</span>
        </div>
      </div>
      <p className="muted small">Results (net chips) and decision quality (EV loss) are tracked separately: you can win while playing badly, and lose while playing well.</p>
      <div className="focus">
        <h3>Focus for next session</h3>
        <p>
          <b>{r.focus.spot === 'none' ? 'Keep building volume' : r.focus.spot}:</b> {r.focus.text}
        </p>
      </div>
      <div className="tabs">
        {(['overview', 'leaks', 'reads'] as const).map((t) => (
          <button key={t} className={`tab${tab === t ? ' on' : ''}`} onClick={() => setTab(t)}>
            {t === 'overview' ? 'Overview' : t === 'leaks' ? 'Leak breakdown' : 'Opponent reads'}
          </button>
        ))}
      </div>
      {tab === 'overview' && (
        <>
          <div className="grade-dist">
            {GRADES.map((g) => (
              <div key={g}>
                <GradeBadge grade={g} /> {r.gradeCounts[g]}
              </div>
            ))}
          </div>
          <p className="small">
            Exploit adjustments made: <b>{r.exploitAdjustments}</b> · deviations without evidence (guesses): <b>{r.guesses}</b> · micro-checks: {r.microAccuracy.correct}/{r.microAccuracy.total} correct
            {r.rangeCheckAvg !== null && <> · average range-check score {r.rangeCheckAvg}/100</>}
          </p>
          <h3>Biggest mistakes</h3>
          {r.biggest.filter((b) => b.review.evLossBB > 0.1).length === 0 && <p className="muted">No significant mistakes. Nice.</p>}
          <ul className="biggest">
            {r.biggest
              .filter((b) => b.review.evLossBB > 0.1)
              .map((b, i) => (
                <li key={i}>
                  <GradeBadge grade={b.review.grade} /> Hand #{b.handNumber} · {b.review.street} · {b.review.heroAction} · −{b.review.evLossBB.toFixed(2)}bb ({b.review.spotType})
                  <button className="btn small" disabled={!hands.some((h) => h.id === b.handId)} onClick={() => onReplay(b.handId)}>
                    Replay
                  </button>
                </li>
              ))}
          </ul>
        </>
      )}
      {tab === 'leaks' && (
        <>
          <div className="leak-split">
            <div>
              <h4>Baseline leaks</h4>
              <p className="muted small">Mistakes against the GTO-inspired baseline.</p>
              {r.baselineLeaks.length ? (
                <ol>
                  {r.baselineLeaks.slice(0, 6).map((l) => (
                    <li key={l.spot}>
                      {l.spot}: −{l.loss.toFixed(1)}bb over {l.n} decisions
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="muted">None found.</p>
              )}
            </div>
            <div>
              <h4>Adaptation leaks</h4>
              <p className="muted small">EV left on the table by not adjusting to clear reads (e.g. not value betting stations thin enough, not bluffing nits, calling maniacs too tight).</p>
              {r.adaptationLeaks.length ? (
                <ol>
                  {r.adaptationLeaks.slice(0, 6).map((l) => (
                    <li key={l.spot}>
                      {l.spot}: −{l.loss.toFixed(1)}bb over {l.n} decisions
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="muted">None found.</p>
              )}
            </div>
          </div>
          <BucketTable title="By spot type" data={r.bySpot} />
          <BucketTable title="By position" data={r.byPosition} />
          <BucketTable title="By street" data={r.byStreet} />
          <BucketTable title="By stack depth" data={r.byDepth} />
        </>
      )}
      {tab === 'reads' && (
        <div className="reads-reveal">
          <p>The hidden archetypes are revealed. Your tags are scored: exact = 1, close neighbour = ½.</p>
          <table>
            <thead>
              <tr>
                <th>Player</th>
                <th>True archetype</th>
                <th>Your read</th>
                <th>Score</th>
              </tr>
            </thead>
            <tbody>
              {r.reads.map((x) => (
                <tr key={x.seat}>
                  <td>{x.name}</td>
                  <td>
                    <b>{ARCHETYPES[x.truth].name}</b>
                    <div className="muted small">{ARCHETYPES[x.truth].description}</div>
                    <div className="small">Exploit: {ARCHETYPES[x.truth].exploit}</div>
                  </td>
                  <td>
                    {x.tag ? ARCHETYPES[x.tag].name : <span className="muted">untagged</span>}
                    {x.note && <div className="muted small">“{x.note}”</div>}
                  </td>
                  <td>{x.score === 1 ? '✓ 1' : x.score === 0.5 ? '½' : '0'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
