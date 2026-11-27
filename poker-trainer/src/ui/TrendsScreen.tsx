import { useMemo, useState } from 'react';
import type { SessionSummary } from '../storage/db';

interface Props {
  sessions: SessionSummary[];
  onOpen: (id: string) => void;
  onHome: () => void;
}

const SPOTS = ['Preflop opens', 'Vs limpers', 'BB defense', 'Facing opens', '3-bet pots', 'C-betting', 'Facing c-bets', 'Turn barrels', 'River bets', 'River calls', 'Implied-odds calls', 'Other postflop'];

/** EV loss per 100 decisions across sessions — one series at a time, with hover tooltip and a table view. */
export function TrendsScreen({ sessions, onOpen, onHome }: Props) {
  const [spot, setSpot] = useState<string>('all');
  const [hover, setHover] = useState<number | null>(null);
  const sorted = useMemo(() => [...sessions].sort((a, b) => a.endedAt - b.endedAt), [sessions]);
  const points = sorted.map((s, i) => {
    const v = spot === 'all' ? s.trend.evLossPer100 : s.trend.bySpot[spot]?.per100 ?? null;
    const n = spot === 'all' ? s.trend.decisions : s.trend.bySpot[spot]?.n ?? 0;
    return { i, v, n, s };
  });
  const vals = points.filter((p) => p.v !== null).map((p) => p.v as number);
  const W = 640;
  const H = 240;
  const pad = { l: 44, r: 16, t: 16, b: 32 };
  const maxV = Math.max(10, ...vals) * 1.1;
  const x = (i: number) => pad.l + (points.length <= 1 ? (W - pad.l - pad.r) / 2 : (i / (points.length - 1)) * (W - pad.l - pad.r));
  const y = (v: number) => H - pad.b - (v / maxV) * (H - pad.t - pad.b);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * maxV);
  const path = points
    .filter((p) => p.v !== null)
    .map((p, k) => `${k === 0 ? 'M' : 'L'}${x(p.i).toFixed(1)},${y(p.v as number).toFixed(1)}`)
    .join(' ');
  const hp = hover !== null ? points[hover] : null;
  return (
    <div className="trends page">
      <header className="page-head">
        <h2>Progress</h2>
        <button className="btn" onClick={onHome}>
          Home
        </button>
      </header>
      {sessions.length === 0 ? (
        <p className="muted">Finish a session to start tracking trends.</p>
      ) : (
        <>
          <div className="filters">
            <label>
              Spot type{' '}
              <select value={spot} onChange={(e) => setSpot(e.target.value)}>
                <option value="all">All decisions</option>
                {SPOTS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <h3 className="chart-title">EV lost per 100 decisions — {spot === 'all' ? 'all decisions' : spot} (lower is better)</h3>
          <div className="chart">
            <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="EV loss per 100 decisions by session" onMouseLeave={() => setHover(null)}>
              {ticks.map((t) => (
                <g key={t}>
                  <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className="grid" />
                  <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" className="axis">
                    {t.toFixed(0)}
                  </text>
                </g>
              ))}
              <line x1={pad.l} x2={W - pad.r} y1={H - pad.b} y2={H - pad.b} className="baseline" />
              {points.map((p) => (
                <text key={p.i} x={x(p.i)} y={H - 10} textAnchor="middle" className="axis">
                  {points.length > 12 && p.i % Math.ceil(points.length / 12) !== 0 ? '' : `S${p.i + 1}`}
                </text>
              ))}
              {hp && <line x1={x(hp.i)} x2={x(hp.i)} y1={pad.t} y2={H - pad.b} className="crosshair" />}
              <path d={path} className="series" />
              {points.map((p) =>
                p.v === null ? null : (
                  <g key={p.i}>
                    <circle cx={x(p.i)} cy={y(p.v)} r={hover === p.i ? 6 : 4.5} className="marker" />
                    <rect x={x(p.i) - 18} y={pad.t} width={36} height={H - pad.t - pad.b} fill="transparent" onMouseEnter={() => setHover(p.i)} onClick={() => onOpen(p.s.id)} style={{ cursor: 'pointer' }} />
                  </g>
                ),
              )}
            </svg>
            {hp && hp.v !== null && (
              <div className="tooltip" style={{ left: `${(x(hp.i) / W) * 100}%` }}>
                <b>Session {hp.i + 1}</b> · {new Date(hp.s.endedAt).toLocaleDateString()}
                <br />
                {hp.v.toFixed(1)}bb lost / 100 decisions ({hp.n} decisions)
                <br />
                Net {hp.s.trend.netBB >= 0 ? '+' : ''}
                {hp.s.trend.netBB.toFixed(1)}bb
              </div>
            )}
          </div>
          <table className="trend-table">
            <thead>
              <tr>
                <th>Session</th>
                <th>Date</th>
                <th>Hands</th>
                <th>Decisions</th>
                <th>EV lost /100</th>
                <th>Net</th>
                <th>Reads</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.s.id}>
                  <td>S{p.i + 1}</td>
                  <td>{new Date(p.s.endedAt).toLocaleDateString()}</td>
                  <td>{p.s.trend.hands}</td>
                  <td>{p.n}</td>
                  <td>{p.v === null ? '—' : p.v.toFixed(1)}</td>
                  <td>{p.s.trend.netBB.toFixed(1)}bb</td>
                  <td>{p.s.trend.readScorePct === null ? '—' : `${p.s.trend.readScorePct}%`}</td>
                  <td>
                    <button className="btn small" onClick={() => onOpen(p.s.id)}>
                      Report
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
