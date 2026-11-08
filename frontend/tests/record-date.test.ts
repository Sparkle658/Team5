import assert from 'node:assert/strict';
import test from 'node:test';
import { isRecordDate, recordDateLabel, recordDateTimestamp, todayRecordDate, toRecordDate } from '../src/lib/record-date.ts';
import { snapshotSubmission } from '../src/lib/recording-helpers.ts';

test('calendar date validation rejects impossible dates and accepts leap days', () => {
  for (const value of ['2026-11-07', '2024-02-29', '2000-02-29']) assert.equal(isRecordDate(value), true);
  for (const value of ['2026-02-29', '1900-02-29', '2026-04-31', '2026-00-01', '2026-13-01', '2026-1-1', '0000-01-01', '2026--07']) {
    assert.equal(isRecordDate(value), false, value);
    assert.equal(toRecordDate(value), '', value);
  }
});

test('date-only values remain stable and old timestamps use the Korean calendar day', () => {
  assert.equal(toRecordDate('2026-11-07'), '2026-11-07');
  assert.equal(toRecordDate('2026-11-06T15:00:00Z'), '2026-11-07');
  assert.equal(toRecordDate('2026-11-07T00:01:00+09:00'), '2026-11-07');
  assert.equal(toRecordDate('2026-11-07T00:01:00'), '');
  assert.equal(todayRecordDate(new Date('2026-11-06T15:00:00Z')), '2026-11-07');
  assert.equal(recordDateLabel('2026-11-07'), '2026년 11월 7일');
  assert.equal(recordDateLabel('bad'), '날짜 없음');
});

test('calendar chart coordinates do not invent different times within a date', () => {
  assert.equal(recordDateTimestamp('2026-11-07'), recordDateTimestamp('2026-11-06T15:00:00Z'));
  assert.equal(recordDateTimestamp('2026-11-08') - recordDateTimestamp('2026-11-07'), 86400000);
});

test('legacy pending requests retain their timestamp instead of changing retry hashes', () => {
  const pending = { request_id: 'pending', captured_at: '2026-11-06T16:00:00Z' };
  const current = { request_id: 'new', captured_at: toRecordDate(pending.captured_at) };
  assert.deepEqual(snapshotSubmission(current, pending), pending);
});
