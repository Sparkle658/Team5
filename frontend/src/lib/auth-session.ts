/** In-memory credentials and cancellation epoch; never written to AsyncStorage. */
export type AuthLease = Readonly<{ token: string | null; userId: string | null; generation: number }>;
let current: AuthLease = { token: null, userId: null, generation: 0 };
const cancellations = new Set<() => void>();
let unauthorized: ((lease: AuthLease) => void) | null = null;

export class SessionChangedError extends Error {
  constructor() { super('로그인 상태가 바뀌어 이전 요청을 중단했어요.'); this.name = 'SessionChangedError'; }
}
export const getAuthLease = (): AuthLease => current;
export const isAuthLeaseCurrent = (lease: AuthLease): boolean => lease.generation === current.generation && lease.token === current.token;
export function assertAuthLease(lease: AuthLease): void {
  if (!isAuthLeaseCurrent(lease)) throw new SessionChangedError();
}
export function setApiSession(token: string | null, userId: string | null): AuthLease {
  current = { token, userId, generation: current.generation + 1 };
  for (const cancel of [...cancellations]) cancel();
  cancellations.clear();
  return current;
}
export function registerCancellation(cancel: () => void): () => void {
  cancellations.add(cancel);
  return () => { cancellations.delete(cancel); };
}
export function onUnauthorized(listener: (lease: AuthLease) => void): () => void {
  unauthorized = listener;
  return () => { if (unauthorized === listener) unauthorized = null; };
}
export function reportUnauthorized(lease: AuthLease): void {
  if (isAuthLeaseCurrent(lease)) unauthorized?.(lease);
}
