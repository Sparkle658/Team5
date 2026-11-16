import type { Analysis, Setup } from './types';

/** Saved records keep their original acquisition metadata; new analyses use video only. */
export function newAnalysisSetup(setup: Setup): Setup {
  return { ...setup, reference_mode: 'none' };
}

export function hasRetiredReference(setup: Setup): boolean {
  return setup.reference_mode === 'aruco_pair';
}

/** Only unsent work is migrated. Existing result IDs always retain their original setup. */
export function preparePendingAnalysis<T extends { setup: Setup; requestId: string; analysis: Analysis | null }>(
  capture: T, newRequestId: () => string,
): T {
  if (capture.analysis || !hasRetiredReference(capture.setup)) return capture;
  return { ...capture, setup: newAnalysisSetup(capture.setup), requestId: newRequestId() };
}
