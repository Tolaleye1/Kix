import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
const built = await build({ entryPoints: ['src/server/posthog-proxy.ts'], bundle: true, write: false, format: 'esm', platform: 'node' });
const { proxyPostHog } = await import('data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].text).toString('base64'));

for (const [path, upstream] of [['/static/a.js', 'us-assets.i.posthog.com'], ['/array/token/config.js', 'us-assets.i.posthog.com'], ['/flags/?v=2', 'us.i.posthog.com'], ['/i/v1/logs', 'us.i.posthog.com'], ['/e/?ip=1', 'us.i.posthog.com']]) {
  test(`routes ${path} with query intact`, async () => {
    const result = await proxyPostHog(new Request('https://kix.test/e' + path), '192.0.2.1', async (url, init) => {
      assert.equal(url.host, upstream); assert.equal(url.pathname + url.search, path);
      assert.equal(init.headers.get('host'), upstream);
      assert.equal(init.headers.get('x-forwarded-for'), '192.0.2.1');
      assert.equal(init.redirect, 'manual');
      return new Response('asset', { headers: { 'Content-Type': 'application/javascript', 'Set-Cookie': 'private=value' } });
    });
    assert.equal(await result.text(), 'asset');
    assert.equal(result.headers.get('set-cookie'), null);
    assert.equal(result.headers.get('cache-control'), 'no-store');
  });
}
test('compressed POST bytes and PostHog headers survive; site secrets do not', async () => {
  const bytes = gzipSync(Buffer.from('{"event":"not-sent-to-real-server"}'));
  const response = await proxyPostHog(new Request('https://kix.test/e/i/v1/capture', {
    method: 'POST', body: bytes, headers: { cookie: 'wix=secret', authorization: 'Bearer phc_test', 'x-site-secret': 'secret', 'content-encoding': 'gzip', 'content-type': 'application/json', 'posthog-request-id': 'test', 'user-agent': 'test-client' },
  }), undefined, async (_url, init) => {
    assert.deepEqual(Buffer.from(await new Response(init.body).arrayBuffer()), bytes);
    for (const [name, value] of [['content-encoding','gzip'], ['posthog-request-id','test'], ['authorization','Bearer phc_test']]) assert.equal(init.headers.get(name), value);
    assert.equal(init.headers.get('cookie'), null); assert.equal(init.headers.get('x-site-secret'), null);
    return new Response('retry', { status: 429, headers: { 'retry-after': '8' } });
  });
  assert.equal(response.status, 429); assert.equal(response.headers.get('retry-after'), '8'); assert.equal(await response.text(), 'retry');
});
test('strips application authorization and caller supplied forwarding chain', async () => {
  await proxyPostHog(new Request('https://kix.test/e/flags/', { headers: { authorization: 'Bearer wix-session', 'x-forwarded-for': 'spoofed' } }), undefined, async (_url, init) => {
    assert.equal(init.headers.get('authorization'), null); assert.equal(init.headers.get('x-forwarded-for'), null); return new Response('{}');
  });
});
test('URL-shaped paths cannot change the upstream origin', async () => {
  for (const path of ['/e//evil.test/a', '/e/https://evil.test', '/e/%2f%2fevil.test/a']) {
    await proxyPostHog(new Request('https://kix.test' + path), undefined, async url => { assert.equal(url.origin, 'https://us.i.posthog.com'); return new Response('{}'); });
  }
});
test('unsupported methods and non-proxy paths do not make upstream requests', async () => {
  const transport = async () => { throw Error('must not call'); };
  assert.equal((await proxyPostHog(new Request('https://kix.test/e/x', { method: 'DELETE' }), undefined, transport)).status, 405);
  assert.equal((await proxyPostHog(new Request('https://kix.test/account'), undefined, transport)).status, 404);
});
test('network errors, aborts and redirects fail without leaking upstream locations', async () => {
  for (const transport of [async () => { throw Error('network'); }, async () => { throw new DOMException('timeout','TimeoutError'); }, async () => new Response(null, { status: 302, headers: { location: 'https://evil.test' } })]) {
    const response = await proxyPostHog(new Request('https://kix.test/e/x'), undefined, transport);
    assert.equal(response.status, 502); assert.equal(response.headers.get('location'), null);
  }
});
test('64 MiB streams pass without buffering or mutation in the proxy', async () => {
  let remaining = 64;
  const body = new ReadableStream({ pull(controller) { if (!remaining--) controller.close(); else controller.enqueue(new Uint8Array(1024 * 1024)); } });
  const response = await proxyPostHog(new Request('https://kix.test/e/test', { method: 'POST', body, duplex: 'half' }), undefined, async (_url, init) => {
    let bytes = 0; for await (const chunk of init.body) bytes += chunk.length;
    assert.equal(bytes, 64 * 1024 * 1024); return new Response('ok');
  });
  assert.equal(response.status, 200);
});
