import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

// Bundle production modules, replacing only the Wix network boundary. No real accounts or events.
let serial = 0;
async function fixture({ throwing = false, storageBlocked = false, configure = true } = {}) {
  const data = new Map();
  const events = [], calls = [], navigations = [];
  globalThis.window = { location: { href: 'https://kix.test/sign-in', origin: 'https://kix.test', assign: url => navigations.push(url) } };
  globalThis.document = { cookie: '' };
  globalThis.history = { state: null, replaceState: (_state, _title, path) => { window.location.href = new URL(path, window.location.origin).href; } };
  globalThis.sessionStorage = {
    getItem: key => { if (storageBlocked) throw Error('blocked'); return data.get(key) ?? null; },
    setItem: (key, value) => { if (storageBlocked) throw Error('blocked'); data.set(key, value); },
    removeItem: key => { if (storageBlocked) throw Error('blocked'); data.delete(key); },
  };
  const network = { member: null, hint: null, result: { state: 'SUCCESS', redirectUrl: '/managed-callback' }, logoutError: false };
  globalThis.__analyticsTestNetwork = network;
  const result = await build({
    stdin: { contents: `export * from './src/scripts/analytics'; export * from './src/scripts/analytics-auth'; export * from './src/scripts/analytics-privacy'; export * as store from './src/wix/members/member-store';`, resolveDir: process.cwd() },
    bundle: true, write: false, format: 'esm', platform: 'node',
    plugins: [{ name: 'mock-wix', setup(b) {
      b.onResolve({ filter: /^\.\/(auth|members)$/ }, args => args.importer.endsWith('member-store.ts') ? { path: args.path, namespace: 'test' } : undefined);
      b.onLoad({ filter: /.*/, namespace: 'test' }, args => ({ contents: args.path === './members'
        ? 'export const fetchCurrentMember = async () => globalThis.__analyticsTestNetwork.member;'
        : `const n = globalThis.__analyticsTestNetwork;
          export const loggedInHint = () => n.hint;
          export const loginMember = async (...args) => { n.args=args; return n.result; };
          export const registerMember = loginMember;
          export const verifyMemberEmail = loginMember;
          export const logoutMember = async (...args) => { n.logoutArgs=args; if(n.logoutError) throw Error('Wix failed'); };` }));
    } }],
  });
  const mod = await import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text + `\n// fixture ${serial++}`).toString('base64'));
  const sdk = {
    capture: (name, props) => { if (throwing) throw Error('SDK failed'); events.push({ name, props }); },
    identify: (id, props) => { if (throwing) throw Error('SDK failed'); calls.push(['identify', id, props]); },
    reset: () => { if (throwing) throw Error('SDK failed'); calls.push(['reset']); },
    captureException: error => { if (throwing) throw Error('SDK failed'); calls.push(['error', error.message]); },
    logger: { info: () => { if (throwing) throw Error('SDK failed'); } },
  };
  if (configure) mod.configureAnalytics(sdk);
  return { mod, network, data, events, calls, navigations, sdk };
}
const member = { id: 'member-123', loginEmail: 'person@example.test', displayName: 'Test Person' };
const names = f => f.events.map(e => e.name);

