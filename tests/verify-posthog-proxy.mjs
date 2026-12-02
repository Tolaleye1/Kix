// Safe hosted checks: flags/config do not create analytics events.
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
const origin = process.argv[2];
assert(origin?.startsWith('https://'), 'Pass the preview or live HTTPS origin');
const token = (await readFile('.env.local', 'utf8')).match(/^PUBLIC_POSTHOG_PROJECT_TOKEN=(.+)$/m)?.[1].trim().replace(/^["']|["']$/g, '');
assert(token, 'Public project token required');
const results = [];
async function check(name, path, options, verify) {
  const response = await fetch(origin + path, { ...options, redirect: 'manual', signal: AbortSignal.timeout(120000) });
  const body = await response.text();
  const result = { name, status: response.status, contentType: response.headers.get('content-type'), bytes: body.length };
  results.push(result); console.log(JSON.stringify(result));
  assert.equal(response.status, 200, `${name}: HTTP ${response.status}; response prefix ${body.slice(0,150)}`);
  verify(body, response);
}
try {
  await check('SDK configuration', `/e/array/${token}/config.js`, {}, (body, response) => {
    assert.match(response.headers.get('content-type'), /javascript/); assert(!body.startsWith('<!DOCTYPE'));
  });
  await check('SDK asset', '/e/static/array.js', {}, (body, response) => { assert.match(response.headers.get('content-type'), /javascript/); assert(body.length > 1000); });
  await check('flags', '/e/flags/?v=2', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ api_key: token, distinct_id: 'proxy-check' }) }, body => { assert('flags' in JSON.parse(body)); });
  if (process.argv.includes('--transport')) {
    const small = gzipSync(Buffer.from('Kix transport verification only'));
    await check('compressed transport and credentials', '/e/transport-probe-09-c61e', { method: 'POST', headers: { 'Content-Encoding': 'gzip', Cookie: 'probe=not-a-secret', Authorization: 'Bearer application-probe' }, body: small }, body => {
      const result = JSON.parse(body); assert.equal(result.bytes, small.length); assert.deepEqual(result.firstBytes, [...small.subarray(0,16)]); assert.equal(result.encoding,'gzip'); assert.equal(result.cookieForwarded,false); assert.equal(result.appAuthorizationForwarded,false);
    });
    await check('64 MiB transport', '/e/transport-probe-09-c61e', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: Buffer.alloc(64 * 1024 * 1024, 9) }, body => { assert.equal(JSON.parse(body).bytes, 64 * 1024 * 1024); });
  }
} finally {
  await mkdir('artifacts/09-posthog-proxy', { recursive: true });
  await writeFile(`artifacts/09-posthog-proxy/${process.argv.includes('--transport') ? 'preview' : 'live'}-routing.json`, JSON.stringify({ origin, results }, null, 2));
}
