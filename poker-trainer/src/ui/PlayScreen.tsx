import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ARCHETYPES, ArchetypeId } from '../engine/archetypes';
import { decideBot } from '../engine/bot';
import type { DecisionReview } from '../engine/coach';
import { HandState, PlayerAction, applyAction, legalActions, playerAt } from '../engine/game';
import { classOfCards, combosToClassRange } from '../engine/ranges';
import { Read, inferRead, readJustifiesExploit } from '../engine/reads';
import { DecisionCapture, HandRecord, RangeCheckRecord, buildHandRecord, reviewDecision } from '../engine/review';
import { Rng, createRng, hashSeed } from '../engine/rng';
import {
  SessionState, Settings, beginNextHand, botRngSeed, finishHandInSession, heroNet, heroSeat, rebuyHero, resetAllStacks,
  startingStackChips, topUpHero,
} from '../engine/session';
import { modelVillainRange } from '../engine/villainRange';
import { saveCurrentSession, saveHand, saveSettings } from '../storage/db';
import { ActionBar } from './ActionBar';
import { DecisionCard } from './DecisionCard';
import { HandReview } from './HandReview';
import { HudPanel } from './HudPanel';
import { RangeCheckModal } from './RangeCheckModal';
import { SettingsForm } from './SettingsForm';
import { Table } from './Table';
import { makeFmt, makeShortFmt, signed } from './format';
import type { RangeScore } from '../engine/rangeCheck';

interface Props {
  initial: SessionState;
  onEnd: (s: SessionState) => void;
  onExit: () => void;
}

type Phase = 'between' | 'playing' | 'busted';

interface PendingRangeCheck {
  seat: number;
  name: string;
  label: string;
  context: string;
  model: Float64Array;
  modelName: string;
  street: string;
}

