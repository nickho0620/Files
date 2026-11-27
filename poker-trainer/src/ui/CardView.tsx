import { Card, RANK_CHARS, SUIT_SYMBOLS, rankOf, suitOf } from '../engine/cards';

const SUIT_CLASS = ['club', 'diamond', 'heart', 'spade'];

export function CardView({ card, hidden, small, dim }: { card?: Card; hidden?: boolean; small?: boolean; dim?: boolean }) {
  if (hidden || card === undefined) return <div className={`card back${small ? ' small' : ''}`} aria-label="face-down card" />;
  const r = RANK_CHARS[rankOf(card)];
  const s = SUIT_SYMBOLS[suitOf(card)];
  return (
    <div className={`card ${SUIT_CLASS[suitOf(card)]}${small ? ' small' : ''}${dim ? ' dim' : ''}`} aria-label={`${r} of ${SUIT_CLASS[suitOf(card)]}s`}>
      <span className="rank">{r === 'T' ? '10' : r}</span>
      <span className="suit">{s}</span>
    </div>
  );
}

export function InlineCards({ cards }: { cards: readonly Card[] }) {
  return (
    <span className="inline-cards">
      {cards.map((c) => (
        <span key={c} className={`ic ${SUIT_CLASS[suitOf(c)]}`}>
          {RANK_CHARS[rankOf(c)]}
          {SUIT_SYMBOLS[suitOf(c)]}
        </span>
      ))}
    </span>
  );
}

/** Render text that contains pretty card strings (e.g. "A♠ K♦") with suit colours. */
export function CardText({ text }: { text: string }) {
  const parts = text.split(/([2-9TJQKA][♣♦♥♠])/g);
  return (
    <>
      {parts.map((p, i) => {
        const m = /^([2-9TJQKA])([♣♦♥♠])$/.exec(p);
        if (!m) return <span key={i}>{p}</span>;
        const cls = SUIT_CLASS[SUIT_SYMBOLS.indexOf(m[2])];
        return (
          <span key={i} className={`ic ${cls}`}>
            {p}
          </span>
        );
      })}
    </>
  );
}
