import type { Draft } from './types';

export const recordPages = ['target', 'before', 'review', 'after', 'extras', 'regions', 'region-scores', 'neck', 'other'] as const;
export type RecordPage = typeof recordPages[number];
export type RecordMode = 'camera' | 'library' | 'symptoms';

/** Old drafts keep their payload and request IDs; only their visible page is mapped. */
export function restoredRecordPage(draft: Pick<Draft, 'step' | 'recordPage' | 'pendingSave'>): RecordPage {
  if (draft.pendingSave) return 'after';
  if (recordPages.includes(draft.recordPage as RecordPage)) return draft.recordPage as RecordPage;
  return draft.step === 2 ? 'review' : draft.step === 3 ? 'after' : 'target';
}

/** Keep the old step field readable by earlier app builds. */
export function legacyRecordStep(page: RecordPage): number {
  return page === 'target' || page === 'before' ? 1 : page === 'review' ? 2 : 3;
}

export function previousRecordPage(page: RecordPage, hasVideo: boolean): RecordPage | null {
  if (page === 'target') return null;
  if (page === 'before' || page === 'review') return 'target';
  if (page === 'after') return hasVideo ? 'review' : 'target';
  if (page === 'extras') return 'after';
  if (page === 'region-scores') return 'regions';
  return 'extras';
}
