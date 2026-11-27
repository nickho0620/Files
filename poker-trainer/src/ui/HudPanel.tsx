import { ARCHETYPES, ARCHETYPE_IDS, ArchetypeId } from '../engine/archetypes';
import { parseTagText } from '../engine/reads';
import type { SeatState } from '../engine/session';
import { SMALL_SAMPLE, statViews } from '../engine/stats';

interface Props {
  seat: SeatState;
  onTag: (tag: { preset: ArchetypeId | null; note: string }) => void;
  onClose: () => void;
}

export function HudPanel({ seat, onTag, onClose }: Props) {
  const views = statViews(seat.stats);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal hud-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`HUD for ${seat.name}`}>
        <header>
          <h3>{seat.name}</h3>
          <button className="icon" onClick={onClose} aria-label="close">
            ✕
          </button>
        </header>
        <p className="muted">
          Stats from this session only. Archetypes stay hidden until the session ends — read the player from the evidence.
        </p>
        <table className="stats">
          <thead>
            <tr>
              <th>Stat</th>
              <th>Value</th>
              <th>Sample</th>
            </tr>
          </thead>
          <tbody>
            {views.map((v) => {
              const small = v.sample < (SMALL_SAMPLE[v.key] ?? 20);
              return (
                <tr key={v.key} className={small ? 'small-sample' : ''}>
                  <td>{v.label}</td>
                  <td>{v.value === null ? '—' : v.unit === '%' ? `${Math.round(v.value)}%` : v.value.toFixed(1)}</td>
                  <td>
                    {v.sample}
                    {small && <span className="warn" title="Small sample: treat as a weak hint"> ⚠</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {seat.stats.hands < 30 && <p className="warn-box">⚠ Small sample ({seat.stats.hands} hands). Stats swing a lot under ~30 hands (3-bet / fold-to-c-bet need even more).</p>}
        <div className="tagging">
          <label>Your read</label>
          <div className="chips">
            {ARCHETYPE_IDS.map((id) => (
              <button key={id} className={`chip${seat.tag.preset === id ? ' on' : ''}`} onClick={() => onTag({ ...seat.tag, preset: seat.tag.preset === id ? null : id })}>
                {ARCHETYPES[id].short}
              </button>
            ))}
          </div>
          <textarea
            placeholder='Free-text note, e.g. "calls down light, never bluffs river"'
            value={seat.tag.note}
            onChange={(e) => {
              const note = e.target.value;
              const parsed = parseTagText(note);
              onTag({ note, preset: seat.tag.preset ?? parsed });
            }}
          />
          <p className="muted small">Your tag is scored against the true archetype when the session ends.</p>
        </div>
      </div>
    </div>
  );
}
