import assert from 'node:assert/strict';
import test from 'node:test';
import { notificationMatchesRecord, parseCompletionInbox, parseCompletionPush } from '../src/lib/notifications-contract.ts';

const event = { id: 'event-1', session_id: 'record-1', analysis_id: 'analysis-1', status: 'completed',
  title: '분석이 완료됐어요', body: '저장한 기록에서 결과를 확인해 주세요.', created_at: '2026-11-08T00:00:00Z', read_at: null };

test('notification inbox preserves unread events including failures and rejects malformed server payloads', () => {
  const inbox = parseCompletionInbox({ items: [event, { ...event, id: 'event-2', status: 'failed' }], unread_count: 2 });
  assert.equal(inbox.items[0].session_id, 'record-1');
  assert.equal(inbox.items[1].status, 'failed');
  for (const malformed of [null, [], { items: [event], unread_count: -1 }, { items: [event], unread_count: 1.5 },
    { items: [{ ...event, status: 'processing' }], unread_count: 1 },
    { items: [{ ...event, session_id: 'https://external.test/record' }], unread_count: 1 },
    { items: [{ ...event, read_at: 'bad-date' }], unread_count: 1 }]) {
    assert.throws(() => parseCompletionInbox(malformed));
  }
});

test('a notification tap cannot open another account or an arbitrary navigation URL', () => {
  const push = { notification_id: event.id, session_id: event.session_id, analysis_id: event.analysis_id,
    status: event.status, owner_user_id: 'member-A' };
  assert.deepEqual(parseCompletionPush(push, 'member-A'), push);
  assert.equal(parseCompletionPush(push, 'member-B'), null);
  assert.equal(parseCompletionPush(push, null), null);
  assert.equal(parseCompletionPush({ ...push, session_id: '../auth/me' }, 'member-A'), null);
  assert.equal(parseCompletionPush({ ...push, status: 'processing' }, 'member-A'), null);
  assert.equal(parseCompletionPush({ ...push, analysis_id: null }, 'member-A'), null);
});

test('a completed old analysis is not displayed as the result of a later reanalysis', () => {
  assert.equal(notificationMatchesRecord(event, { id: 'record-1', analysis_id: 'analysis-1' }), true);
  assert.equal(notificationMatchesRecord(event, { id: 'record-1', analysis_id: 'analysis-2' }), false);
  assert.equal(notificationMatchesRecord(event, { id: 'record-2', analysis_id: 'analysis-1' }), false);
  assert.equal(notificationMatchesRecord(event, { id: 'record-1', analysis_id: null }), false);
});
