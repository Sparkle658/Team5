import type { Movements, Session } from './types';

export function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function metricValue(record: Session | null | undefined, key: string): number | null {
  if (key === 'pain') return finite(record?.symptoms.pain_during);
  if (record?.analysis?.status !== 'completed') return null;
  const metric = record.analysis.result?.metrics[key];
  return metric?.quality.status === 'unavailable' ? null : finite(metric?.value);
}

export function measurement(value: unknown, unit = '°', missing = '측정 불가'): string {
  const number = finite(value);
  return number === null ? missing : `${number.toFixed(unit === '°' ? 1 : 0)}${unit}`;
}

export function recordDate(iso?: string, short = false): string {
  const date = new Date(iso ?? '');
  if (!Number.isFinite(date.getTime())) return '일시 없음';
  return date.toLocaleDateString('ko-KR', short
    ? { month: 'numeric', day: 'numeric' }
    : { year: 'numeric', month: 'long', day: 'numeric' });
}

export function recordTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
}

export function durationLabel(seconds: number | null | undefined): string {
  if (finite(seconds) === null) return '길이 정보 없음';
  const total = Math.max(0, Math.round(seconds!));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export function movementLabel(id: string, catalog: Movements | null): string {
  return catalog?.movements.find(item => item.id === id)?.name ?? '동작 정보 없음';
}

/** Server key includes participant, movement, side, capture conditions and versions. */
export function comparableRecords(records: Session[]): Session[] {
  const reference = records.find(item => item.analysis?.status === 'completed') ?? records[0];
  return reference?.comparison_key
    ? records.filter(item => item.comparison_key === reference.comparison_key)
    : [];
}

export function previousComparable(record: Session, records: Session[]): Session | null {
  const index = records.findIndex(item => item.id === record.id);
  const older = index < 0
    ? records.filter(item => new Date(item.captured_at).getTime() < new Date(record.captured_at).getTime())
    : records.slice(index + 1);
  return older.find(item => !!record.comparison_key && item.comparison_key === record.comparison_key) ?? null;
}

export function weekCount(records: Session[], now = new Date()): number {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  const end = new Date(start);
  end.setDate(end.getDate() + 7);
  return records.filter(item => {
    const time = new Date(item.captured_at).getTime();
    return time >= start.getTime() && time < end.getTime();
  }).length;
}

export function analysisLabel(record: Pick<Session, 'analysis' | 'video_id'>): string {
  const analysis = record.analysis;
  if (!analysis) return record.video_id ? '영상 저장 · 분석 전' : '증상만 저장';
  if (analysis.status === 'queued') return '분석 대기 중';
  if (analysis.status === 'processing') return `분석 중 ${Math.round(analysis.progress * 100)}%`;
  if (analysis.status === 'failed') return '분석 실패';
  return '분석 완료 · 오차 검증 전';
}
