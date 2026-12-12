import { toRecordDate } from './record-date.ts';

export interface DailyTrendPoint<T> {
  /** Record date (YYYY-MM-DD). */
  date: string;
  /** That day's records, oldest first. */
  records: T[];
  /** Mean of the day's measured values; null when none was measured. */
  value: number | null;
  /** Number of records that contributed a value to the mean. */
  count: number;
}

/**
 * Groups records (newest first, as the API returns them) into one point per record date,
 * oldest first, keeping the most recent `maxDays` dates. Missing values are left out of the
 * mean instead of being counted as zero.
 */
export function dailyTrend<T extends { captured_at?: string | null }>(
  records: T[], valueOf: (record: T) => number | null, maxDays = 10,
): DailyTrendPoint<T>[] {
  const byDate = new Map<string, T[]>();
  for (const record of records) {
    const date = toRecordDate(record.captured_at);
    if (!date) continue;
    if (!byDate.has(date)) {
      if (byDate.size >= maxDays) break;
      byDate.set(date, []);
    }
    byDate.get(date)!.push(record);
  }
  return [...byDate.entries()].reverse().map(([date, newestFirst]) => {
    const dayRecords = [...newestFirst].reverse();
    const values = dayRecords.map(valueOf).filter((value): value is number => value !== null && Number.isFinite(value));
    return {
      date,
      records: dayRecords,
      value: values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null,
      count: values.length,
    };
  });
}
