import { useEffect, useRef, useState } from 'react';
import { useMember } from '../../hooks/members/useMember';
import { updateProfileName } from '../../wix/members/profile';
import Button from '../ui/Button';
import TextField from '../ui/TextField';

export default function AccountView() {
  const { member, loading, loggedIn, refresh, logout } = useMember();
  const [first, setFirst] = useState(''); const [last, setLast] = useState('');
  const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const revision = useRef(0);
  useEffect(() => { revision.current++; setFirst(member?.firstName || ''); setLast(member?.lastName || ''); }, [member?.id, member?.firstName, member?.lastName]);
  useEffect(() => () => { revision.current++; }, []);
  if (loading) return <div className="account-profile ui-surface ui-surface--account" aria-busy="true"><p role="status">Loading your account…</p><div className="ui-skeleton account-profile-skeleton" /></div>;
  if (!member) return <div className="account-profile ui-surface ui-surface--account"><p>{loggedIn ? 'Your profile is unavailable right now.' : 'Sign in to view your account. If you already signed in, refresh to retry loading your profile.'}</p><div className="account-profile-actions"><a className="ui-link" href="/sign-in?returnTo=/account">Sign in</a><a className="ui-link" href="/create-account?returnTo=/account">Create account</a><Button variant="outline" onClick={() => void refresh()}>Refresh account</Button></div></div>;
  return <section className="account-profile ui-surface ui-surface--account" aria-label="Your profile">
    <p>{member.displayName}</p><p className="ui-note">Email: {member.loginEmail || 'Not available'}</p>
    {member.memberSince && <p className="ui-note">Member since {member.memberSince}</p>}
    <form className="account-profile-form" onSubmit={async event => {
      event.preventDefault(); if (busy) return;
      if (!first.trim() || !last.trim()) { setMessage('Enter your first and last name.'); return; }
      const current = revision.current; setBusy(true); setMessage(''); setSaved(false);
      try { await updateProfileName(member.id, first, last); if (current === revision.current) { setSaved(true); setMessage('Your name has been saved.'); await refresh(); } }
      catch { if (current === revision.current) setMessage('Your name could not be saved. Your account is still active. Please retry.'); }
      finally { setBusy(false); }
    }}>
      <TextField id="profile-first-name" label="First name" autoComplete="given-name" value={first} onChange={event => { setFirst(event.target.value); setMessage(''); }} disabled={busy} required />
      <TextField id="profile-last-name" label="Last name" autoComplete="family-name" value={last} onChange={event => { setLast(event.target.value); setMessage(''); }} disabled={busy} required />
      <Button type="submit" loading={busy}>Save changes</Button>
    </form>
    <p className="ui-account-result" data-tone={saved ? 'success' : 'error'} role="status">{message}</p>
    <Button variant="outline" disabled={busy} onClick={async () => { setBusy(true); setSaved(false); try { await logout('/sign-in'); } catch { setMessage('Sign out could not complete. Please retry.'); setBusy(false); } }}>Sign out</Button>
  </section>;
}
