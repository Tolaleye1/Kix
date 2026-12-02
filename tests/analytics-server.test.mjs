import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
let serial = 0;
async function middleware() {
  const result = await build({ entryPoints: ['src/middleware.ts'], bundle: true, write: false, format: 'esm', platform: 'node', plugins: [{ name: 'boundary', setup(b) {
    b.onResolve({ filter: /^astro:middleware$/ }, () => ({ path: 'astro', namespace: 'test' }));
    b.onResolve({ filter: /posthog-server-logs$/ }, () => ({ path: 'logs', namespace: 'test' }));
    b.onLoad({ filter: /.*/, namespace: 'test' }, args => ({ contents: args.path === 'astro'
      ? 'export const defineMiddleware = f => f;'
      : 'export const logServer = () => {}; export const flushServerLogs = async () => {};' }));
  } }] });
  return import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text + `\n// ${serial++}`).toString('base64'));
}
const nonce = '12345678-1234-1234-1234-123456789012';
test('logout receipt is created only after a successful managed callback', async () => {
  const { onRequest } = await middleware(); const cookies = [];
  const response = await onRequest({ url: new URL('https://kix.test/api/auth/logout-callback'), cookies: { set: (...args) => cookies.push(args) } }, async () => new Response(null, { status: 302, headers: { Location: '/sign-in?_kixLogout=' + nonce } }));
  assert.equal(response.status, 302); assert.equal(cookies[0][0], 'kix_analytics_logout'); assert.equal(cookies[0][1], nonce);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
});
test('failed managed logout preserves retry response and creates no success receipt', async () => {
  const { onRequest } = await middleware(); const cookies = [];
  const response = await onRequest({ url: new URL('https://kix.test/api/auth/logout-callback'), cookies: { set: (...args) => cookies.push(args) } }, async () => { throw Error('SDK failure'); });
  assert.equal(response.status, 303); assert.equal(response.headers.get('Location'), '/account?logout=failed'); assert.deepEqual(cookies, []);
});
test('receipt cookie failure cannot replace successful auth response', async () => {
  const { onRequest } = await middleware();
  const response = await onRequest({ url: new URL('https://kix.test/api/auth/logout-callback'), cookies: { set: () => { throw Error('cookie failed'); } } }, async () => new Response(null, { status: 302, headers: { Location: '/sign-in?_kixLogout=' + nonce } }));
  assert.equal(response.status, 302);
});
test('cancelled OAuth records only a failure receipt', async () => {
  const { onRequest } = await middleware(); const cookies = [];
  await onRequest({ url: new URL('https://kix.test/api/auth/callback?error=access_denied'), cookies: { set: (...args) => cookies.push(args) } }, async () => new Response(null, { status: 302, headers: { Location: '/account?_kixAuth=' + nonce } }));
  assert.equal(cookies[0][0], 'kix_analytics_auth_failed'); assert.equal(cookies[0][1], nonce);
});
test('unrelated route errors still propagate', async () => {
  const { onRequest } = await middleware();
  await assert.rejects(onRequest({ url: new URL('https://kix.test/unrelated'), cookies: {} }, async () => { throw Error('original error'); }), /original error/);
});
async function serverLogger(mode) {
  globalThis.__loggerTestMode = mode;
  const result = await build({ entryPoints: ['src/posthog-server-logs.ts'], bundle: true, write: false, format: 'esm', platform: 'node',
    define: { 'import.meta.env.PUBLIC_POSTHOG_PROJECT_TOKEN': '"test"', 'import.meta.env.PUBLIC_POSTHOG_HOST': '"https://posthog.test"', 'import.meta.env.DEV': 'true', 'import.meta.env.PROD': 'false' },
    plugins: [{ name: 'otel', setup(b) {
      b.onResolve({ filter: /^@opentelemetry\// }, args => ({ path: args.path, namespace: 'test' }));
      b.onLoad({ filter: /.*/, namespace: 'test' }, () => ({ contents: `
        export class OTLPLogExporter {};
        export const resourceFromAttributes = value => value;
        export class BatchLogRecordProcessor {};
        export class LoggerProvider {
          constructor() { if(globalThis.__loggerTestMode === 'constructor') throw Error('failed'); }
          getLogger() { return { emit() { throw Error('failed emit'); } }; }
          forceFlush() { if(globalThis.__loggerTestMode === 'reject') return Promise.reject(Error('failed flush')); return new Promise(() => {}); }
        }` }));
    } }],
  });
  return import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text + `\n// ${serial++}`).toString('base64'));
}
test('logger initialization failures cannot break server startup', async () => {
  const mod = await serverLogger('constructor');
  assert.doesNotThrow(() => mod.logServer({ severityText: 'INFO', body: 'Member session response marked private', attributes: {} }));
  await mod.flushServerLogs();
});
test('logger emit and rejected flush cannot break the response', async () => {
  const mod = await serverLogger('reject');
  assert.doesNotThrow(() => mod.logServer({ severityText: 'INFO', body: 'Member session response marked private', attributes: {} }));
  await assert.doesNotReject(mod.flushServerLogs());
});
test('hung exporter is bounded rather than holding the response indefinitely', async () => {
  const mod = await serverLogger('hang'); const start = performance.now();
  await mod.flushServerLogs(); assert(performance.now() - start < 1000);
});
