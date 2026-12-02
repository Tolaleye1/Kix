import type { APIRoute } from 'astro';
import { proxyPostHog } from '../../server/posthog-proxy';

export const ALL: APIRoute = ({ request }) => {
  // Wix's edge supplies CF-Connecting-IP; never forward the browser's cookies
  // or an arbitrary X-Forwarded-For chain.
  return proxyPostHog(request, request.headers.get('cf-connecting-ip') ?? undefined);
};
