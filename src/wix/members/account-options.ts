/** Only local, unambiguous paths can become an authentication return destination. */
export function safeReturnTo(value: string | null | undefined): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || /[\\\s\u0000-\u001f]/.test(value)) return '/account';
  try {
    const decoded = decodeURIComponent(value);
    if (decoded.startsWith('//') || /[\\\u0000-\u001f]/.test(decoded)) return '/account';
    const url = new URL(value, 'https://kix.invalid');
    return url.origin === 'https://kix.invalid' ? url.pathname + url.search + url.hash : '/account';
  } catch { return '/account'; }
}

/** A fresh destination makes the whole Wix logout redirect chain unique per attempt. */
export function logoutReturnTo(value: string, nonce: string = crypto.randomUUID()): string {
  const url = new URL(safeReturnTo(value), 'https://kix.invalid');
  url.searchParams.set('_kixLogout', nonce);
  return url.pathname + url.search + url.hash;
}

export const PENDING_PROFILE_KEY = 'kix.pending-profile.v1';
export interface PendingProfile { email: string; firstName: string; lastName: string; created: number; }
export function parsePendingProfile(raw: string | null, email: string, now = Date.now()): PendingProfile | null {
  try {
    const p = JSON.parse(raw ?? 'null');
    if (!p || typeof p.email !== 'string' || typeof p.firstName !== 'string' || typeof p.lastName !== 'string' ||
        typeof p.created !== 'number' || !Number.isFinite(p.created) || now < p.created || now - p.created > 900000 ||
        !email || p.email.toLowerCase() !== email.toLowerCase()) return null;
    return { email: p.email, firstName: p.firstName, lastName: p.lastName, created: p.created };
  } catch { return null; }
}
export function clearPendingProfile() {
  try { sessionStorage.removeItem(PENDING_PROFILE_KEY); } catch { /* Storage can be unavailable. */ }
}
export function savePendingProfile(profile: Omit<PendingProfile, 'created'>): boolean {
  try { sessionStorage.setItem(PENDING_PROFILE_KEY, JSON.stringify({ ...profile, created: Date.now() })); return true; }
  catch { return false; }
}
/** Consume once. A failed update is repaired on the account page, never by re-registering. */
export function takePendingProfile(email: string): PendingProfile | null {
  try { const p = parsePendingProfile(sessionStorage.getItem(PENDING_PROFILE_KEY), email); clearPendingProfile(); return p; }
  catch { return null; }
}
