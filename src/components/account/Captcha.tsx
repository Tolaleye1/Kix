import { useEffect, useRef, useState } from 'react';
import type { IOAuthStrategy } from '@wix/sdk';
import { auth } from '@wix/essentials';
import ReCAPTCHA from 'react-google-recaptcha-enterprise';

export default function Captcha({ enabled = false }: { enabled?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const widget = useRef<ReCAPTCHA>(null);
  const loaded = useRef(false);
  const [active, setActive] = useState(enabled);
  const [mode, setMode] = useState<'visible' | 'silent'>('visible');
  const [key, setKey] = useState('');
  const [message, setMessage] = useState('Loading security check…');
  const [attempt, setAttempt] = useState(0);
  const emit = (token: string | null) => host.current?.closest('form')?.dispatchEvent(new CustomEvent('kix:captcha-token', { detail: { token, mode } }));

  useEffect(() => {
    const form = host.current?.closest('form');
    const show = (event: Event) => { setActive(true); setMode((event as CustomEvent).detail === 'silent' ? 'silent' : 'visible'); };
    const reset = () => {
      widget.current?.reset(); emit(null);
      if (mode === 'silent') void widget.current?.executeAsync().then(emit).catch(() => setMessage('Security check failed. Please retry.'));
    };
    form?.addEventListener('kix:captcha-show', show);
    form?.addEventListener('kix:captcha-reset', reset);
    return () => { form?.removeEventListener('kix:captcha-show', show); form?.removeEventListener('kix:captcha-reset', reset); };
  }, [mode]);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    loaded.current = false;
    setKey(''); setMessage('Loading security check…');
    try {
      const contextual = auth.getContextualAuth<IOAuthStrategy>();
      setKey(mode === 'silent' ? contextual.captchaInvisibleSiteKey : contextual.captchaVisibleSiteKey);
    } catch { setMessage('Security check could not load. Please retry.'); }
    const timeout = setTimeout(() => { if (!cancelled && !loaded.current) setMessage('If the security check has not appeared, check your connection and retry.'); }, 15000);
    return () => { cancelled = true; clearTimeout(timeout); };
  }, [active, mode, attempt]);
  return <div ref={host} className="account-captcha" hidden={!active}>
    {active && key ? <ReCAPTCHA key={`${mode}-${attempt}`} ref={widget} sitekey={key} size={mode === 'silent' ? 'invisible' : 'compact'}
      asyncScriptOnLoad={() => { loaded.current = true; setMessage(''); if (mode === 'silent') void widget.current?.executeAsync().then(emit).catch(() => setMessage('Security check failed. Please retry.')); }}
      onChange={token => { emit(token); if (token) setMessage(''); }} onExpired={() => { emit(null); setMessage('Security check expired. Complete it again.'); }}
      onErrored={() => { emit(null); setMessage('Security check could not load. Please retry.'); }} /> : null}
    <p className="ui-note" role="status">{message}</p>
    {message ? <button type="button" className="ui-text-action" onClick={() => { emit(null); setAttempt(v => v + 1); }}>Retry security check</button> : null}
  </div>;
}
