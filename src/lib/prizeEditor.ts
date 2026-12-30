import type { PrizeGrade } from '../types/domain';

export const readPrizeDraft = (grades: PrizeGrade[]): PrizeGrade[] => grades.map(({ id, threshold, desc }) => ({
  id: String(id ?? ''), threshold: threshold == null ? '' : String(threshold), desc: String(desc ?? ''),
}));

export const samePrizes = (left: PrizeGrade[] | null, right: PrizeGrade[] | null): boolean =>
  left === null || right === null ? left === right : JSON.stringify(readPrizeDraft(left)) === JSON.stringify(readPrizeDraft(right));

/** Preserve raw input until it passes validation; never coerce invalid text to zero. */
export function validatePrizeDraft(draft: PrizeGrade[]): { errors: string[]; grades: PrizeGrade[] } {
  const errors: string[] = [];
  const ids = new Set<string>();
  const thresholds = new Set<string>();
  const grades = draft.map((prize, index) => {
    const label = `景品${index + 1}`;
    const id = String(prize.id ?? '').trim();
    const desc = String(prize.desc ?? '').trim();
    const raw = typeof prize.threshold === 'number' && !Number.isSafeInteger(prize.threshold)
      ? '' : String(prize.threshold ?? '');
    let threshold = raw;
    if (!id) errors.push(`${label}: 賞の名前を入力してください。`);
    else if (ids.has(id)) errors.push(`${label}: 同じ賞の名前は使用できません。`);
    ids.add(id);
    if (!desc) errors.push(`${label}: 景品内容を入力してください。`);
    if (!/^\d+$/.test(raw)) errors.push(`${label}: 閾値は0以上の整数で入力してください。`);
    else {
      threshold = BigInt(raw).toString();
      if (thresholds.has(threshold)) errors.push(`${label}: 同じ閾値は使用できません。`);
      thresholds.add(threshold);
    }
    return { id, threshold, desc };
  });
  return { errors, grades };
}

export interface PrizeEditorState {
  saved: PrizeGrade[] | null;
  base: PrizeGrade[] | null;
  draft: PrizeGrade[];
  serverReady: boolean;
  saving: boolean;
  failed: boolean;
}

export const initialPrizeEditor: PrizeEditorState = {
  saved: null, base: null, draft: [], serverReady: false, saving: false, failed: false,
};

export const isPrizeDirty = (state: PrizeEditorState) => state.base !== null && !samePrizes(state.draft, state.base);
export const isPrizeConflict = (state: PrizeEditorState) => state.base !== null && !samePrizes(state.saved, state.base);

/** Only server-confirmed snapshots may advance the baseline. Keep edits across other clients' updates. */
export function receivePrizeSnapshot(state: PrizeEditorState, incoming: PrizeGrade[]): PrizeEditorState {
  const saved = readPrizeDraft(incoming);
  if (state.saving) return { ...state, saved, serverReady: true };
  if (!isPrizeDirty(state) || samePrizes(state.draft, saved)) {
    return { ...state, saved, base: saved, draft: readPrizeDraft(saved), serverReady: true, failed: false };
  }
  return { ...state, saved, serverReady: true };
}

export function finishPrizeSave(state: PrizeEditorState, submitted: PrizeGrade[], ok: boolean): PrizeEditorState {
  if (!ok && !(state.serverReady && samePrizes(state.saved, submitted))) {
    return { ...state, saving: false, failed: true };
  }
  // A confirmed later server snapshot may already have arrived while saving.
  const saved = state.saved && !samePrizes(state.saved, state.base) && !samePrizes(state.saved, submitted)
    ? state.saved : readPrizeDraft(submitted);
  return { ...state, saving: false, failed: false, saved, base: saved, draft: readPrizeDraft(saved) };
}