export function PlayScreen({ initial, onEnd, onExit }: Props) {
  const [session, setSession] = useState<SessionState>(initial);
  const [hand, setHand] = useState<HandState | null>(null);
  const [phase, setPhase] = useState<Phase>(initial.heroBusted ? 'busted' : 'between');
  const [record, setRecord] = useState<HandRecord | null>(null);
  const [instant, setInstant] = useState<DecisionReview | null>(null);
  const [hudSeat, setHudSeat] = useState<number | null>(null);
  const [menu, setMenu] = useState(false);
  const [draft, setDraft] = useState<Settings>(initial.settings);
  const [rangeCheck, setRangeCheck] = useState<PendingRangeCheck | null>(null);
  const [thinking, setThinking] = useState<number | null>(null);
  const [sessionDecisions, setSessionDecisions] = useState<{ n: number; loss: number }>({ n: 0, loss: 0 });
  const caps = useRef<DecisionCapture[]>([]);
  const rangeChecks = useRef<RangeCheckRecord[]>([]);
  const rcBudget = useRef(0);
  const botRng = useRef<Rng>(createRng(1));
  const readsRef = useRef<Record<number, Read>>({});

  const st = session.settings;
  const fmt = useMemo(() => makeFmt(st.display, st.bb), [st.display, st.bb]);
  const shortFmt = useMemo(() => makeShortFmt(st.display === 'both' ? 'bb' : st.display, st.bb), [st.display, st.bb]);
  const names = useMemo(() => Object.fromEntries(session.seats.map((x) => [x.seat, x.name])), [session.seats]);
  const hero = heroSeat(session);
  const heroInHand = hand?.players.find((p) => p.isHero);

  const persist = useCallback((s: SessionState) => {
    setSession(s);
    saveCurrentSession(s);
  }, []);

  // ------------------------------------------------------------------ hand lifecycle
  const startHand = useCallback(() => {
    try {
      const r = beginNextHand(session);
      caps.current = [];
      rangeChecks.current = [];
      setInstant(null);
      setRecord(null);
      const reads: Record<number, Read> = {};
      for (const x of r.session.seats) if (!x.isHero) reads[x.seat] = inferRead(x.stats);
      readsRef.current = reads;
      botRng.current = createRng(botRngSeed(r.session, r.session.handNumber));
      const rcRng = createRng(hashSeed(r.hand.config.seed, 'rangecheck'));
      rcBudget.current = r.session.settings.rangeChecks === 'always' ? 2 : r.session.settings.rangeChecks === 'occasional' && rcRng.chance(0.35) ? 1 : 0;
      persist(r.session);
      setDraft(r.session.settings);
      setHand(r.hand);
      setPhase('playing');
    } catch (e) {
      if (heroSeat(session).stack <= 0) setPhase('busted');
      else console.error(e);
    }
  }, [session, persist]);

  const finishHand = useCallback(
    (done: HandState) => {
      const ctxSeats = done.players.map((p) => ({ seat: p.seat, id: p.id, name: p.name, isHero: p.isHero, stack: p.startStack }));
      const rec = buildHandRecord(done, caps.current, {
        sessionId: session.id,
        reads: readsRef.current,
        names,
        fmt,
        microChecks: session.settings.microChecks,
        seats: ctxSeats,
      });
      rec.rangeChecks = rangeChecks.current.slice();
      void saveHand(rec);
      setRecord(rec);
      setSessionDecisions((d) => ({ n: d.n + rec.reviews.length, loss: d.loss + rec.totalEvLoss }));
      const next = finishHandInSession(session, done);
      persist(next);
      setPhase(next.heroBusted ? 'busted' : 'between');
    },
    [session, names, fmt, persist],
  );

  const maybeRangeCheck = useCallback(
    (prev: HandState, next: HandState, actor: number) => {
      if (rcBudget.current <= 0 || next.result) return false;
      const me = next.players.find((p) => p.isHero);
      if (!me || me.folded) return false;
      const a = next.actions[next.actions.length - 1];
      if (!a || a.seat !== actor || (a.type !== 'bet' && a.type !== 'raise')) return false;
      let key = false;
      if (a.street === 'preflop') key = true;
      else if (a.street === 'flop') key = prev.preflopAggressor === actor;
      else if (a.street === 'turn') key = prev.actions.some((x) => x.street === 'flop' && x.seat === actor && (x.type === 'bet' || x.type === 'raise'));
      else if (a.street === 'river') key = true;
      if (!key) return false;
      const read = readsRef.current[actor];
      const arch = read && readJustifiesExploit(read) ? read.model : ARCHETYPES.reg;
      const model = modelVillainRange(next, actor, arch, next.actions.length, me.hole);
      const last = model.snapshots[model.snapshots.length - 1];
      rcBudget.current--;
      setRangeCheck({
        seat: actor,
        name: names[actor],
        label: last.label,
        context: a.street === 'preflop' ? `${names[actor]} is on the ${playerAt(next, actor).position}.` : `${names[actor]} (${playerAt(next, actor).position}) — preflop line: ${model.preflopLabel}.`,
        model: combosToClassRange(model.combos),
        modelName: arch.id === 'reg' ? 'baseline model' : `HUD read model`,
        street: a.street,
      });
      return true;
    },
    [names],
  );

  const afterApply = useCallback(
    (prev: HandState, next: HandState, actor: number) => {
      setHand(next);
      if (next.result) finishHand(next);
      else maybeRangeCheck(prev, next, actor);
    },
    [finishHand, maybeRangeCheck],
  );

  // bots act with variable delays
  useEffect(() => {
    if (phase !== 'playing' || !hand || hand.result || menu || rangeCheck || hudSeat !== null) return;
    const actor = hand.toAct;
    if (actor === null) return;
    const seat = session.seats.find((x) => x.seat === actor);
    if (!seat || seat.isHero) return;
    setThinking(actor);
    const base = 450 + Math.random() * 900;
    const t = window.setTimeout(() => {
      const arch = ARCHETYPES[seat.archetype as ArchetypeId];
      const a = decideBot(hand, arch, botRng.current);
      const next = applyAction(hand, a);
      setThinking(null);
      afterApply(hand, next, actor);
    }, base * session.settings.botSpeed);
    return () => window.clearTimeout(t);
  }, [hand, phase, menu, rangeCheck, hudSeat, session.seats, session.settings.botSpeed, afterApply]);

  const onHeroAction = (a: PlayerAction) => {
    if (!hand || hand.toAct !== hero.seat) return;
    const cap: DecisionCapture = { state: hand, action: a, actionIndex: hand.actions.length };
    if (session.settings.feedback === 'instant') {
      cap.review = reviewDecision(cap, { reads: readsRef.current, names, fmt }, hand.config.seed);
      setInstant(cap.review);
    }
    caps.current.push(cap);
    const next = applyAction(hand, a);
    afterApply(hand, next, hero.seat);
  };

  // keyboard: next hand / menu
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
      if (e.key === 'Escape') {
        setMenu((m) => !m);
        e.preventDefault();
      } else if ((e.key === ' ' || e.key.toLowerCase() === 'n') && phase === 'between' && !menu && !rangeCheck) {
        e.preventDefault();
        startHand();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [phase, menu, rangeCheck, startHand]);

  const sessionOver = st.sessionLength !== null && session.handNumber >= st.sessionLength;
  const la = hand && phase === 'playing' && hand.toAct === hero.seat ? legalActions(hand) : null;
  const net = heroNet(session);
  const start = startingStackChips(st);

  const answerMicro = (id: string, given: string, correct: boolean) => {
    if (!record) return;
    const rec = { ...record, microAnswers: { ...record.microAnswers, [id]: { given, correct } } };
    setRecord(rec);
    void saveHand(rec);
  };

  const finishRangeCheck = (painted: number[], score: RangeScore | null) => {
    if (rangeCheck && score) rangeChecks.current.push({ seat: rangeCheck.seat, name: rangeCheck.name, label: rangeCheck.label, street: rangeCheck.street, score, painted });
    setRangeCheck(null);
  };

  const heroHoleClass = heroInHand && heroInHand.hole.length === 2 ? classOfCards(heroInHand.hole[0], heroInHand.hole[1]).label : '';

  return (
    <div className="play">
      <div className="topbar">
        <button className="btn ghost" onClick={() => setMenu(true)} title="Pause / settings (Esc)">
          ☰ Menu
        </button>
        <div className="session-strip">
          <span>
            Hand {session.handNumber}
            {st.sessionLength ? `/${st.sessionLength}` : ''}
          </span>
          <span>
            {st.stakesPreset === 'custom' ? `${makeFmt('usd', st.bb)(st.sb)}/${makeFmt('usd', st.bb)(st.bb)}` : `$${st.stakesPreset}`}
          </span>
          <span className={net > 0 ? 'pos' : net < 0 ? 'neg' : ''}>Net {signed(fmt(net), net)}</span>
          <span title="Average estimated EV loss per decision">
            EV loss/decision {sessionDecisions.n ? (sessionDecisions.loss / sessionDecisions.n).toFixed(2) : '0.00'}bb
          </span>
          {session.pending && <span className="pending">Stake change pending (next hand)</span>}
        </div>
      </div>

      <div className="play-grid">
        <div className="play-main">
          <Table hand={hand} seats={session.seats} buttonSeat={hand ? hand.config.buttonSeat : session.buttonSeat} fmt={shortFmt} onSeatClick={setHudSeat} thinkingSeat={thinking} />
          {la && hand && <ActionBar hand={hand} la={la} fmt={shortFmt} onAct={onHeroAction} disabled={!!rangeCheck || menu} />}
          {phase === 'playing' && !la && hand && !hand.result && (
            <div className="waiting">{heroInHand?.folded ? `You folded ${heroHoleClass}. Watching the hand…` : 'Waiting for opponents…'}</div>
          )}
          {phase === 'between' && (
            <div className="between">
              {sessionOver ? (
                <>
                  <p>Session length reached ({st.sessionLength} hands).</p>
                  <button className="btn primary" onClick={() => onEnd(session)}>
                    See session report
                  </button>
                  <button className="btn" onClick={() => persist({ ...session, settings: { ...st, sessionLength: null } })}>
                    Keep playing
                  </button>
                </>
              ) : (
                <>
                  <button className="btn primary big" onClick={startHand} autoFocus>
                    {session.handNumber === 0 ? 'Deal first hand' : 'Next hand'} <kbd>Space</kbd>
                  </button>
                  <div className="stack-controls">
                    <button className="btn" disabled={hero.stack >= start} onClick={() => persist(topUpHero(session))} title="Top up to the starting stack">
                      Top up to {fmt(start)}
                    </button>
                    <button className="btn" onClick={() => confirm('Reset every stack (yours too) to the starting stack?') && persist(resetAllStacks(session))}>
                      Reset all stacks
                    </button>
                    <button className="btn ghost" onClick={() => onEnd(session)}>
                      End session
                    </button>
                  </div>
                  <p className="muted small">
                    Your stack: {fmt(hero.stack)} · invested {fmt(session.hero.invested)} ({session.hero.buyIns} buy-in{session.hero.buyIns > 1 ? 's' : ''}, {session.hero.topUps} top-up{session.hero.topUps !== 1 ? 's' : ''}) · net {signed(fmt(net), net)}
                  </p>
                </>
              )}
            </div>
          )}
          {phase === 'busted' && (
            <div className="between busted">
              <p>
                <b>You're out of chips.</b> Rebuy for {fmt(start)} or end the session.
              </p>
              <button className="btn primary" onClick={() => { persist(rebuyHero(session)); setPhase('between'); }}>
                Rebuy {fmt(start)}
              </button>
              <button className="btn" onClick={() => onEnd(session)}>
                End session
              </button>
            </div>
          )}
        </div>

        <aside className="coach">
          {st.feedback === 'instant' && instant && phase === 'playing' && (
            <div className="instant">
              <h4>Instant coach</h4>
              <DecisionCard r={instant} fmt={fmt} defaultOpen />
            </div>
          )}
          {record && <HandReview rec={record} fmt={fmt} onMicroAnswer={answerMicro} compact={st.feedback === 'instant'} />}
          {!record && !(st.feedback === 'instant' && instant) && (
            <div className="coach-empty">
              <h4>Coach</h4>
              <p className="muted">
                {st.feedback === 'post-hand'
                  ? 'Play the hand. When it ends, every decision you made is graded here with the math.'
                  : 'Instant coach is on: each decision is graded as soon as you make it.'}
              </p>
              <p className="muted small">
                Shortcuts: <kbd>F</kbd> fold · <kbd>C</kbd> check/call · <kbd>R</kbd>/<kbd>Enter</kbd> bet/raise · <kbd>1</kbd>–<kbd>5</kbd> sizes · <kbd>6</kbd>/<kbd>A</kbd> all-in · <kbd>↑</kbd>
                <kbd>↓</kbd> adjust · <kbd>Space</kbd> next hand · <kbd>Esc</kbd> menu. Click an opponent to see their HUD and tag a read.
              </p>
            </div>
          )}
        </aside>
      </div>

      {hudSeat !== null && (
        <HudPanel
          seat={session.seats.find((x) => x.seat === hudSeat)!}
          onClose={() => setHudSeat(null)}
          onTag={(tag) => persist({ ...session, seats: session.seats.map((x) => (x.seat === hudSeat ? { ...x, tag } : x)) })}
        />
      )}

      {rangeCheck && (
        <RangeCheckModal name={rangeCheck.name} label={rangeCheck.label} context={rangeCheck.context} model={rangeCheck.model} modelName={rangeCheck.modelName} onDone={finishRangeCheck} />
      )}

      {menu && (
        <div className="modal-backdrop" onClick={() => setMenu(false)}>
          <div className="modal settings-modal" onClick={(e) => e.stopPropagation()}>
            <header>
              <h3>Paused</h3>
              <button className="icon" onClick={() => setMenu(false)} aria-label="close">
                ✕
              </button>
            </header>
            <SettingsForm value={draft} onChange={setDraft} inSession />
            <div className="modal-actions">
              <button className="btn ghost" onClick={() => { setMenu(false); onExit(); }}>
                Leave table (resume later)
              </button>
              <button
                className="btn primary"
                onClick={() => {
                  const blindsChanged = draft.sb !== st.sb || draft.bb !== st.bb || draft.startingStackBB !== st.startingStackBB || draft.rakeOn !== st.rakeOn || draft.rakePercent !== st.rakePercent || draft.rakeCapBB !== st.rakeCapBB;
                  const immediate: Settings = { ...draft, sb: st.sb, bb: st.bb, stakesPreset: st.stakesPreset, startingStackBB: st.startingStackBB, rakeOn: st.rakeOn, rakePercent: st.rakePercent, rakeCapBB: st.rakeCapBB };
                  const pending = blindsChanged ? { sb: draft.sb, bb: draft.bb, stakesPreset: draft.stakesPreset, startingStackBB: draft.startingStackBB, rakeOn: draft.rakeOn, rakePercent: draft.rakePercent, rakeCapBB: draft.rakeCapBB } : session.pending;
                  // apply stake changes right away only if no hand is running
                  const s2 = phase !== 'playing' && blindsChanged ? { ...session, settings: draft, pending: null } : { ...session, settings: immediate, pending };
                  persist(s2);
                  saveSettings(draft);
                  setMenu(false);
                }}
              >
                Apply & resume
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
