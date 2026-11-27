# GTO Table Trainer

A local-first web app for learning low-stakes 6-max No-Limit Hold'em by playing. You sit at a simulated cash game and play random hands against five computer opponents. Each opponent has a hidden playing style for the whole session. The coach grades every decision you make in two layers: first against a GTO-inspired baseline, then against what the evidence (the HUD) says about the opponent.

## Run it

```bash
npm install
```

```bash
npm run dev
```

```bash
npm test
```

```bash
npm run build
```

`npm run build` writes a static site to `dist/`. Nothing runs on a server: settings, sessions, hand histories, and stats stay in the browser (localStorage plus IndexedDB).

## What's in it

- **Play mode**: a 6-max cash game with a fresh random deck every hand and a full betting engine (min-raises, incomplete all-ins that don't reopen the action, uncalled-bet returns, side pots, split pots with odd chips, optional rake with no flop, no drop). Bots act after a short random delay. Bet sizing has a slider, pot-fraction buttons, and keyboard shortcuts.
- **Persistent stacks**: stacks carry over from hand to hand. Between hands you can top up, rebuy, or reset all stacks, and you can turn on auto top-up and auto-rebuy. Buy-ins, top-ups, and net results are tracked separately from decision quality. Busted bots rebuy with the same archetype (this can be turned off).
- **Settings**: stake presets or custom blinds; display in bb, $, or both; starting stack; rake; feedback timing; session length; range checks; micro-checks; bot speed. Stake changes apply at the next hand and never reset stacks.
- **Opponents**: Nit, Tight-Passive, Calling Station, TAG, LAG, Maniac, and Reg. Each archetype is a parameter set (VPIP/PFR/3-bet, limping, fold to c-bet, barrels, bluffing, calldown, sizing tells). Archetypes are drawn from the session seed, stay hidden, and are revealed at the end, where your tags are scored. The HUD shows stats with sample sizes and small-sample warnings.
- **Coach**: grades each decision as Best, Good, Slight mistake, Mistake, or Blunder, with an estimated EV loss in bb. It grades the decision, not the result. Each grade shows the math: pot odds, required equity, equity against the modelled range (exact enumeration on the turn and river, Monte Carlo earlier), effective stack, SPR, MDF/alpha, board texture checked card by card, outs listed card by card with tainted outs flagged, implied and reverse implied odds, the set-mining benchmark, blockers vs kickers, and the quick at-the-table version.
- **Two layers**: the baseline recommendation, then the exploit adjustment for the opponent's HUD read. A deviation backed by a read is labelled an *exploit adjustment*. An aggressive deviation without evidence is labelled *guessing*. Playing the baseline when a strong read pointed elsewhere is a *missed exploit* (an adaptation leak).
- **Range checks and micro-checks**: optionally pause at key opponent actions so you can paint their range on a 13×13 grid, which is then scored against the model. After each hand you get short odds questions built from the hand you just played (outs, required equity, implied odds, set mining, tainted outs, bet size, blocker combos). Drill mode generates practice spots; Play mode never does.
- **Reports**: the end-of-session report covers results, EV loss, biggest mistakes with replay, leaks by spot, position, street, and stack depth (split into baseline vs adaptation leaks), your read score, and one focus for next session. There are also cross-session trends and a hand history with full replay and the coach's review.

## Code layout

`src/engine/` is pure TypeScript with no UI imports. The tests in `tests/` exercise it.

| Module | Role |
| --- | --- |
| `rng.ts`, `deck.ts`, `cards.ts` | seeded RNG (each session and hand reproducible from its seed), cards |
| `evaluator.ts` | 5–7 card hand evaluator |
| `game.ts` | betting engine, side pots, showdown, rake |
| `equity.ts`, `odds.ts`, `texture.ts` | equity, pot/implied odds, board texture, outs |
| `ranges.ts`, `preflop.ts`, `preflopTable.ts` | range notation, preflop charts, hand-strength ordering |
| `archetypes.ts`, `bot.ts`, `situation.ts` | opponent profiles and decisions |
| `stats.ts`, `reads.ts` | HUD stats and read inference from them |
| `villainRange.ts` | range model and street-by-street narrowing |
| `coach.ts`, `review.ts`, `microChecks.ts`, `rangeCheck.ts` | grading, hand reviews, training questions |
| `session.ts`, `report.ts`, `simulate.ts` | stacks and ledger, reports and trends, headless simulation |

`scripts/calibrate.ts` measures the HUD stats each archetype really produces; `reads.ts` uses those numbers. `scripts/genPreflopTable.ts` regenerates the preflop equity table.

## Assumptions

- **Precision**: this is a *solver-inspired heuristic*, not a solver. Preflop is graded against hand-built charts (100bb 6-max, 2.5x opens, with short-stack and deep-stack adjustments). Postflop EV comes from a range model, equity, equity realization (IP 0.97 / OOP 0.86 before adjustments), and fold equity. All EV numbers are labelled as estimates, and close spots get a note saying so.
- **Baseline opponent**: the baseline layer models every opponent as a solid reg who defends roughly at MDF, blended with how many real hands (a pair or better, or a draw) their range holds. The exploit layer models the opponent as the archetype their HUD suggests, using its fold tendency, stickiness, and payoff rate.
- **Reads come from evidence only**: the coach never uses the hidden archetype. It infers one from HUD counts using binomial likelihoods. It gives no read under 12 hands; confidence is low under 30, medium under 80, and high above that. A read justifies exploits at medium confidence or above, or at low confidence with a clear favourite.
- **Grade thresholds** scale with pot size. Best ≤ max(0.12bb, 1.5% of pot), Good ≤ max(0.45bb, 4.5%), Slight ≤ max(1.5bb, 11%), Mistake ≤ max(4bb, 28%), and anything above is a Blunder. A missed exploit is capped at Slight mistake unless read confidence is high.
- **Implied odds** assume the opponent pays off a later bet of about ¾ pot (capped by the stack behind) at the archetype's payoff rate (baseline 40%). Tainted outs (board-pairing, completing someone else's flush, non-nut flushes, the low end of a straight) count half and add a reverse-implied-odds penalty. The set-mining benchmark is 15x in position and 18x out of position, adjusted by how much the opponent pays off.
- **Outs counting** (micro-checks and the coach) counts cards that improve you to two pair or better using a hole card. Overcard one-pair outs are listed but marked as weak.
- **Archetype draw**: 5 of the 7 archetypes per session, and about 35% of sessions get a second passive or tight player (low-stakes pools skew passive).
- **Showdown**: every hand that reaches showdown is revealed, so the HUD and your reads have evidence to work with. Opponents' cards in hands that don't reach showdown are never shown, including in replay.
- **Reloading mid-hand** voids that hand. The session resumes from the last completed hand.
- **Range checks** default to *Occasional* (about 1 hand in 3, once per hand). *Always* allows up to two per hand. Micro-checks are on by default.
- **Hero seat**: you always sit in seat 0 at the bottom of the screen. The button moves around the table.
- **Rake**: off by default. When on, it's 5% capped at 3bb, taken only when a flop is dealt.
- **Location**: this repository also contains an unrelated project at its root, so the app lives in `poker-trainer/`.