test('throwing analytics cannot prevent login redirect', async () => {
  const f = await fixture({ throwing: true });
  assert.equal((await f.mod.store.login('email', 'password')).state, 'SUCCESS');
  assert.deepEqual(f.navigations, ['/managed-callback']);
});
test('blocked storage cannot prevent signup redirect', async () => {
  const f = await fixture({ storageBlocked: true });
  assert.equal((await f.mod.store.register('email', 'password')).state, 'SUCCESS');
  assert.equal(f.network.args[3].returnTo, '/account');
  assert.equal(f.navigations.length, 1);
});
test('missing analytics configuration is a safe no-op', async () => {
  const f = await fixture(); f.mod.configureAnalytics();
  await f.mod.store.login('email', 'password');
  assert.equal(f.navigations.length, 1); assert.deepEqual(f.events, []);
});
test('restored member is identified but never counted as a login', async () => {
  const f = await fixture(); f.network.member = member;
  await f.mod.store.refreshMember(); await f.mod.store.refreshMember();
  assert.deepEqual(f.events, []); assert.equal(f.calls.length, 1);
  assert.deepEqual(f.calls[0], ['identify', member.id, { email: member.loginEmail, name: member.displayName }]);
});
test('password redirect waits for matching arrival and member, then emits once', async () => {
  const f = await fixture(); await f.mod.store.login('email', 'password');
  assert.deepEqual(names(f), ['member_login_started']);
  f.network.member = member; await f.mod.store.refreshMember();
  assert.deepEqual(names(f), ['member_login_started']);
  window.location.href = new URL(f.network.args[2].returnTo, window.location.origin).href;
  await f.mod.store.refreshMember(); await f.mod.store.refreshMember();
  assert.deepEqual(names(f), ['member_login_started', 'member_logged_in']);
  assert.equal(new URL(window.location.href).search, ''); assert.equal(f.data.size, 0);
});
test('Google completion is a login and never assumed to be a registration', async () => {
  const f = await fixture(); const id = f.mod.beginAuthOperation('login', 'google');
  window.location.href = 'https://kix.test/account?_kixAuth=' + id;
  f.mod.completeAuthentication(member); f.mod.completeAuthentication(member);
  assert.deepEqual(f.events, [{ name: 'member_logged_in', props: { method: 'google' } }]);
});
test('signup verification continuation counts registration and verification once', async () => {
  const f = await fixture(); f.network.result = { state: 'EMAIL_VERIFICATION_REQUIRED' };
  await f.mod.store.register('email', 'password'); const destination = f.network.args[3].returnTo;
  f.network.result = { state: 'SUCCESS', redirectUrl: '/managed-callback' };
  await f.mod.store.verifyEmail('sensitive-code');
  assert(!names(f).includes('member_registered'));
  window.location.href = new URL(destination, window.location.origin).href;
  f.network.member = member; await f.mod.store.refreshMember(); await f.mod.store.refreshMember();
  assert.deepEqual(names(f), ['member_registration_submitted', 'member_registration_pending', 'member_email_verified', 'member_registered', 'member_logged_in']);
  assert(!JSON.stringify(f.events).includes('sensitive-code'));
});
test('owner approval remains pending rather than inventing completion', async () => {
  const f = await fixture(); f.network.result = { state: 'OWNER_APPROVAL_REQUIRED' };
  await f.mod.store.register('email', 'password'); f.network.member = member; await f.mod.store.refreshMember();
  assert.deepEqual(names(f), ['member_registration_submitted', 'member_registration_pending']);
  assert.equal(f.data.size, 0);
});
test('failed credentials use a reason enum and never send raw messages', async () => {
  const f = await fixture(); f.network.result = { state: 'FAILURE', errorCode: 'invalidPassword', error: 'secret@example.test' };
  await f.mod.store.login('email', 'password');
  assert.deepEqual(f.events.at(-1).props, { operation: 'login', method: 'password', reason: 'invalid_credentials' });
  assert(!JSON.stringify(f.events).includes('secret')); assert.equal(f.data.size, 0);
});
test('failed logout restores member state and never emits completed logout', async () => {
  const f = await fixture({ throwing: true }); f.mod.store.hydrateMember(member); f.network.logoutError = true;
  await assert.rejects(f.mod.store.logout('/sign-in'), /Wix failed/);
  assert.equal(f.mod.store.getMemberState().member.id, member.id);
  assert.equal(f.mod.store.getMemberState().loggedIn, true);
});
test('null member read and a URL marker are not proof of logout', async () => {
  const f = await fixture(); f.mod.store.hydrateMember(member); await f.mod.store.logout('/sign-in');
  window.location.href = 'https://kix.test/sign-in?_kixLogout=' + f.network.logoutArgs[1];
  await f.mod.store.refreshMember();
  assert.deepEqual(names(f), ['member_logout_started']); assert(!f.calls.some(c => c[0] === 'reset'));
});
test('matching callback receipt completes logout once before identity reset', async () => {
  const f = await fixture(); f.mod.store.hydrateMember(member); await f.mod.store.logout('/sign-in');
  document.cookie = 'kix_analytics_logout=' + f.network.logoutArgs[1];
  f.mod.completeLogout(); f.mod.completeLogout();
  assert.deepEqual(names(f), ['member_logout_started', 'member_logged_out']);
  assert.equal(f.calls.at(-1)[0], 'reset'); assert.equal(f.data.size, 0);
});
test('logout recovery arrival emits failure once without clearing identity', async () => {
  const f = await fixture(); f.mod.beginAuthOperation('logout'); window.location.href = 'https://kix.test/account?logout=failed';
  f.mod.failLogoutArrival(); f.mod.failLogoutArrival();
  assert.deepEqual(names(f), ['member_authentication_failed']); assert(!f.calls.some(c => c[0] === 'reset'));
});
test('confirmed logout resets identity even when tab storage is blocked', async () => {
  const f = await fixture({ storageBlocked: true });
  document.cookie = 'kix_analytics_logout=12345678-1234-1234-1234-123456789012';
  f.mod.completeLogout();
  assert.deepEqual(f.events, []); assert.equal(f.calls.at(-1)[0], 'reset');
});
test('expired operation cannot be counted by later unrelated login', async () => {
  const f = await fixture(); const id = f.mod.beginAuthOperation('login');
  const key = [...f.data.keys()][0]; const p = JSON.parse(f.data.get(key)); p.created -= 900001; f.data.set(key, JSON.stringify(p));
  window.location.href = 'https://kix.test/account?_kixAuth=' + id;
  f.mod.completeAuthentication(member); assert.deepEqual(f.events, []);
});
test('OAuth failure receipt prevents a completion event even if a member is subsequently available', async () => {
  const f = await fixture(); const id = f.mod.beginAuthOperation('login', 'google');
  window.location.href = 'https://kix.test/account?_kixAuth=' + id;
  document.cookie = 'kix_analytics_auth_failed=' + id;
  f.mod.failAuthenticationArrival(); f.mod.completeAuthentication(member);
  assert.deepEqual(names(f), ['member_authentication_failed']);
  assert.equal(f.events[0].props.method, 'google');
});
test('SDK startup queue retains outcome ordering', async () => {
  const f = await fixture({ configure: false });
  f.mod.identifyMember(member); f.mod.track('member_logged_out', {}); f.mod.resetIdentity();
  assert.equal(f.events.length, 0); f.mod.configureAnalytics(f.sdk);
  assert.deepEqual(names(f), ['member_logged_out']); assert.equal(f.calls[0][0], 'identify'); assert.equal(f.calls[1][0], 'reset');
});
test('sanitization removes URL input and secrets while preserving approved identity and ingestion token', async () => {
  const f = await fixture();
  const value = f.mod.sanitizeAnalyticsEvent({ event: '$identify', properties: {
    token: 'public-project-token', $current_url: 'https://kix.test/account?code=secret#token',
    $referrer: 'https://external.test/private/person?email=secret', utm_source: 'secret',
    password: 'secret', captchaToken: 'secret', $set: { email: member.loginEmail, name: member.displayName },
    $set_once: { $initial_utm_source: 'secret' },
  } });
  assert.equal(value.properties.$current_url, 'https://kix.test/account');
  assert.equal(value.properties.$referrer, 'https://external.test');
  assert.deepEqual(value.properties.$set, { email: member.loginEmail, name: member.displayName });
  assert.equal(value.properties.token, 'public-project-token'); assert(!JSON.stringify(value).includes('secret'));
});
test('exception payload retains stack location but drops messages and source context', async () => {
  const f = await fixture();
  const value = f.mod.sanitizeAnalyticsEvent({ event: '$exception', properties: {
    $exception_message: 'secret', $exception_other: 'secret',
    $exception_list: [{ value: 'secret', stacktrace: { frames: [{ filename: 'https://kix.test/app.js?secret', lineno: 12, colno: 3, context_line: 'secret' }] } }],
  } });
  assert(!JSON.stringify(value).includes('secret')); assert.equal(value.properties.$exception_list[0].stacktrace.frames[0].lineno, 12);
});
test('lifecycle logs override automatic URL context and allow only known attributes', async () => {
  const f = await fixture();
  const value = f.mod.sanitizeLifecycleLog({ body: 'member authentication completed', attributes: { action: 'login', redirected: true, password: 'secret' } }, 'https://kix.test/sign-in?code=secret#secret');
  assert.equal(value.attributes['url.full'], 'https://kix.test/sign-in'); assert(!JSON.stringify(value).includes('secret'));
  assert.equal(f.mod.sanitizeLifecycleLog({ body: 'arbitrary console text' }, 'https://kix.test'), null);
});
