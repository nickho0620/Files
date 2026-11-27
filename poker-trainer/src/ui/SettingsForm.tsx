import { STAKE_PRESETS, Settings } from '../engine/session';

interface Props {
  value: Settings;
  onChange: (s: Settings) => void;
  inSession?: boolean;
}

const STACKS = [50, 100, 150, 200];

export function SettingsForm({ value: s, onChange, inSession }: Props) {
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => onChange({ ...s, [k]: v });
  const custom = s.stakesPreset === 'custom';
  return (
    <div className="settings-form">
      <fieldset>
        <legend>Stakes</legend>
        <div className="chips">
          {STAKE_PRESETS.map((p) => (
            <button key={p.id} className={`chip${s.stakesPreset === p.id ? ' on' : ''}`} onClick={() => onChange({ ...s, stakesPreset: p.id, sb: p.sb, bb: p.bb })}>
              {p.label}
            </button>
          ))}
          <button className={`chip${custom ? ' on' : ''}`} onClick={() => set('stakesPreset', 'custom')}>
            Custom
          </button>
        </div>
        {custom && (
          <div className="row">
            <label>
              Small blind $
              <input type="number" min={0.01} step={0.01} value={s.sb / 100} onChange={(e) => set('sb', Math.max(1, Math.round(Number(e.target.value) * 100)))} />
            </label>
            <label>
              Big blind $
              <input type="number" min={0.02} step={0.01} value={s.bb / 100} onChange={(e) => set('bb', Math.max(2, Math.round(Number(e.target.value) * 100)))} />
            </label>
          </div>
        )}
        {inSession && <p className="muted small">Stake changes apply from the next hand and never reset stacks by themselves.</p>}
      </fieldset>
      <fieldset>
        <legend>Starting stack</legend>
        <div className="chips">
          {STACKS.map((n) => (
            <button key={n} className={`chip${s.startingStackBB === n ? ' on' : ''}`} onClick={() => set('startingStackBB', n)}>
              {n}bb
            </button>
          ))}
          <label className="inline">
            Custom
            <input type="number" min={10} max={1000} value={s.startingStackBB} onChange={(e) => set('startingStackBB', Math.max(10, Math.min(1000, Number(e.target.value) || 100)))} />
            bb
          </label>
        </div>
        {inSession && <p className="muted small">Used for top-ups, rebuys and "reset all stacks". Existing stacks keep their size.</p>}
      </fieldset>
      <fieldset>
        <legend>Display</legend>
        <div className="chips">
          {(['bb', 'usd', 'both'] as const).map((m) => (
            <button key={m} className={`chip${s.display === m ? ' on' : ''}`} onClick={() => set('display', m)}>
              {m === 'bb' ? 'Big blinds' : m === 'usd' ? 'Dollars' : 'Both'}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Coaching</legend>
        <div className="chips">
          <button className={`chip${s.feedback === 'post-hand' ? ' on' : ''}`} onClick={() => set('feedback', 'post-hand')}>
            Review after each hand
          </button>
          <button className={`chip${s.feedback === 'instant' ? ' on' : ''}`} onClick={() => set('feedback', 'instant')}>
            Instant coach
          </button>
        </div>
        <label className="row">
          Range checks
          <select value={s.rangeChecks} onChange={(e) => set('rangeChecks', e.target.value as Settings['rangeChecks'])}>
            <option value="off">Off</option>
            <option value="occasional">Occasional (about 1 hand in 3)</option>
            <option value="always">At every key opponent action</option>
          </select>
        </label>
        <label className="check">
          <input type="checkbox" checked={s.microChecks} onChange={(e) => set('microChecks', e.target.checked)} /> Odds micro-checks after hands
        </label>
      </fieldset>
      <fieldset>
        <legend>Stacks & session</legend>
        <label className="check">
          <input type="checkbox" checked={s.autoTopUp} onChange={(e) => set('autoTopUp', e.target.checked)} /> Auto top-up to the starting stack
        </label>
        <label className="check">
          <input type="checkbox" checked={s.autoRebuy} onChange={(e) => set('autoRebuy', e.target.checked)} /> Auto-rebuy if I bust
        </label>
        <label className="check">
          <input type="checkbox" checked={s.botAutoRebuy} onChange={(e) => set('botAutoRebuy', e.target.checked)} /> Busted bots rebuy (keeps the table 6-handed)
        </label>
        <label className="row">
          Session length
          <select value={s.sessionLength ?? 0} onChange={(e) => set('sessionLength', Number(e.target.value) || null)}>
            <option value={0}>Unlimited</option>
            {[25, 50, 100, 200, 500].map((n) => (
              <option key={n} value={n}>
                {n} hands
              </option>
            ))}
          </select>
        </label>
        <label className="row">
          Bot speed
          <select value={s.botSpeed} onChange={(e) => set('botSpeed', Number(e.target.value))}>
            <option value={2}>Slow</option>
            <option value={1}>Normal</option>
            <option value={0.5}>Fast</option>
            <option value={0.15}>Very fast</option>
          </select>
        </label>
      </fieldset>
      <fieldset>
        <legend>Rake</legend>
        <label className="check">
          <input type="checkbox" checked={s.rakeOn} onChange={(e) => set('rakeOn', e.target.checked)} /> Take rake (no flop, no drop)
        </label>
        {s.rakeOn && (
          <div className="row">
            <label>
              %
              <input type="number" min={0} max={10} step={0.5} value={s.rakePercent} onChange={(e) => set('rakePercent', Number(e.target.value))} />
            </label>
            <label>
              Cap (bb)
              <input type="number" min={0} max={20} step={0.5} value={s.rakeCapBB} onChange={(e) => set('rakeCapBB', Number(e.target.value))} />
            </label>
          </div>
        )}
      </fieldset>
    </div>
  );
}
