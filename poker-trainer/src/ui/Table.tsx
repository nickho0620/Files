import type { HandState } from '../engine/game';
import { potTotal } from '../engine/game';
import type { SeatState } from '../engine/session';
import { statViews, SMALL_SAMPLE } from '../engine/stats';
import { CardView } from './CardView';

interface Props {
  hand: HandState | null;
  seats: SeatState[];
  buttonSeat: number;
  fmt: (c: number) => string;
  onSeatClick: (seat: number) => void;
  showAllCards?: boolean;
  thinkingSeat?: number | null;
}

const SEAT_SLOTS = ['s-bottom', 's-bl', 's-tl', 's-top', 's-tr', 's-br'];

function lastActionLabel(hand: HandState, seat: number, fmt: (c: number) => string): string | null {
  const acts = hand.actions.filter((a) => a.seat === seat && a.type !== 'return');
  const a = acts[acts.length - 1];
  if (!a) return null;
  if (a.street !== hand.street && hand.street !== 'showdown' && a.type !== 'fold') return null;
  switch (a.type) {
    case 'post-sb':
      return 'SB';
    case 'post-bb':
      return 'BB';
    case 'fold':
      return 'Fold';
    case 'check':
      return 'Check';
    case 'call':
      return a.allIn ? 'Call (all-in)' : 'Call';
    case 'bet':
      return a.allIn ? 'All-in' : `Bet ${fmt(a.toTotal)}`;
    case 'raise':
      return a.allIn ? 'All-in' : `Raise ${fmt(a.toTotal)}`;
    default:
      return null;
  }
}

export function Table({ hand, seats, buttonSeat, fmt, onSeatClick, showAllCards, thinkingSeat }: Props) {
  const pot = hand ? potTotal(hand) : 0;
  const streetBets = hand ? hand.players.reduce((a, p) => a + p.streetCommitted, 0) : 0;
  const winners = new Set(hand?.result?.pots.flatMap((p) => p.winners) ?? []);
  const revealed = new Set(hand?.result?.revealed ?? []);
  return (
    <div className="table-wrap">
      <div className="felt">
        <div className="center">
          <div className="board">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="board-slot">
                {hand && hand.board[i] !== undefined ? <CardView card={hand.board[i]} /> : <div className="card placeholder" />}
              </div>
            ))}
          </div>
          {hand && (
            <div className="pot">
              Pot {fmt(hand.result ? hand.result.pots.reduce((a, p) => a + p.amount, 0) + hand.result.rake : pot)}
              {!hand.result && streetBets > 0 && pot - streetBets > 0 && <span className="pot-total"> · {fmt(pot - streetBets)} in the middle</span>}
              {hand.result && hand.result.rake > 0 && <span className="pot-total"> · rake {fmt(hand.result.rake)}</span>}
            </div>
          )}
          {hand?.result && (
            <div className="result-line">
              {hand.result.pots.map((p, i) => (
                <div key={i}>
                  {hand.result!.pots.length > 1 ? (i === 0 ? 'Main pot' : `Side pot ${i}`) : 'Pot'} {fmt(p.amount)} →{' '}
                  {p.winners.map((w) => seats.find((s) => s.seat === w)?.name).join(' & ')}
                  {hand.result!.showdown && p.winners[0] !== undefined && hand.result!.handNames[p.winners[0]] ? ` (${hand.result!.handNames[p.winners[0]]})` : ''}
                </div>
              ))}
            </div>
          )}
        </div>
        {seats.map((st) => {
          const p = hand?.players.find((x) => x.seat === st.seat);
          const inHand = !!p;
          const toAct = hand && !hand.result && hand.toAct === st.seat;
          const showCards = p && (st.isHero || showAllCards || revealed.has(st.seat));
          const label = hand && p ? lastActionLabel(hand, st.seat, fmt) : null;
          const views = statViews(st.stats);
          const vpip = views[0];
          const pfr = views[1];
          const stack = p ? p.stack : st.stack;
          return (
            <div
              key={st.seat}
              className={`seat ${SEAT_SLOTS[st.seat]}${st.isHero ? ' hero' : ''}${p?.folded ? ' folded' : ''}${toAct ? ' to-act' : ''}${winners.has(st.seat) ? ' winner' : ''}${!inHand ? ' out' : ''}`}
            >
              <div className="hole">
                {p && p.hole.length === 2 && !p.folded && (
                  <>
                    <CardView card={p.hole[0]} hidden={!showCards} small={!st.isHero} />
                    <CardView card={p.hole[1]} hidden={!showCards} small={!st.isHero} />
                  </>
                )}
                {p && p.folded && st.isHero && (
                  <>
                    <CardView card={p.hole[0]} small dim />
                    <CardView card={p.hole[1]} small dim />
                  </>
                )}
              </div>
              <button className="plate" onClick={() => !st.isHero && onSeatClick(st.seat)} title={st.isHero ? 'You' : 'Open HUD / tag this player'}>
                <div className="plate-top">
                  <span className="name">{st.name}</span>
                  {p && <span className={`posb pos-${p.position}`}>{p.position}</span>}
                  {st.seat === buttonSeat && <span className="dealer">D</span>}
                </div>
                <div className="stack">{st.sittingOut ? 'sitting out' : p?.allIn ? `All-in` : fmt(stack)}</div>
                {!st.isHero && (
                  <div className="hud-mini" title="VPIP / PFR (hands)">
                    {vpip.value !== null ? Math.round(vpip.value) : '–'}/{pfr.value !== null ? Math.round(pfr.value) : '–'}
                    <span className={`n${st.stats.hands < SMALL_SAMPLE.vpip ? ' small' : ''}`}> ({st.stats.hands})</span>
                    {st.tag.preset && <span className="tag-dot">{st.tag.preset}</span>}
                  </div>
                )}
                {thinkingSeat === st.seat && <div className="thinking">…</div>}
              </button>
              {label && <div className={`act-label${label === 'Fold' ? ' fold' : ''}`}>{label}</div>}
              {p && p.streetCommitted > 0 && !hand?.result && <div className="bet-chip">{fmt(p.streetCommitted)}</div>}
              {hand?.result && hand.result.showdown && revealed.has(st.seat) && <div className="hand-name">{hand.result.handNames[st.seat]}</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
