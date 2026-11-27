import { ARCHETYPES, Archetype } from './archetypes';
import { decideBot } from './bot';
import { HandState, applyAction, isLegal } from './game';
import { createRng } from './rng';
import { DEFAULT_SETTINGS, SessionState, Settings, beginNextHand, createSession, finishHandInSession, heroSeat, rebuyHero, botRngSeed } from './session';

export interface SimOptions {
  hands: number;
  seed: string;
  settings?: Partial<Settings>;
  heroArchetype?: Archetype;
  onHand?: (hand: HandState, session: SessionState) => void;
  onDecision?: (before: HandState, seat: number) => void;
}

/** Plays a whole session with the hero driven by a bot policy. Throws on any illegal state. */
export function simulateSession(opts: SimOptions): SessionState {
  let session = createSession({ ...DEFAULT_SETTINGS, ...opts.settings }, opts.seed, 0);
  const heroArch = opts.heroArchetype ?? ARCHETYPES.reg;
  for (let i = 0; i < opts.hands; i++) {
    if (session.heroBusted) session = rebuyHero(session);
    const r = beginNextHand(session);
    session = r.session;
    let hand = r.hand;
    const rng = createRng(botRngSeed(session, session.handNumber));
    let steps = 0;
    while (!hand.result) {
      if (++steps > 500) throw new Error(`Stuck hand ${session.handNumber}`);
      const seat = hand.toAct!;
      const st = session.seats.find((x) => x.seat === seat)!;
      const arch = st.isHero ? heroArch : ARCHETYPES[st.archetype!];
      opts.onDecision?.(hand, seat);
      const a = decideBot(hand, arch, rng);
      if (!isLegal(hand, a)) throw new Error(`Bot produced illegal action ${JSON.stringify(a)}`);
      hand = applyAction(hand, a);
    }
    opts.onHand?.(hand, session);
    session = finishHandInSession(session, hand);
  }
  void heroSeat;
  return session;
}
