import { useRef } from 'react';
import { HAND_CLASSES } from '../engine/ranges';
import type { ClassRange } from '../engine/ranges';

interface Props {
  /** weights to display (0..1) */
  weights?: ClassRange | number[];
  /** selected cells for painting mode */
  selected?: ReadonlySet<number>;
  onChange?: (next: Set<number>) => void;
  /** highlight cells, e.g. the hero's hand class */
  highlight?: number[];
  /** comparison overlay after scoring: cells marked too wide / too narrow */
  marks?: { wide: Set<string>; narrow: Set<string> };
  small?: boolean;
}

export function RangeGrid({ weights, selected, onChange, highlight, marks, small }: Props) {
  const painting = useRef<null | boolean>(null);
  const paint = (id: number, start?: boolean) => {
    if (!onChange || !selected) return;
    const next = new Set(selected);
    if (start) painting.current = !next.has(id);
    if (painting.current) next.add(id);
    else next.delete(id);
    onChange(next);
  };
  return (
    <div
      className={`range-grid${small ? ' small' : ''}${onChange ? ' paintable' : ''}`}
      onPointerUp={() => (painting.current = null)}
      onPointerLeave={() => (painting.current = null)}
      role="grid"
    >
      {HAND_CLASSES.map((h) => {
        const w = weights ? Math.min(1, weights[h.id]) : 0;
        const sel = selected?.has(h.id);
        const cls = ['cell', h.pair ? 'pair' : h.suited ? 'suited' : 'offsuit'];
        if (sel) cls.push('sel');
        if (highlight?.includes(h.id)) cls.push('hl');
        if (marks?.wide.has(h.label)) cls.push('too-wide');
        if (marks?.narrow.has(h.label)) cls.push('too-narrow');
        return (
          <div
            key={h.id}
            className={cls.join(' ')}
            style={weights && !onChange ? { ['--w' as string]: w } : undefined}
            title={`${h.label}${weights ? ` — ${Math.round(w * 100)}%` : ''}`}
            onPointerDown={(e) => {
              if (!onChange) return;
              (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
              paint(h.id, true);
            }}
            onPointerEnter={() => painting.current !== null && paint(h.id)}
          >
            {h.label}
          </div>
        );
      })}
    </div>
  );
}
