/** Pure account isolation rules, also usable by user-run tests. */
export function memberScope(server: string, userId: string): string {
  if (!userId) throw new Error('로그인이 필요해요.');
  return `${encodeURIComponent(server.replace(/\/$/, ''))}.${encodeURIComponent(userId)}`;
}

export function ownedApiUrl(server: string, path: string): string {
  const base = new URL(`${server.replace(/\/$/, '')}/`);
  const target = new URL(path, base);
  if (!['http:', 'https:'].includes(target.protocol) || target.origin !== base.origin || target.username || target.password) {
    throw new Error('설정된 API 서버의 파일만 열 수 있어요.');
  }
  return target.toString();
}

export function isLocalMedia(uri: string): boolean {
  return /^(file|content|ph|asset):/i.test(uri);
}
