import { useMemo, useState } from 'react';
import { cardsPretty } from '../engine/cards';
import { checkAnswer, generateDrillSpot, MicroCheck } from '../engine/microChecks';
import { impliedOddsNeeded, pct, requiredEquity } from '../engine/odds';
import { createRng, newSeed } from '../engine/rng';
import { computeOuts } from '../engine/texture';
import { CardView, CardText } from './CardView';

/** Optional Drill mode: generated odds spots. Play mode stays fully random gameplay. */
export function DrillScreen({ onHome }: { onHome: () => void }) {
  const [seed, setSeed] = useState(newSeed());
  const [n, setN] = useState(0);
  const [score, setScore] = useState({ right: 0, total: 0 });
  const spot = useMemo(() => generateDrillSpot(createRng(`${seed}-${n}`)), [seed, n]);
  const checks = useMemo<MicroCheck[]>(() => {
    const o = computeOuts(spot.hole, spot.board);
    const potAfterBet = spot.pot + spot.bet;
    const req = requiredEquity(potAfterBet, spot.bet);
    const ctx = `You hold ${cardsPretty(spot.hole)} on ${cardsPretty(spot.board)}. Pot ${spot.pot}bb, villain bets ${spot.bet}bb.`;
    const counted = o.outs.filter((x) => x.kind !== 'overcard pair');
    const hit = o.clean / o.unseen;
    const out: MicroCheck[] = [
      {
        id: 'outs', kind: 'outs', title: 'Count your outs', context: ctx,
        prompt: 'How many unseen cards improve you to two pair or better (tainted outs included, overcard pairs excluded)?',
        input: 'number', answer: counted.length, tolerance: 0, unit: 'outs',
        work: [...o.lines.filter((l) => !l.startsWith('overcard pair')), `Counted: ${counted.length}.`],
      },
      {
        id: 'req', kind: 'required-equity', title: 'Required equity', context: ctx,
        prompt: `What equity do you need to call ${spot.bet}bb?`, input: 'number', answer: Math.round(req * 100), tolerance: 1, unit: '%',
        work: [`Call ÷ (pot + bet + call) = ${spot.bet} ÷ (${potAfterBet} + ${spot.bet}) = ${pct(req, 1)}.`],
      },
    ];
    if (o.clean > 0 && spot.board.length < 5) {
      const need = impliedOddsNeeded(potAfterBet, spot.bet, hit);
      out.push({
        id: 'imp', kind: 'implied', title: 'Implied odds', context: ctx,
        prompt: `Using your ${o.clean} clean outs (one card to come), how many bb must you win later to break even?`, input: 'number',
        answer: +need.toFixed(1), tolerance: Math.max(1, need * 0.15), unit: 'bb',
        work: [`Hit = ${o.clean}/${o.unseen} = ${pct(hit, 1)}.`, `W = (1 − h)·call ÷ h − pot = ${need.toFixed(1)}bb.`],
      });
    }
    return out;
  }, [spot]);
  const [answers, setAnswers] = useState<Record<string, { given: string; correct: boolean }>>({});
  const [vals, setVals] = useState<Record<string, string>>({});
  const next = () => {
    setN(n + 1);
    setAnswers({});
    setVals({});
  };
  return (
    <div className="drill page">
      <header className="page-head">
        <h2>Odds drill</h2>
        <button className="btn" onClick={onHome}>
          Home
        </button>
      </header>
      <p className="muted">Generated spots for practising outs, pot odds and implied odds. Play mode never uses these — it deals real random hands.</p>
      <p>
        Score: {score.right}/{score.total}
      </p>
      <div className="drill-cards">
        <div>
          <div className="muted small">Your hand</div>
          <div className="row">{spot.hole.map((c) => <CardView key={c} card={c} />)}</div>
        </div>
        <div>
          <div className="muted small">Board</div>
          <div className="row">{spot.board.map((c) => <CardView key={c} card={c} />)}</div>
        </div>
        <div>
          <div className="muted small">Pot / bet</div>
          <div className="big">
            {spot.pot}bb / {spot.bet}bb
          </div>
        </div>
      </div>
      {checks.map((m) => {
        const a = answers[m.id];
        return (
          <div key={m.id} className={`micro${a ? (a.correct ? ' right' : ' wrong') : ''}`}>
            <div className="micro-title">{m.title}</div>
            <p>{m.prompt}</p>
            <form
              className="num-answer"
              onSubmit={(e) => {
                e.preventDefault();
                const g = (vals[m.id] ?? '').trim();
                if (!g || a) return;
                const ok = checkAnswer(m, g);
                setAnswers({ ...answers, [m.id]: { given: g, correct: ok } });
                setScore((s) => ({ right: s.right + (ok ? 1 : 0), total: s.total + 1 }));
              }}
            >
              <input inputMode="decimal" value={vals[m.id] ?? ''} disabled={!!a} onChange={(e) => setVals({ ...vals, [m.id]: e.target.value })} placeholder={m.unit} />
              <button disabled={!!a}>Check</button>
            </form>
            {a && (
              <div className="micro-work">
                <b>{a.correct ? '✓ Correct' : `✗ Answer: ${m.answer} ${m.unit ?? ''}`}</b>
                <ul>
                  {m.work.map((w, i) => (
                    <li key={i}>
                      <CardText text={w} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        );
      })}
      <div className="row">
        <button className="btn primary" onClick={next}>
          Next spot
        </button>
        <button className="btn ghost" onClick={() => { setSeed(newSeed()); setN(0); }}>
          New seed
        </button>
      </div>
    </div>
  );
}
