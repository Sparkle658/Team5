// Source only. Run manually with: node --experimental-strip-types --test tests/member-auth.test.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { isLocalMedia, memberScope, ownedApiUrl } from '../src/lib/auth-scope.ts';
import { assertAuthLease, getAuthLease, isAuthLeaseCurrent, onUnauthorized, registerCancellation, reportUnauthorized, SessionChangedError, setApiSession } from '../src/lib/auth-session.ts';

test('draft ownership separates both server and member, without anonymous fallback', () => {
  const first = memberScope('http://localhost:8000', 'member-a');
  assert.notEqual(first, memberScope('http://localhost:8000', 'member-b'));
  assert.notEqual(first, memberScope('http://localhost:9000', 'member-a'));
  assert.equal(first, memberScope('http://localhost:8000/', 'member-a'));
  assert.throws(() => memberScope('http://localhost:8000', ''), /로그인/);
});

test('authenticated media rejects external origins, ports and embedded credentials', () => {
  const base = 'https://api.example.test';
  assert.equal(ownedApiUrl(base, '/videos/example/playback'), `${base}/videos/example/playback`);
  for (const uri of [
    'https://external.example.test/file', '//external.example.test/file',
    'https://api.example.test:8080/file', 'http://api.example.test/file',
    'https://name:password@api.example.test/file', 'file:///private/video.mp4',
  ]) assert.throws(() => ownedApiUrl(base, uri));
  assert.equal(isLocalMedia('file:///local/draft.mp4'), true);
  assert.equal(isLocalMedia('https://api.example.test/video'), false);
});

test('account change cancels requests and an old 401 cannot sign out the next member', () => {
  let canceled = 0;
  let expired = 0;
  const first = setApiSession('token-a', 'member-a');
  const removeCancel = registerCancellation(() => { canceled += 1; });
  const unsubscribe = onUnauthorized(() => { expired += 1; });
  try {
    const second = setApiSession('token-b', 'member-b');
    assert.equal(canceled, 1);
    assert.equal(isAuthLeaseCurrent(first), false);
    assert.throws(() => assertAuthLease(first), SessionChangedError);
    reportUnauthorized(first);
    assert.equal(expired, 0);
    reportUnauthorized(second);
    assert.equal(expired, 1);
    assert.equal(getAuthLease().userId, 'member-b');
    setApiSession(null, null);
    assert.equal(canceled, 1);
    assert.equal(isAuthLeaseCurrent(second), false);
  } finally { removeCancel(); unsubscribe(); setApiSession(null, null); }
});

test('logging back into the same member still invalidates the earlier request epoch', () => {
  const previous = setApiSession('token-a', 'member-a');
  setApiSession(null, null);
  const next = setApiSession('token-a-new', 'member-a');
  assert.equal(isAuthLeaseCurrent(previous), false);
  assert.equal(isAuthLeaseCurrent(next), true);
  setApiSession(null, null);
});
