import assert from 'node:assert/strict';
import test from 'node:test';
import { metricValue } from '../src/lib/session-data.ts';
import type { Session, Symptoms } from '../src/lib/types.ts';

const record = (symptoms: Partial<Symptoms>) => ({ symptoms, analysis: null }) as Session;

test('patient summaries show post-movement shoulder pain before analysis finishes, including zero', () => {
  assert.equal(metricValue(record({ pain_after: 0, pain_during: 8 }), 'pain'), 0);
  assert.equal(metricValue(record({ pain_after: 3, pain_during: 8 }), 'pain'), 3);
});

test('missing post-movement scores never fall back to a different observation time', () => {
  assert.equal(metricValue(record({ pain_during: 5 }), 'pain'), null);
  assert.equal(metricValue(record({ pain_after: null, pain_during: 0 }), 'pain'), null);
  assert.equal(metricValue(record({ pain_before: 2, pain_after: null }), 'pain'), null);
  assert.equal(metricValue(null, 'pain'), null);
});
