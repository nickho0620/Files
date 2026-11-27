import { useEffect, useState } from 'react';
import { buildSessionReport, trendPoint } from './engine/report';
import type { HandRecord } from './engine/review';
import { newSeed } from './engine/rng';
import { DEFAULT_SETTINGS, SessionState, Settings, createSession } from './engine/session';
import {
  SessionSummary, loadCurrentSession, loadHands, loadSessionSummaries, loadSettings, saveCurrentSession, saveSessionSummary, saveSettings,
} from './storage/db';
import { DrillScreen } from './ui/DrillScreen';
import { GradeBadge } from './ui/DecisionCard';
import { PlayScreen } from './ui/PlayScreen';
import { ReplayView } from './ui/ReplayView';
import { ReportScreen } from './ui/ReportScreen';
import { SettingsForm } from './ui/SettingsForm';
import { TrendsScreen } from './ui/TrendsScreen';
import { makeFmt, signed } from './ui/format';

type Screen =
  | { name: 'home' }
  | { name: 'setup' }
  | { name: 'play' }
  | { name: 'report'; id: string }
  | { name: 'history' }
  | { name: 'session-hands'; id: string }
  | { name: 'replay'; handId: string; back: Screen }
  | { name: 'trends' }
  | { name: 'drill' };

export default function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'home' });
  const [settings, setSettings] = useState<Settings>(() => ({ ...DEFAULT_SETTINGS, ...(loadSettings() ?? {}) }));
  const [current, setCurrent] = useState<SessionState | null>(() => loadCurrentSession());
  const [summaries, setSummaries] = useState<SessionSummary[]>(() => loadSessionSummaries());
  const [hands, setHands] = useState<HandRecord[]>([]);
  const [seed, setSeed] = useState('');

  const sessionIdForHands = screen.name === 'report' || screen.name === 'session-hands' ? screen.id : null;
  useEffect(() => {
    if (sessionIdForHands) void loadHands(sessionIdForHands).then(setHands);
  }, [sessionIdForHands]);

  const startSession = () => {
    const s = createSession(settings, seed.trim() || newSeed());
    saveSettings(settings);
    saveCurrentSession(s);
    setCurrent(s);
    setScreen({ name: 'play' });
  };

  const endSession = async (s: SessionState) => {
    const ended = { ...s, endedAt: Date.now() };
    const hs = await loadHands(s.id);
    const report = buildSessionReport(ended, hs);
    const summary: SessionSummary = {
      id: s.id,
      seed: s.seed,
      startedAt: s.startedAt,
      endedAt: ended.endedAt!,
      stakes: s.settings.stakesPreset,
      bb: s.settings.bb,
      report,
      trend: trendPoint(ended, report),
      archetypes: s.seats.filter((x) => !x.isHero).map((x) => ({ seat: x.seat, name: x.name, archetype: x.archetype! })),
    };
    saveSessionSummary(summary);
    saveCurrentSession(null);
    setCurrent(null);
    setSummaries(loadSessionSummaries());
    setHands(hs);
    setScreen({ name: 'report', id: s.id });
  };

  const home = () => {
    setCurrent(loadCurrentSession());
    setScreen({ name: 'home' });
  };

  switch (screen.name) {
    case 'play':
      return current ? <PlayScreen key={current.id} initial={current} onEnd={endSession} onExit={home} /> : null;
    case 'setup':
      return (
        <div className="page setup">
          <header className="page-head">
            <h2>New session</h2>
            <button className="btn ghost" onClick={home}>
              Back
            </button>
          </header>
          <p className="muted">
            Six-max No-Limit Hold'em cash game. Five opponents get a hidden playing style for the whole session — read them from the HUD, tag them, and see how
            you did at the end.
          </p>
          <SettingsForm value={settings} onChange={setSettings} />
          <fieldset>
            <legend>Seed (optional)</legend>
            <input value={seed} onChange={(e) => setSeed(e.target.value)} placeholder="random — enter a seed to replay an exact session" />
          </fieldset>
          <div className="row">
            <button className="btn primary big" onClick={startSession}>
              Take a seat
            </button>
          </div>
        </div>
      );
    case 'report': {
      const sm = summaries.find((x) => x.id === screen.id);
      if (!sm) return <div className="page">Report not found. <button onClick={home}>Home</button></div>;
      return <ReportScreen summary={sm} bb={sm.bb ?? 200} hands={hands} onReplay={(handId) => setScreen({ name: 'replay', handId, back: screen })} onHome={home} />;
    }
    case 'replay': {
      const rec = hands.find((h) => h.id === screen.handId);
      return rec ? <ReplayView rec={rec} onBack={() => setScreen(screen.back)} /> : <div className="page">Hand not found.</div>;
    }
    case 'history':
      return (
        <div className="page history">
          <header className="page-head">
            <h2>Hand history</h2>
            <button className="btn" onClick={home}>
              Home
            </button>
          </header>
          {current && (
            <div className="hist-row">
              <div>
                <b>Current session</b> · {current.handNumber} hands · started {new Date(current.startedAt).toLocaleString()}
              </div>
              <button className="btn small" onClick={() => setScreen({ name: 'session-hands', id: current.id })}>
                Hands
              </button>
            </div>
          )}
          {[...summaries].reverse().map((s) => (
            <div key={s.id} className="hist-row">
              <div>
                <b>{new Date(s.endedAt).toLocaleString()}</b> · ${s.stakes} · {s.report.handsPlayed} hands · net {s.report.netBB >= 0 ? '+' : ''}
                {s.report.netBB.toFixed(1)}bb · {s.report.avgEvLoss.toFixed(2)}bb EV loss/decision
              </div>
              <div className="row">
                <button className="btn small" onClick={() => setScreen({ name: 'report', id: s.id })}>
                  Report
                </button>
                <button className="btn small" onClick={() => setScreen({ name: 'session-hands', id: s.id })}>
                  Hands
                </button>
              </div>
            </div>
          ))}
          {!current && summaries.length === 0 && <p className="muted">No sessions yet.</p>}
        </div>
      );
    case 'session-hands':
      return (
        <div className="page history">
          <header className="page-head">
            <h2>Hands</h2>
            <button className="btn" onClick={() => setScreen({ name: 'history' })}>
              Back
            </button>
          </header>
          {hands.length === 0 && <p className="muted">No hands recorded for this session.</p>}
          <table className="hands-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Pos</th>
                <th>Hand</th>
                <th>Net</th>
                <th>Worst grade</th>
                <th>EV lost</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {hands.map((h) => {
                const hero = h.players.find((p) => p.isHero)!;
                const fmt = makeFmt('bb', h.config.bb);
                return (
                  <tr key={h.id}>
                    <td>{h.handNumber}</td>
                    <td>{hero.position}</td>
                    <td className="mono">{hero.hole.map((c) => '23456789TJQKA'[c >> 2] + '♣♦♥♠'[c & 3]).join(' ')}</td>
                    <td className={h.heroNet > 0 ? 'pos' : h.heroNet < 0 ? 'neg' : ''}>{signed(fmt(h.heroNet), h.heroNet)}</td>
                    <td>{h.worstGrade ? <GradeBadge grade={h.worstGrade} /> : '—'}</td>
                    <td>{h.totalEvLoss.toFixed(2)}bb</td>
                    <td>
                      <button className="btn small" onClick={() => setScreen({ name: 'replay', handId: h.id, back: screen })}>
                        Replay
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      );
    case 'trends':
      return <TrendsScreen sessions={summaries} onOpen={(id) => setScreen({ name: 'report', id })} onHome={home} />;
    case 'drill':
      return <DrillScreen onHome={home} />;
    default:
      return (
        <div className="page home">
          <div className="hero-block">
            <h1>GTO Table Trainer</h1>
            <p>
              Learn low-stakes No-Limit Hold'em by playing. Real random hands at a 6-max table, opponents with hidden styles, and a coach that grades each
              decision — first against a GTO-inspired baseline, then against what the evidence says about each opponent.
            </p>
          </div>
          <div className="home-actions">
            {current && (
              <button className="btn primary big" onClick={() => setScreen({ name: 'play' })}>
                Resume session ({current.handNumber} hands)
              </button>
            )}
            <button className={`btn big${current ? '' : ' primary'}`} onClick={() => (current && !confirm('Start a new session? The current one will be abandoned (its hands stay in history).') ? null : setScreen({ name: 'setup' }))}>
              New session
            </button>
            <button className="btn" onClick={() => setScreen({ name: 'history' })}>
              Hand history & reports
            </button>
            <button className="btn" onClick={() => setScreen({ name: 'trends' })}>
              Progress
            </button>
            <button className="btn" onClick={() => setScreen({ name: 'drill' })}>
              Odds drill
            </button>
          </div>
          <p className="muted small">Everything is stored in this browser only. EV figures come from a solver-inspired model, not a solver.</p>
        </div>
      );
  }
}
