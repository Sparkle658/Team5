/** Push payloads are hints. The authenticated API remains the source of record data. */
export type CompletionNotification = {
  id: string;
  session_id: string;
  analysis_id: string;
  status: 'completed' | 'failed';
  title: string;
  body: string;
  created_at: string;
  read_at: string | null;
};
export type CompletionInbox = { items: CompletionNotification[]; unread_count: number };
export type CompletionPush = {
  notification_id: string; session_id: string; analysis_id: string;
  owner_user_id: string; status: 'completed' | 'failed';
};

const identifier = (value: unknown): value is string => typeof value === 'string'
  && /^[A-Za-z0-9._:-]{1,100}$/.test(value);
const timestamp = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value));

export function parseCompletionPush(value: unknown, userId: string | null): CompletionPush | null {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !userId) return null;
  const data = value as Record<string, unknown>;
  if (data.owner_user_id !== userId || !identifier(data.notification_id) || !identifier(data.session_id)
      || !identifier(data.analysis_id) || !['completed', 'failed'].includes(String(data.status))) return null;
  return data as CompletionPush;
}

export function parseCompletionNotification(value: unknown): CompletionNotification {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('알림을 확인하지 못했어요.');
  const event = value as Record<string, unknown>;
  if (!identifier(event.id) || !identifier(event.session_id) || !identifier(event.analysis_id)
      || !['completed', 'failed'].includes(String(event.status))
      || typeof event.title !== 'string' || event.title.length > 200
      || typeof event.body !== 'string' || event.body.length > 1000
      || !timestamp(event.created_at) || !(event.read_at === null || timestamp(event.read_at))) {
    throw new Error('알림을 확인하지 못했어요.');
  }
  return event as CompletionNotification;
}

export function parseCompletionInbox(value: unknown): CompletionInbox {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('알림을 불러오지 못했어요.');
  const inbox = value as Record<string, unknown>;
  if (!Array.isArray(inbox.items) || !Number.isSafeInteger(inbox.unread_count) || Number(inbox.unread_count) < 0) {
    throw new Error('알림을 불러오지 못했어요.');
  }
  return { items: inbox.items.map(parseCompletionNotification), unread_count: Number(inbox.unread_count) };
}

/** Ignore an old analysis notification when the record now points to a newer analysis. */
export function notificationMatchesRecord(event: Pick<CompletionNotification, 'session_id' | 'analysis_id'>,
  record: { id: string; analysis_id: string | null }): boolean {
  return event.session_id === record.id && event.analysis_id === record.analysis_id;
}
