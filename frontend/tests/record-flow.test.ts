import assert from 'node:assert/strict';
import test from 'node:test';
import { legacyRecordStep, previousRecordPage, restoredRecordPage, recordPages } from '../src/lib/record-flow.ts';
import type { Draft, SessionInput } from '../src/lib/types.ts';

test('older drafts resume at the equivalent focused screen without rewriting data', () => {
  for (const [step, page] of [[1, 'target'], [2, 'review'], [3, 'after']] as const) {
    const draft = { step, pendingSave: null, requestId: 'same-request', symptoms: { pain_after: 4 }, capturedAt: '2026-11-01' };
    const before = JSON.stringify(draft);
    assert.equal(restoredRecordPage(draft), page);
    assert.equal(JSON.stringify(draft), before);
  }
});

test('new subpages survive restoration and have compatible legacy steps', () => {
  for (const page of recordPages) {
    assert.equal(restoredRecordPage({ step: legacyRecordStep(page), recordPage: page, pendingSave: null }), page);
  }
});

test('frozen pending saves always show the save recovery page without changing their body', () => {
  const body = { request_id: 'original', symptoms: { pain_after: 3 }, captured_at: '2026-11-02' } as SessionInput;
  const draft = { step: 1, recordPage: 'regions', pendingSave: body } as Pick<Draft, 'step' | 'recordPage' | 'pendingSave'>;
  const before = JSON.stringify(body);
  assert.equal(restoredRecordPage(draft), 'after');
  assert.equal(draft.pendingSave, body);
  assert.equal(JSON.stringify(body), before);
});

test('unknown page names fall back to the persisted legacy step', () => {
  assert.equal(restoredRecordPage({ step: 2, recordPage: 'future-page', pendingSave: null } as unknown as Draft), 'review');
  assert.equal(restoredRecordPage({ step: 88, pendingSave: null }), 'target');
});

test('back navigation preserves video and symptoms-only paths', () => {
  assert.equal(previousRecordPage('after', true), 'review');
  assert.equal(previousRecordPage('after', false), 'target');
  assert.equal(previousRecordPage('extras', true), 'after');
  assert.equal(previousRecordPage('region-scores', true), 'regions');
  assert.equal(previousRecordPage('neck', false), 'extras');
  assert.equal(previousRecordPage('target', true), null);
});
