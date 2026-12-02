import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
const directory = 'artifacts/08-posthog';
await mkdir(directory, { recursive: true });
const targets = await (await fetch('http://127.0.0.1:9223/json')).json();
const target = targets.find(t => t.type === 'page');
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
let seq = 0;
const waiting = new Map(), exceptions = [], report = [];
ws.addEventListener('message', ({ data }) => {
  const message = JSON.parse(data);
  if (message.id) { const p = waiting.get(message.id); waiting.delete(message.id); message.error ? p.reject(message.error) : p.resolve(message.result); }
  if (message.method === 'Runtime.exceptionThrown') exceptions.push(message.params.exceptionDetails.text);
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq; waiting.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params }));
  setTimeout(() => { if (waiting.has(id)) { waiting.delete(id); reject(Error('Timeout: ' + method)); } }, 60000).unref();
});
const run = async expression => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw Error(r.exceptionDetails.text); return r.result.value;
};
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function navigate(path) {
  await send('Page.navigate', { url: 'http://localhost:4321' + path });
  let ready = false;
  for (let i = 0; i < 120; i++) {
    await sleep(500);
    ready = await run(`location.pathname === ${JSON.stringify(path)} && !!document.querySelector('main') && !document.querySelector('[data-account-action="submit"]:disabled')`);
    if (ready) break;
  }
  assert(ready, `Page ready: ${path}`); await sleep(1200);
}
try {
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Network.setBlockedURLs', { urls: ['*posthog.com/*', '*i.posthog.com/*'] });
  if (process.argv.includes('--interaction-only')) report.push(...JSON.parse(await readFile(`${directory}/browser-report.json`, 'utf8')).checks);
  for (const width of process.argv.includes('--interaction-only') ? [] : [1440, 390]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: width === 390 });
    for (const path of ['/sign-in', '/create-account', '/forgot-password', '/privacy']) {
      await navigate(path);
      assert.equal(await run('document.documentElement.scrollWidth <= innerWidth'), true, `No overflow: ${path}, ${width}`);
      if (path === '/privacy') assert(await run(`document.querySelector('main').textContent.includes('PostHog')`));
      else {
        await run(`document.querySelector('[data-account-action="submit"]').click()`);
        assert(await run(`!!document.querySelector('[aria-invalid="true"]')`), `Validation works: ${path}`);
        assert.equal(await run(`document.querySelector('[data-account-action="submit"]').disabled`), false);
      }
      await run(`document.querySelector('astro-dev-toolbar')?.remove(); window.scrollTo(0, document.body.scrollHeight)`);
      await sleep(700); await run('window.scrollTo(0, 0)');
      const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
      await writeFile(`${directory}/${path.slice(1)}-${width}.png`, Buffer.from(data, 'base64'));
      report.push({ path, width, noOverflow: true, analyticsBlocked: true, controlsReady: true });
      console.log(`PASS ${path} at ${width}px, PostHog blocked`);
    }
  }
  await navigate('/sign-in');
  await run(`(async () => {
    const analytics = await import('/src/scripts/analytics.ts');
    analytics.configureAnalytics({capture(){throw Error('Simulated PostHog failure')},identify(){throw Error('Simulated PostHog failure')},reset(){throw Error('Simulated PostHog failure')}});
    const originalFetch = window.fetch;
    window.fetch = (input, init) => String(input) === '/api/auth/login' ? Promise.resolve(new Response(JSON.stringify({loginState:'FAILURE',errorCode:'invalidPassword'}),{status:422,headers:{'Content-Type':'application/json'}})) : originalFetch(input, init);
    const email = document.querySelector('#email'); email.value = 'browser-test@example.test';
    const password = document.querySelector('#password'); password.value = 'not-a-real-password';
    document.querySelector('[data-account-action="submit"]').click();
  })()`);
  await sleep(1000);
  assert.equal(await run(`document.querySelector('[data-account-action="submit"]').disabled`), false);
  assert(await run(`document.querySelector('[data-account-result]').textContent.includes('Wrong password')`));
  report.push({ path: '/sign-in', throwingAnalytics: true, mockedRejectedLogin: true, controlsRecovered: true });
  console.log('PASS rejected login remains usable with throwing analytics');
  await writeFile(`${directory}/browser-report.json`, JSON.stringify({ checks: report, exceptions }, null, 2));
  assert.deepEqual(exceptions, [], 'No uncaught browser exceptions');
} finally { ws.close(); }
