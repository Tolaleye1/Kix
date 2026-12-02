import { login, register, verifyEmail, subscribeMember, getMemberState } from '../wix/members/member-store';
import { safeReturnTo, savePendingProfile, clearPendingProfile } from '../wix/members/account-options';
import type { LoginResult } from '../wix/members/auth';
import { track, reportAuthException } from './analytics';
import { authReturnTo, beginAuthOperation, clearAuthOperation } from './analytics-auth';

document.querySelectorAll<HTMLFormElement>('[data-account-form]').forEach(form => {
  const signup = form.dataset.mode === 'create-account';
  const recovery = form.dataset.mode === 'forgot-password';
  const fields = [...form.querySelectorAll<HTMLInputElement>('input[required]')];
  const result = form.querySelector<HTMLElement>('[data-account-result]')!;
  const submit = form.querySelector<HTMLButtonElement>('[data-account-action="submit"]')!;
  const content = submit.querySelector<HTMLElement>('.ui-button__content')!;
  const originalLabel = content.textContent!;
  const credentials = form.querySelector<HTMLElement>('[data-credential-fields]')!;
  const verification = form.querySelector<HTMLElement>('[data-verification-fields]')!;
  const social = form.querySelector<HTMLElement>('[data-social-actions]');
  const restart = form.querySelector<HTMLElement>('[data-account-restart]')!;
  const google = form.querySelector<HTMLAnchorElement>('[data-google-login]');
  const email = form.querySelector<HTMLInputElement>('#email')!;
  const password = form.querySelector<HTMLInputElement>('#password');
  const confirmation = form.querySelector<HTMLInputElement>('#confirm-password');
  const code = form.querySelector<HTMLInputElement>('#verification-code')!;
  const returnTo = safeReturnTo(new URLSearchParams(location.search).get('returnTo'));
  if (google) google.href = `/api/auth/login?idp=google&returnToUrl=${encodeURIComponent(returnTo)}`;
  let busy = false;
  let stage: 'credentials' | 'verification' | 'finished' = 'credentials';
  let captchaRequired = signup;
  let captchaToken = '';
  let captchaMode = 'visible';
  const touched = new Set<HTMLInputElement>();
  function clearPasswords() { for (const field of [password, confirmation]) if (field) { field.value = ''; field.type = 'password'; } }
  function validate(field: HTMLInputElement) {
    let error = '';
    if (field.type === 'checkbox') { if (!field.checked) error = 'Agree to the terms and privacy notice to continue.'; }
    else if (!field.value.trim()) error = field === code ? 'Enter your verification code.' : `Enter your ${field.id.replaceAll('-', ' ')}.`;
    else if (field.type === 'email' && field.validity.typeMismatch) error = 'Enter a valid email address.';
    else if (field === password && signup && field.value.length < 8) error = 'Use at least 8 characters.';
    else if (field === confirmation && field.value !== password?.value) error = 'Passwords must match.';
    const message = document.getElementById(`${field.id}-error`);
    if (message) { message.textContent = error; message.hidden = !error; }
    field.setAttribute('aria-invalid', String(!!error));
    return !error;
  }
  [...fields, code].forEach(field => {
    field.addEventListener('blur', () => { touched.add(field); validate(field); });
    field.addEventListener('input', () => { if (touched.has(field)) validate(field); if (field === password && confirmation && touched.has(confirmation)) validate(confirmation); });
  });
  form.addEventListener('kix:captcha-token', event => {
    const detail = (event as CustomEvent<{ token: string | null; mode: string }>).detail;
    captchaToken = detail.token || ''; captchaMode = detail.mode;
  });
  function outcome(value: LoginResult) {
    result.dataset.tone = 'neutral';
    if (value.state === 'SUCCESS') { clearPasswords(); result.textContent = 'Signing you in…'; return; }
    if (value.state === 'EMAIL_VERIFICATION_REQUIRED') {
      stage = 'verification'; credentials.hidden = true; verification.hidden = false;
      if (social) social.hidden = true;
      restart.hidden = false; clearPasswords();
      document.getElementById('account-title')!.textContent = 'Verify your email';
      result.textContent = 'Check your email for a verification code.'; code.focus(); return;
    }
    if (value.state === 'OWNER_APPROVAL_REQUIRED') {
      stage = 'finished'; clearPendingProfile(); clearPasswords(); credentials.hidden = true; verification.hidden = true;
      submit.hidden = true; if (social) social.hidden = true; restart.hidden = false;
      result.textContent = 'Your account is waiting for approval. You can sign in after it is approved.'; return;
    }
    if (value.state.includes('CAPTCHA_REQUIRED') || ['missingCaptchaToken', 'invalidCaptchaToken'].includes(value.errorCode || '')) {
      captchaRequired = true;
      form.dispatchEvent(new CustomEvent('kix:captcha-show', { detail: value.state === 'SILENT_CAPTCHA_REQUIRED' ? 'silent' : 'visible' }));
      result.textContent = 'Complete the security check, then try again.'; return;
    }
    result.dataset.tone = 'error';
    result.textContent = signup && value.errorCode === 'invalidPassword' ? 'Wix did not accept this password. Choose a stronger password.' : value.error || 'Unable to continue. Please try again.';
    if (value.errorCode === 'VERIFICATION_STATE_EXPIRED') { stage = 'finished'; submit.hidden = true; code.disabled = true; restart.hidden = false; clearPendingProfile(); }
    if (value.errorCode === 'AUTH_SERVICE_ERROR') { result.textContent += ' If you were creating an account, try signing in before registering again.'; restart.hidden = false; }
  }
  form.addEventListener('submit', async event => {
    event.preventDefault(); if (busy || stage === 'finished') return;
    result.dataset.tone = 'error';
    const invalid = (stage === 'verification' ? [code] : fields).filter(field => { touched.add(field); return !validate(field); });
    if (invalid.length) { result.textContent = 'Check the highlighted fields.'; invalid[0].focus(); return; }
    if (stage === 'credentials' && captchaRequired && !captchaToken) { result.textContent = 'Complete the security check to continue.'; return; }
    busy = true; submit.disabled = true; form.setAttribute('aria-busy', 'true'); google?.setAttribute('aria-disabled', 'true'); content.textContent = 'Loading…';
    let navigating = false;
    try {
      if (recovery) {
        track('member_recovery_requested', {});
        const { sendRecoveryEmail } = await import('../wix/members/profile');
        await sendRecoveryEmail(email.value.trim());
        track('member_recovery_accepted', {});
        stage = 'finished'; credentials.hidden = true; submit.hidden = true; restart.hidden = false;
        result.dataset.tone = 'success';
        result.textContent = 'If this email has an account, a reset link will arrive shortly. Check your inbox and spam folder.';
      } else {
        if (signup && stage === 'credentials') savePendingProfile({ email: email.value.trim(), firstName: form.querySelector<HTMLInputElement>('#first-name')!.value.trim(), lastName: form.querySelector<HTMLInputElement>('#last-name')!.value.trim() });
        const options = { returnTo, ...(captchaMode === 'silent' ? { invisibleRecaptchaToken: captchaToken } : { recaptchaToken: captchaToken }) };
        const response = stage === 'verification' ? await verifyEmail(code.value.trim()) : signup ? await register(email.value.trim(), password!.value, undefined, options) : await login(email.value.trim(), password!.value, options);
        navigating = response.state === 'SUCCESS'; outcome(response);
        if (signup && stage === 'credentials' && response.state === 'FAILURE') clearPendingProfile();
      }
    } catch {
      if (recovery) {
        track('member_authentication_failed', { operation: 'recovery', method: 'password', reason: 'service_error' });
        reportAuthException('recovery');
      }
      result.textContent = recovery ? 'The reset request could not be completed. Please try again.' : 'Unable to connect. Please try again. If you just registered, try signing in first.'; if (signup) clearPendingProfile();
    }
    finally {
      if (!navigating) {
        busy = false; submit.disabled = false; form.removeAttribute('aria-busy'); google?.removeAttribute('aria-disabled');
        content.textContent = stage === 'verification' ? 'VERIFY EMAIL' : originalLabel;
        captchaToken = ''; form.dispatchEvent(new Event('kix:captcha-reset'));
      }
    }
  });
  google?.addEventListener('click', event => {
    const agreement = form.querySelector<HTMLInputElement>('#agreement');
    if (busy || (agreement && !validate(agreement))) { event.preventDefault(); if (!busy) agreement?.focus(); return; }
    clearPendingProfile();
    const id = beginAuthOperation('login', 'google');
    track('member_login_started', { method: 'google' });
    google!.href = `/api/auth/login?idp=google&returnToUrl=${encodeURIComponent(authReturnTo(returnTo, id))}`;
  });
  document.querySelectorAll('.account-switch a, [data-account-restart] a').forEach(link => link.addEventListener('click', () => { clearPendingProfile(); clearAuthOperation(); }));
  function session() { const state = getMemberState(); if (!state.loading && state.loggedIn && !recovery) { clearPasswords(); form.hidden = true; document.querySelector<HTMLElement>('[data-account-signed-in]')!.hidden = false; } }
  subscribeMember(session); session(); submit.disabled = false;
});
