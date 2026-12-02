/** The only application entry point for PostHog. Nothing here may interrupt the UI. */
export type AuthMethod = 'password' | 'google';
export type AuthOperation = 'login' | 'register' | 'verify_email' | 'logout' | 'recovery';
export type FailureReason = 'invalid_credentials' | 'email_exists' | 'verification_failed' | 'verification_expired' | 'captcha' | 'service_error' | 'unknown';
type Method = { method: AuthMethod };
export interface AnalyticsEvents {
  product_clicked: { page: 'home'; product_id: string; product_slug: string; section: 'new_arrivals' | 'popular'; position: number; interaction: 'image' | 'name' | 'bag'; destination_state: 'coming_soon' };
  promotion_clicked: { page: 'home'; promotion_id: string; placement: 'hero' | 'collection' | 'category' | 'view_all'; position: number; product_id?: string; category_id?: string; destination_state: 'coming_soon' | 'in_page' };
  member_login_started: Method;
  member_logged_in: Method;
  member_registration_submitted: { method: 'password' };
  member_registration_pending: { reason: 'email_verification' | 'owner_approval' };
  member_registered: { method: 'password' };
  member_email_verified: { method: 'password' };
  member_logout_started: Record<string, never>;
  member_logged_out: Record<string, never>;
  member_authentication_failed: { operation: AuthOperation; method: AuthMethod; reason: FailureReason };
  member_recovery_requested: Record<string, never>;
  member_recovery_accepted: Record<string, never>;
}
export interface AnalyticsClient {
  capture: (event: string, properties?: Record<string, unknown>) => unknown;
  identify: (id: string, properties: Record<string, string>) => unknown;
  reset: () => unknown;
  captureException?: (error: Error, properties?: Record<string, unknown>) => unknown;
  logger?: { info: (message: string, attributes: Record<string, string | boolean>) => unknown };
}

let client: AnalyticsClient | undefined;
let configured = false;
let identified: string | null = null;
const pending: Array<(sdk: AnalyticsClient) => void> = [];
function safely(action: (sdk: AnalyticsClient) => void): void {
  try {
    if (client) action(client);
    else if (!configured && typeof window !== 'undefined' && pending.length < 50) pending.push(action);
  } catch { /* Analytics must never change authentication or page behavior. */ }
}
export function configureAnalytics(value?: AnalyticsClient): void {
  client = value;
  configured = true;
  for (const action of pending.splice(0)) safely(action);
}
export function track<K extends keyof AnalyticsEvents>(event: K, properties: AnalyticsEvents[K]): void {
  safely(sdk => { sdk.capture(event, properties); });
}
export function identifyMember(member: { id: string; loginEmail?: string; displayName?: string } | null): void {
  if (!member?.id) return;
  safely(sdk => {
    if (identified === member.id) return;
    if (identified && identified !== member.id) sdk.reset();
    sdk.identify(member.id, {
      ...(member.loginEmail ? { email: member.loginEmail } : {}),
      ...(member.displayName ? { name: member.displayName } : {}),
    });
    identified = member.id;
  });
}
export function resetIdentity(): void {
  safely(sdk => { sdk.reset(); });
  identified = null;
}
export function logLifecycle(message: 'member authentication completed' | 'member logout started', attributes: Record<string, string | boolean>): void {
  safely(sdk => { sdk.logger?.info(message, attributes); });
}
/** Never forward SDK errors, their messages, causes, or circular request metadata. */
export function reportAuthException(operation: AuthOperation): void {
  safely(sdk => { sdk.captureException?.(new Error(`Account operation failed: ${operation}`), { operation }); });
}
export function failureReason(code?: string): FailureReason {
  if (['invalidCredentials', 'invalidEmail', 'invalidPassword'].includes(code || '')) return 'invalid_credentials';
  if (code === 'emailAlreadyExists') return 'email_exists';
  if (code === 'VERIFICATION_FAILED') return 'verification_failed';
  if (code === 'VERIFICATION_STATE_EXPIRED') return 'verification_expired';
  if (['missingCaptchaToken', 'invalidCaptchaToken', 'captchaRequired'].includes(code || '')) return 'captcha';
  if (code === 'AUTH_SERVICE_ERROR') return 'service_error';
  return 'unknown';
}
