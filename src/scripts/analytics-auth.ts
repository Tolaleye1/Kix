import { identifyMember, logLifecycle, resetIdentity, track, type AuthMethod } from './analytics';

const KEY = 'kix.analytics-operation.v1';
const TTL = 15 * 60 * 1000;
export const LOGOUT_RECEIPT = 'kix_analytics_logout';
type Pending = { id: string; created: number; operation: 'login' | 'register' | 'logout'; method: AuthMethod; verified: boolean };
let consumed: string | undefined;
function read(): Pending | null {
  try {
    const p = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    if (!p || !/^[a-f0-9-]{36}$/.test(p.id) || !['login', 'register', 'logout'].includes(p.operation) ||
        !['password', 'google'].includes(p.method) || typeof p.verified !== 'boolean' ||
        !Number.isFinite(p.created) || Date.now() < p.created || Date.now() - p.created > TTL || p.id === consumed) { clearAuthOperation(); return null; }
    return p;
  } catch { return null; }
}
export function clearAuthOperation(): void {
  try { sessionStorage.removeItem(KEY); } catch { /* Optional storage. */ }
}
export function beginAuthOperation(operation: Pending['operation'], method: AuthMethod = 'password'): string | undefined {
  try {
    const p: Pending = { id: crypto.randomUUID(), created: Date.now(), operation, method, verified: false };
    sessionStorage.setItem(KEY, JSON.stringify(p));
    return p.id;
  } catch { return undefined; }
}
export function authReturnTo(path: string, id?: string): string {
  if (!id) return path;
  try { const url = new URL(path, window.location.origin); url.searchParams.set('_kixAuth', id); return url.pathname + url.search + url.hash; }
  catch { return path; }
}
export function markEmailVerified(): void {
  try { const p = read(); if (p && p.operation !== 'logout') sessionStorage.setItem(KEY, JSON.stringify({ ...p, verified: true })); }
  catch { /* Optional storage. */ }
}
function consume(p: Pending): void {
  consumed = p.id;
  clearAuthOperation();
}
/** A matching arrival plus a resolved member, never a URL alone, completes login. */
export function completeAuthentication(member: { id: string; loginEmail?: string; displayName?: string }, direct = false): void {
  try {
    const p = read();
    if (!p || p.operation === 'logout') return;
    const url = new URL(window.location.href);
    if (!direct && url.searchParams.get('_kixAuth') !== p.id) return;
    consume(p);
    identifyMember(member);
    if (p.verified) track('member_email_verified', { method: 'password' });
    if (p.operation === 'register') track('member_registered', { method: 'password' });
    track('member_logged_in', { method: p.method });
    logLifecycle('member authentication completed', { action: p.operation, redirected: !direct });
    url.searchParams.delete('_kixAuth');
    history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  } catch { /* Analytics and URL cleanup must never block session rendering. */ }
}
/** Receipt is issued only after the managed callback replaces member tokens with visitor tokens. */
export function completeLogout(): void {
  try {
    const receipt = document.cookie.split('; ').find(value => value.startsWith(LOGOUT_RECEIPT + '='))?.split('=')[1];
    if (!receipt || !/^[a-f0-9-]{36}$/.test(receipt)) return;
    const p = read();
    if (p?.operation === 'logout' && receipt === p.id) {
      consume(p);
      track('member_logged_out', {});
    }
    // Reset even if tab storage was blocked. Do not count an uncorrelated completion.
    resetIdentity();
    document.cookie = `${LOGOUT_RECEIPT}=; Path=/; Max-Age=0; SameSite=Lax`;
  } catch { /* Optional storage and cookies. */ }
}
export function failLogoutArrival(): void {
  try {
    const p = read();
    if (p?.operation === 'logout' && new URL(window.location.href).searchParams.get('logout') === 'failed') {
      consume(p);
      track('member_authentication_failed', { operation: 'logout', method: p.method, reason: 'service_error' });
    }
  } catch { /* Optional analytics. */ }
}
export function failAuthenticationArrival(): void {
  try {
    const p = read();
    const receipt = document.cookie.split('; ').find(value => value.startsWith('kix_analytics_auth_failed='))?.split('=')[1];
    if (!p || p.operation === 'logout' || receipt !== p.id) return;
    consume(p);
    document.cookie = 'kix_analytics_auth_failed=; Path=/; Max-Age=0; SameSite=Lax';
    track('member_authentication_failed', { operation: p.operation, method: p.method, reason: 'unknown' });
  } catch { /* Optional analytics. */ }
}
