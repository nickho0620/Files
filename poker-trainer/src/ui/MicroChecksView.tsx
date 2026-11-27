import { useState } from 'react';
import { MicroCheck, checkAnswer } from '../engine/microChecks';
import { CardText } from './CardView';

interface Props {
  checks: MicroCheck[];
  answers: Record<string, { given: string; correct: boolean }>;
  onAnswer: (id: string, given: string, correct: boolean) => void;
}

export function MicroChecksView({ checks, answers, onAnswer }: Props) {
  if (!checks.length) return null;
  return (
    <div className="micro-checks">
      <h4>Odds micro-checks from this hand</h4>
      {checks.map((m) => (
        <MicroItem key={m.id} m={m} ans={answers[m.id]} onAnswer={onAnswer} />
      ))}
    </div>
  );
}

function MicroItem({ m, ans, onAnswer }: { m: MicroCheck; ans?: { given: string; correct: boolean }; onAnswer: Props['onAnswer'] }) {
  const [val, setVal] = useState('');
  const submit = (given: string) => {
    if (ans) return;
    onAnswer(m.id, given, checkAnswer(m, given));
  };
  return (
    <div className={`micro${ans ? (ans.correct ? ' right' : ' wrong') : ''}`}>
      <div className="micro-title">{m.title}</div>
      <p className="small muted">
        <CardText text={m.context} />
      </p>
      <p>{m.prompt}</p>
      {m.input === 'choice' ? (
        <div className="chips">
          {m.choices!.map((c) => (
            <button key={c} className={`chip${ans?.given === c ? ' on' : ''}${ans && c === m.answer ? ' correct' : ''}`} disabled={!!ans} onClick={() => submit(c)}>
              {c}
            </button>
          ))}
        </div>
      ) : (
        <form
          className="num-answer"
          onSubmit={(e) => {
            e.preventDefault();
            if (val.trim()) submit(val.trim());
          }}
        >
          <input inputMode="decimal" value={ans ? ans.given : val} disabled={!!ans} onChange={(e) => setVal(e.target.value)} placeholder={m.unit ?? 'answer'} />
          <button disabled={!!ans || !val.trim()}>Check</button>
        </form>
      )}
      {ans && (
        <div className="micro-work">
          <b>{ans.correct ? '✓ Correct' : `✗ Answer: ${m.answer}${m.unit && m.input === 'number' ? ' ' + m.unit : ''}`}</b>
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
}
