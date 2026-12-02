// Fixed upstreams: no caller-controlled destination or application credentials.
const INGESTION = 'https://us.i.posthog.com';
const ASSETS = 'https://us-assets.i.posthog.com';
const forwarded = new Set(['content-type', 'content-encoding', 'user-agent']);

export async function proxyPostHog(request: Request, clientIp?: string, transport: typeof fetch = fetch): Promise<Response> {
  const failure = (status: number) => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
  if (request.method !== 'GET' && request.method !== 'POST') {
    return new Response(null, { status: 405, headers: { Allow: 'GET, POST', 'Cache-Control': 'no-store' } });
  }
  const incoming = new URL(request.url);
  if (!incoming.pathname.startsWith('/e/')) return failure(404);
  const path = incoming.pathname.slice(2);
  const target = new URL(path.startsWith('/static/') || path.startsWith('/array/') ? ASSETS : INGESTION);
  // Assign pathname, never resolve an untrusted URL against an upstream origin.
  target.pathname = path;
  target.search = incoming.search;
  const headers = new Headers();
  request.headers.forEach((value, name) => {
    if (forwarded.has(name) || name.startsWith('posthog-')) headers.set(name, value);
  });
  const authorization = request.headers.get('authorization');
  if (authorization && /^Bearer ph[cxs]_[A-Za-z0-9_-]+$/.test(authorization)) headers.set('Authorization', authorization);
  if (clientIp) headers.set('X-Forwarded-For', clientIp);
  headers.set('Host', target.host);
  // Both local Node and Wix can return decoded fetch bodies. Request identity
  // upstream so the response is portable without buffering or double compression.
  headers.set('Accept-Encoding', 'identity');
  try {
    const init: RequestInit & { duplex: 'half' } = {
      method: request.method, headers, redirect: 'manual',
      body: request.method === 'POST' ? request.body : undefined,
      duplex: 'half', signal: AbortSignal.timeout(10_000),
    };
    const upstream = await transport(target, init);
    // A redirect must never send the browser to an unproxied analytics origin.
    if (upstream.status >= 300 && upstream.status < 400) {
      await upstream.body?.cancel();
      return failure(502);
    }
    const responseHeaders = new Headers({ 'Cache-Control': 'no-store' });
    for (const name of ['content-type', 'retry-after']) {
      const value = upstream.headers.get(name);
      if (value) responseHeaders.set(name, value);
    }
    // Streaming fetch bodies are decoded by the runtime. Deliberately omit
    // upstream Content-Encoding/Length, Set-Cookie, and application headers.
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
  } catch {
    return failure(502);
  }
}
