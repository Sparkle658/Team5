import assert from 'node:assert/strict';
import test from 'node:test';
import { dailyTrend } from '../src/lib/daily-trend.ts';

type Row = { id: string; captured_at: string; value: number | null };
const valueOf = (row: Row) => row.value;

test('records on the same day become one averaged point, oldest day first', () => {
  const rows: Row[] = [
    { id: 'c', captured_at: '2026-11-18', value: 150 },
    { id: 'b2', captured_at: '2026-11-17', value: 170 },
    { id: 'b1', captured_at: '2026-11-17', value: 160 },
  ];
  const days = dailyTrend(rows, valueOf);
  assert.deepEqual(days.map(day => day.date), ['2026-11-17', '2026-11-18']);
  assert.equal(days[0].value, 165);
  assert.equal(days[0].count, 2);
  assert.deepEqual(days[0].records.map(row => row.id), ['b1', 'b2']);
  assert.equal(days[1].value, 150);
});

test('missing values are left out of the mean, and an all-missing day has no value', () => {
  const rows: Row[] = [
    { id: 'b', captured_at: '2026-11-18', value: null },
    { id: 'a2', captured_at: '2026-11-17', value: null },
    { id: 'a1', captured_at: '2026-11-17', value: 120 },
  ];
  const days = dailyTrend(rows, valueOf);
  assert.equal(days[0].value, 120);
  assert.equal(days[0].count, 1);
  assert.equal(days[1].value, null);
  assert.equal(days[1].count, 0);
  assert.equal(days[1].records.length, 1);
});

test('only the most recent days are kept', () => {
  const rows: Row[] = ['2026-11-20', '2026-11-19', '2026-11-19', '2026-11-18', '2026-11-17']
    .map((captured_at, index) => ({ id: String(index), captured_at, value: index }));
  const days = dailyTrend(rows, valueOf, 2);
  assert.deepEqual(days.map(day => day.date), ['2026-11-19', '2026-11-20']);
  assert.equal(days[0].records.length, 2);
});

test('legacy timestamps are grouped by their Korean calendar date', () => {
  const rows: Row[] = [
    { id: 'late', captured_at: '2026-11-17T16:30:00Z', value: 100 },
    { id: 'early', captured_at: '2026-11-17T01:00:00Z', value: 80 },
  ];
  const days = dailyTrend(rows, valueOf);
  assert.deepEqual(days.map(day => [day.date, day.value]), [['2026-11-17', 80], ['2026-11-18', 100]]);
});
