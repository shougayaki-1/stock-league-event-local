import { describe, expect, it } from 'vitest';
import { finishPrizeSave, initialPrizeEditor, isPrizeConflict, isPrizeDirty, receivePrizeSnapshot, validatePrizeDraft } from './prizeEditor';
import { getPrizeGrade } from './utils';

const grades = (value: string) => [{ id: 'A', threshold: value, desc: 'A賞' }, { id: 'C', threshold: '0', desc: 'C賞' }];
const loaded = () => receivePrizeSnapshot(initialPrizeEditor, grades('500'));

describe('景品設定の保存と入力', () => {
  it.each(['', ' ', '0.5', '-1', 'abc', '1e3', '1,000'])('不正な入力を0に変換しない: %j', raw => {
    expect(validatePrizeDraft(grades(raw)).errors.length).toBeGreaterThan(0);
  });
  it('明示的な0と大きな整数を正確に保存する', () => {
    const result = validatePrizeDraft(grades('9007199254740993'));
    expect(result.errors).toEqual([]);
    expect(result.grades.map(prize => prize.threshold)).toEqual(['9007199254740993', '0']);
    expect(getPrizeGrade('9007199254740992', result.grades).grade).toBe('C');
    expect(getPrizeGrade('9007199254740993', result.grades).grade).toBe('A');
  });
  it('同じ賞名と閾値は拒否する', () => {
    expect(validatePrizeDraft([{ id:'A', threshold:'5', desc:'1' },{ id:'A', threshold:'05', desc:'2' }]).errors).toHaveLength(2);
  });
  it('保存失敗は保存済み500と下書き1000を保持する', () => {
    const state = { ...loaded(), draft: grades('1000'), saving: true };
    const failed = finishPrizeSave(state, grades('1000'), false);
    expect(failed.saved).toEqual(grades('500'));
    expect(failed.draft).toEqual(grades('1000'));
    expect(isPrizeDirty(failed)).toBe(true);
    expect(failed.failed).toBe(true);
    const success = finishPrizeSave({ ...failed, saving: true }, grades('1000'), true);
    expect(success.saved).toEqual(grades('1000'));
    expect(isPrizeDirty(success)).toBe(false);
  });
  it('応答が不明でもサーバーから同じ値を読み戻せたなら保存済みとする', () => {
    const state = receivePrizeSnapshot({ ...loaded(), draft: grades('1000'), saving: true }, grades('1000'));
    const verified = finishPrizeSave(state, grades('1000'), false);
    expect(verified.saved).toEqual(grades('1000'));
    expect(isPrizeDirty(verified)).toBe(false);
    expect(verified.failed).toBe(false);
  });
  it('別端末の変更は下書きを破棄せず競合とする', () => {
    const state = { ...loaded(), draft: grades('1000') };
    const changed = receivePrizeSnapshot(state, grades('1500'));
    expect(changed.saved).toEqual(grades('1500'));
    expect(changed.draft).toEqual(grades('1000'));
    expect(isPrizeConflict(changed)).toBe(true);
  });
  it('全行削除を未保存下書きとして保持する', () => {
    const changed = receivePrizeSnapshot({ ...loaded(), draft: [] }, grades('1500'));
    expect(changed.draft).toEqual([]);
    expect(isPrizeDirty(changed)).toBe(true);
  });
  it('保存処理中に他端末の後続版が届いた場合はその版を保持する', () => {
    const state = receivePrizeSnapshot({ ...loaded(), draft: grades('1000'), saving: true }, grades('1500'));
    const complete = finishPrizeSave(state, grades('1000'), true);
    expect(complete.saved).toEqual(grades('1500'));
    expect(complete.draft).toEqual(grades('1500'));
  });
});
