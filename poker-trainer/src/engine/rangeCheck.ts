import { ClassRange, HAND_CLASSES } from './ranges';

export interface RangeScore {
  score: number; // 0..100
  precision: number;
  recall: number;
  tooWide: string[];
  tooNarrow: string[];
  modelPct: number;
  userPct: number;
}

/** Score a painted range (set of class ids) against a weighted model range. */
export function scoreRange(user: ReadonlySet<number>, model: ClassRange): RangeScore {
  let tp = 0;
  let modelTotal = 0;
  let userTotal = 0;
  const tooWide: string[] = [];
  const tooNarrow: string[] = [];
  for (const h of HAND_CLASSES) {
    const w = Math.min(1, model[h.id]);
    modelTotal += w * h.combos;
    if (user.has(h.id)) {
      userTotal += h.combos;
      tp += w * h.combos;
      if (w < 0.2) tooWide.push(h.label);
    } else if (w >= 0.5) tooNarrow.push(h.label);
  }
  const precision = userTotal ? tp / userTotal : 0;
  const recall = modelTotal ? tp / modelTotal : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  return {
    score: Math.round(f1 * 100),
    precision,
    recall,
    tooWide,
    tooNarrow,
    modelPct: (modelTotal / 1326) * 100,
    userPct: (userTotal / 1326) * 100,
  };
}
