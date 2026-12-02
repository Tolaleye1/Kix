// Member session state — a module-scope store, deliberately NOT a React context.
// A context can't span Astro islands (each island is its own React root); a module
// singleton is shared by every island in the page bundle, and works identically in a
// single-root SPA. Consume it through useMember() (hooks/), or subscribe directly.
import { fetchCurrentMember } from "./members";
import {
  loggedInHint,
  loginMember,
  logoutMember,
  registerMember,
  verifyMemberEmail,
  type LoginOptions,
  type LoginResult,
} from "./auth";
import type { CurrentMember } from "./types";
import { identifyMember, track, logLifecycle, reportAuthException, failureReason } from '../../scripts/analytics';
import { authReturnTo, beginAuthOperation, clearAuthOperation, completeAuthentication, completeLogout, failLogoutArrival, failAuthenticationArrival, markEmailVerified } from '../../scripts/analytics-auth';
import { safeReturnTo } from './account-options';

export interface MemberState {
  member: CurrentMember | null;
  /** True for a logged-in member — can be true with `member` null when the Members Area app is absent. */
  loggedIn: boolean;
  /** True until the first session read settles — render skeletons, not the logged-out state. */
  loading: boolean;
  /** Last failed operation's message — render it; a new operation clears it. */
  error: string | null;
}

const EMPTY: MemberState = {
  member: null,
  loggedIn: false,
  loading: true,
  error: null,
};

let state: MemberState = EMPTY;
const listeners = new Set<() => void>();
let started = false;
// Ignore an old profile read after a newer read or sign-out has started.
let revision = 0;

function setState(patch: Partial<MemberState>): void {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

export function getMemberState(): MemberState {
  return state;
}

/** Adopt an SSR-resolved member (Astro island props) so no client re-fetch happens. */
export function hydrateMember(member: CurrentMember | null): void {
  if (started) return;
  started = true;
  completeLogout();
  failLogoutArrival();
  failAuthenticationArrival();
  identifyMember(member);
  if (member) completeAuthentication(member);
  state = { member, loggedIn: member !== null, loading: false, error: null };
}

export function subscribeMember(fn: (state: MemberState) => void): () => void {
  const listener = (): void => { try { fn(getMemberState()); } catch (e) { console.error("member-store listener failed", e); } };
  listeners.add(listener);
  // First subscriber triggers the initial session read (browser only — SSR renders `loading`).
  if (!started && typeof window !== "undefined") {
    started = true;
    void refreshMember();
  }
  return () => listeners.delete(listener);
}

/** Re-read the session — call after anything that may have changed it. */
export async function refreshMember(): Promise<void> {
  completeLogout();
  failLogoutArrival();
  failAuthenticationArrival();
  const current = ++revision;
  setState({ loading: true, error: null });
  const hint = loggedInHint();
  if (hint === false) {
    setState({ member: null, loggedIn: false, loading: false });
    return;
  }
  // hint true → read the profile (null = profile data missing, still logged in).
  // hint null (ambient) → the member read IS the session check: null = anonymous.
  const member = await fetchCurrentMember();
  if (current !== revision) return;
  // Covers a restored Wix session on page load and a successful manual login.
  identifyMember(member);
  if (member) completeAuthentication(member);
  setState({ member, loggedIn: hint ?? member !== null, loading: false });
}

async function runLogin(
  action: () => Promise<LoginResult>,
  operation: 'login' | 'register' | 'verify_email',
): Promise<LoginResult> {
  try {
    const result = await action();
    if (result.state === 'SUCCESS' && operation === 'verify_email') markEmailVerified();
    // Managed Astro navigates through its callback before the member can be re-read. Its anonymous
    // browser identity merges into the member identity on arrival; manual auth can identify first.
    if (result.state === "SUCCESS" && result.redirectUrl) {
      window.location.assign(result.redirectUrl);
      return result;
    }
    if (result.state === "SUCCESS") {
      await refreshMember();
      if (state.member) completeAuthentication(state.member, true);
    }
    if (operation === 'register' && ['EMAIL_VERIFICATION_REQUIRED', 'OWNER_APPROVAL_REQUIRED'].includes(result.state)) {
      track('member_registration_pending', { reason: result.state === 'EMAIL_VERIFICATION_REQUIRED' ? 'email_verification' : 'owner_approval' });
    }
    if (result.state === 'OWNER_APPROVAL_REQUIRED') clearAuthOperation();
    if (result.state === 'FAILURE' || result.state.includes('CAPTCHA_REQUIRED')) {
      track('member_authentication_failed', { operation, method: 'password', reason: failureReason(result.state.includes('CAPTCHA_REQUIRED') ? 'captchaRequired' : result.errorCode) });
      if (operation !== 'verify_email' || result.errorCode === 'VERIFICATION_STATE_EXPIRED') clearAuthOperation();
    }
    if (result.state === "FAILURE")
      setState({
        error: result.error ?? result.errorCode ?? "Could not log in.",
      });
    return result;
  } catch (e) {
    track('member_authentication_failed', { operation, method: 'password', reason: 'service_error' });
    reportAuthException(operation);
    if (operation !== 'verify_email') clearAuthOperation();
    setState({ error: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}

/**
 * Submit the branded in-app sign-in form. `returnTo` is where a SUCCESS lands (managed Astro: the
 * callback's destination; the caller navigates itself otherwise).
 */
export function login(email: string, password: string, options?: LoginOptions): Promise<LoginResult> {
  const id = beginAuthOperation('login');
  track('member_login_started', { method: 'password' });
  return runLogin(() => loginMember(email, password, { ...options, returnTo: authReturnTo(safeReturnTo(options?.returnTo), id) }), 'login');
}

/** Submit the branded in-app sign-up form (names only where PROFILE_ON_SIGNUP is true). */
export function register(
  email: string,
  password: string,
  profile?: { firstName?: string; lastName?: string },
  options?: LoginOptions,
): Promise<LoginResult> {
  const id = beginAuthOperation('register');
  track('member_registration_submitted', { method: 'password' });
  return runLogin(() => registerMember(email, password, profile, { ...options, returnTo: authReturnTo(safeReturnTo(options?.returnTo), id) }), 'register');
}

/** Finish an email-verification branch from the same in-app form. */
export function verifyEmail(code: string): Promise<LoginResult> {
  return runLogin(() => verifyMemberEmail(code), 'verify_email');
}

/** Log out (navigates away); local state resets for the instant before the redirect lands. */
export async function logout(returnTo?: string): Promise<void> {
  const memberBeforeLogout = state.member;
  const wasLoggedIn = state.loggedIn;
  const id = beginAuthOperation('logout');
  revision++;
  setState({ member: null, loggedIn: false });
  // The current browser identity is still the authenticated member until reset.
  if (memberBeforeLogout?.id) {
    logLifecycle("member logout started", { action: "member_logout_started" });
    track('member_logout_started', {});
  }
  // Keep the identity until the managed callback confirms visitor tokens replaced the session.
  try {
    await logoutMember(returnTo, id);
  } catch (e) {
    // A failed Wix logout leaves the same member signed in, so restore their analytics identity.
    identifyMember(memberBeforeLogout);
    clearAuthOperation();
    track('member_authentication_failed', { operation: 'logout', method: 'password', reason: 'service_error' });
    reportAuthException('logout');
    setState({ member: memberBeforeLogout, loggedIn: wasLoggedIn, error: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}
