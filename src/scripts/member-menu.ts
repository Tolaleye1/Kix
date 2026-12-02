import { subscribeMember, getMemberState, refreshMember, logout } from '../wix/members/member-store';
import { takePendingProfile } from '../wix/members/account-options';
import { updateProfileName } from '../wix/members/profile';

// The logout marker only prevents reuse of a previous redirect. It is not a credential.
const arrival = new URL(window.location.href);
if (arrival.searchParams.has('_kixLogout')) {
  arrival.searchParams.delete('_kixLogout');
  history.replaceState(history.state, '', arrival.pathname + arrival.search + arrival.hash);
}

document.querySelectorAll<HTMLElement>('[data-account-menu]').forEach(root => {
  const toggle = root.querySelector<HTMLButtonElement>('[data-account-toggle]')!;
  const panel = root.querySelector<HTMLElement>('#account-menu-panel')!;
  const label = root.querySelector<HTMLElement>('[data-member-label]')!;
  const visitor = root.querySelector<HTMLElement>('[data-member-visitor]')!;
  const session = root.querySelector<HTMLElement>('[data-member-session]')!;
  const retry = root.querySelector<HTMLButtonElement>('[data-member-retry]')!;
  const signout = root.querySelector<HTMLButtonElement>('[data-member-logout]')!;
  const feedback = root.querySelector<HTMLElement>('[data-profile-feedback]')!;
  const open = (value: boolean) => { panel.hidden = !value; toggle.setAttribute('aria-expanded', String(value)); };
  toggle.addEventListener('click', () => open(panel.hidden));
  document.addEventListener('click', event => { if (!root.contains(event.target as Node)) open(false); });
  root.addEventListener('keydown', event => { if (event.key === 'Escape') { open(false); toggle.focus(); } });
  root.addEventListener('focusout', event => {
    // activeElement may still be body while focus moves between menu controls.
    if (!(event.relatedTarget instanceof Node) || !root.contains(event.relatedTarget)) open(false);
  });
  retry.addEventListener('click', () => void refreshMember());
  signout.addEventListener('click', async () => { signout.disabled = true; try { await logout('/sign-in'); } catch { feedback.textContent = 'Sign out could not complete. Please retry.'; signout.disabled = false; } });
  let profileHandled = false;
  async function render() {
    const state = getMemberState();
    label.textContent = state.loading ? 'Loading account…' : state.member?.displayName || (state.loggedIn ? 'Your account' : 'Welcome to Kix');
    visitor.hidden = state.loading || state.loggedIn; session.hidden = state.loading || !state.loggedIn;
    retry.hidden = state.loading || !!state.member;
    if (!profileHandled && !state.loading && state.member) {
      profileHandled = true;
      const pending = takePendingProfile(state.member.loginEmail);
      if (pending) {
        try { await updateProfileName(state.member.id, pending.firstName, pending.lastName); await refreshMember(); }
        catch { feedback.textContent = 'Your account is ready. Save your name on My account.'; open(true); }
      }
    }
  }
  subscribeMember(() => void render()); void render();
  if (arrival.searchParams.get('logout') === 'failed') {
    feedback.textContent = 'Sign out could not complete. Please try again.';
    open(true);
    arrival.searchParams.delete('logout');
    history.replaceState(history.state, '', arrival.pathname + arrival.search + arrival.hash);
  }
});
