import { defineMiddleware } from 'astro:middleware';
import { logServer, flushServerLogs } from './posthog-server-logs';

const accountPaths = new Set(['/account', '/sign-in', '/create-account', '/forgot-password']);

export const onRequest = defineMiddleware(async ({ url, cookies }, next) => {
  let response: Response;
  let logoutFailed = false;
  try {
    response = await next();
  } catch (error) {
    if (url.pathname !== '/api/auth/logout' && url.pathname !== '/api/auth/logout-callback') throw error;
    logoutFailed = true;
    // A Wix connection failure must not be reported as a successful sign-out.
    // Do not forward SDK error objects: they may contain circular runtime metadata.
    console.warn('Wix logout did not complete; returning to the account retry state.');
    logServer({
      severityText: 'WARN',
      body: 'Wix logout recovery response created',
      attributes: { recovery_path: 'account_retry' },
    });
    response = new Response(null, { status: 303, headers: { Location: '/account?logout=failed' } });
  }
  // In @wix/astro 2.75.5 this callback redirects only after saving newly generated visitor tokens.
  // A receipt is analytics context, never an authentication credential or authorization check.
  if (!logoutFailed && url.pathname === '/api/auth/logout-callback' && response.status >= 300 && response.status < 400) {
    try {
      const destination = new URL(response.headers.get('Location') || '/', url.origin);
      const nonce = destination.searchParams.get('_kixLogout');
      if (destination.origin === url.origin && nonce && /^[a-f0-9-]{36}$/.test(nonce)) {
        cookies.set('kix_analytics_logout', nonce, { path: '/', maxAge: 60, sameSite: 'lax', secure: url.protocol === 'https:', httpOnly: false });
      }
    } catch { /* Analytics must not interfere with Wix's response. */ }
  }
  if (url.pathname === '/api/auth/callback' && url.searchParams.has('error') && response.status >= 300 && response.status < 400) {
    try {
      const destination = new URL(response.headers.get('Location') || '/', url.origin);
      const nonce = destination.searchParams.get('_kixAuth');
      if (destination.origin === url.origin && nonce && /^[a-f0-9-]{36}$/.test(nonce)) {
        cookies.set('kix_analytics_auth_failed', nonce, { path: '/', maxAge: 60, sameSite: 'lax', secure: url.protocol === 'https:', httpOnly: false });
      }
    } catch { /* Preserve the managed callback response. */ }
  }
  if (url.pathname.startsWith('/api/auth/') || accountPaths.has(url.pathname)) {
    // Session-changing redirects must run again, including Wix's built-in callback.
    response.headers.set('Cache-Control', 'private, no-store');
    logServer({
      severityText: 'INFO',
      body: 'Member session response marked private',
      attributes: { route_type: url.pathname.startsWith('/api/auth/') ? 'auth_endpoint' : 'account_page' },
    });
    await flushServerLogs();
  }
  return response;
});
