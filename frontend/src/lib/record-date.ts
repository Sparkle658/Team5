const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIMESTAMP_PATTERN = /T.*(?:Z|[+-]\d{2}:\d{2})$/;
const KST_OFFSET = 9 * 60 * 60 * 1000;

/** Calendar dates are never parsed in the device's timezone. */
export function isRecordDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return day <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

export function isLegacyRecordTimestamp(value: string): boolean {
  return TIMESTAMP_PATTERN.test(value) && Number.isFinite(new Date(value).getTime());
}

/** Preserve date-only values; interpret legacy timestamps in the server's Korean timezone. */
export function toRecordDate(value?: string | null): string {
  if (!value) return '';
  if (isRecordDate(value)) return value;
  if (!isLegacyRecordTimestamp(value)) return '';
  return new Date(new Date(value).getTime() + KST_OFFSET).toISOString().slice(0, 10);
}

export function todayRecordDate(now = new Date()): string {
  return toRecordDate(now.toISOString());
}

/** Date-only points share the same day coordinate; this is not a measured recording time. */
export function recordDateTimestamp(value: string): number {
  const date = toRecordDate(value);
  return date ? new Date(`${date}T00:00:00+09:00`).getTime() : Number.NaN;
}

export function recordDateLabel(value?: string | null, short = false): string {
  const date = toRecordDate(value);
  if (!date) return '날짜 없음';
  const [year, month, day] = date.split('-').map(Number);
  return short ? `${month}월 ${day}일` : `${year}년 ${month}월 ${day}일`;
}
