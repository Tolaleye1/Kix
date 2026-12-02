import { mkdir, readdir, writeFile } from 'node:fs/promises';
const origin = process.argv[2];
const report = [];
const sdkFile = (await readdir('dist/_astro')).find(name => name.startsWith('posthog.astro_'));
for (const path of ['/', '/e/flags/?v=2', '/e/static/array.js', '/_astro/' + sdkFile]) {
  const response = await fetch(origin + path, { redirect: 'manual' });
  const body = await response.text();
  const result = { path, status: response.status, requestId: response.headers.get('x-wix-request-id'), location: response.headers.get('location'), title: body.match(/<title>(.*?)<\/title>/)?.[1], diagnostic: body.match(/<pre[^>]*>([\s\S]*?)<\/pre>/)?.[1], scripts: [...body.matchAll(/src="([^" ]+\.js)"/g)].map(m=>m[1]) };
  report.push(result); console.log(JSON.stringify(result));
}
await mkdir('artifacts/09-posthog-proxy', { recursive: true });
await writeFile('artifacts/09-posthog-proxy/preview-diagnosis.json', JSON.stringify({ origin, time: new Date().toISOString(), report }, null, 2));
