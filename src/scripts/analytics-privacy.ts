/** Pure sanitizer shared by SDK configuration and regression tests. */
export function safeAnalyticsUrl(value: string): string {
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol)) return '[redacted]';
    // Referrers can carry personal information in path segments too.
    return url.origin + (url.pathname.startsWith('/api/auth/') ? '/api/auth/' : url.pathname.replace(/[^/]*@[^/]*/g, '[redacted]'));
  } catch { return '[redacted]'; }
}
export function sanitizeLifecycleLog(record: { body: string; attributes?: Record<string, unknown> }, currentUrl: string) {
  if (!['member authentication completed', 'member logout started'].includes(record.body)) return null;
  const action = record.attributes?.action;
  return {
    body: record.body,
    attributes: {
      // Explicitly override the SDK's automatic raw url.full attribute.
      'url.full': safeAnalyticsUrl(currentUrl),
      ...(typeof action === 'string' && ['login', 'register', 'member_logout_started'].includes(action) ? { action } : {}),
      ...(typeof record.attributes?.redirected === 'boolean' ? { redirected: record.attributes.redirected } : {}),
    },
  };
}
export function sanitizeAnalyticsEvent<T extends { event: string; properties?: Record<string, any> }>(event: T): T | null {
  try {
    const scrub = (value: unknown, key = '', depth = 0): unknown => {
      if (depth > 12) return '[redacted]';
      if (/^(\$initial_)?(utm_|gclid|fbclid|msclkid)/i.test(key)) return undefined;
      // `token` is PostHog's public project token, required by its capture protocol.
      if (/password|captcha|access.?token|refresh.?token|session.?token|authorization|cookie|verification.?code|search.?term/i.test(key)) return undefined;
      if (typeof value === 'string') {
        if (/url|referrer|href|pathname|initial_pathname/i.test(key)) {
          if (key.includes('referrer')) { try { return new URL(value).origin; } catch { return ''; } }
          return value.startsWith('/') ? value.split(/[?#]/)[0] : safeAnalyticsUrl(value);
        }
        return value;
      }
      if (Array.isArray(value)) return value.map(item => scrub(item, key, depth + 1));
      if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrub(v, k, depth + 1)]).filter(([, v]) => v !== undefined));
      return value;
    };
    const properties = scrub(event.properties || {}) as Record<string, any>;
    if (event.event === '$exception') {
      // Exception messages and source context can contain user input. Retain stack locations only.
      const exceptions = properties.$exception_list;
      for (const key of Object.keys(properties)) if (key.startsWith('$exception')) delete properties[key];
      properties.$exception_list = (Array.isArray(exceptions) ? exceptions : []).map((item: any) => ({
        type: 'Error', value: 'Application error (details masked)',
        stacktrace: { frames: (item.stacktrace?.frames || []).map((frame: any) => ({
          filename: typeof frame.filename === 'string' ? safeAnalyticsUrl(frame.filename) : undefined,
          lineno: frame.lineno, colno: frame.colno,
        })) },
      }));
    }
    return { ...event, properties };
  } catch { return null; }
}
