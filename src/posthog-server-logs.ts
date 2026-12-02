import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { BatchLogRecordProcessor, LoggerProvider } from "@opentelemetry/sdk-logs";

const apiKey = import.meta.env.PUBLIC_POSTHOG_PROJECT_TOKEN;
const apiHost = import.meta.env.PUBLIC_POSTHOG_HOST;
const missingVariable = !apiKey?.trim()
  ? "PUBLIC_POSTHOG_PROJECT_TOKEN"
  : !apiHost?.trim()
    ? "PUBLIC_POSTHOG_HOST"
    : undefined;

if (missingVariable && !import.meta.env.PROD) {
  console.warn(
    `${missingVariable} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${missingVariable} is configured`,
  );
}

const logsEndpoint = !missingVariable ? `${apiHost!.replace(/\/$/, "")}/i/v1/logs` : undefined;

function createProvider(): LoggerProvider | undefined {
  if (!logsEndpoint) return undefined;
  try { return new LoggerProvider({
      resource: resourceFromAttributes({
        "service.name": "wix-astro-server",
        "deployment.environment": import.meta.env.DEV ? "development" : "production",
      }),
      processors: [
        new BatchLogRecordProcessor({
          exporter: new OTLPLogExporter({
            url: logsEndpoint,
            headers: { Authorization: `Bearer ${apiKey!}` },
            timeoutMillis: 200,
          }),
          maxQueueSize: 64,
          maxExportBatchSize: 64,
          exportTimeoutMillis: 250,
        }),
      ],
    }); } catch { return undefined; }
}
const provider = createProvider();

// Do not register this provider globally: only records emitted through this logger leave the app.
function createLogger() {
  try { return provider?.getLogger("wix-astro-posthog"); } catch { return undefined; }
}
const logger = createLogger();
export function logServer(record: {
  severityText: 'INFO' | 'WARN';
  body: 'Wix logout recovery response created' | 'Member session response marked private';
  attributes: Record<string, string>;
}): void {
  try { logger?.emit(record); } catch { /* Never replace an auth response with a telemetry error. */ }
}
/** Wix can stop work after a response. Attempt export before returning, with a strict time bound. */
export async function flushServerLogs(): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    if (!provider) return;
    await Promise.race([
      provider.forceFlush({ timeoutMillis: 250 }),
      new Promise<void>(resolve => { timer = setTimeout(resolve, 300); }),
    ]);
  } catch { /* Telemetry is best effort. */ }
  finally { if (timer) clearTimeout(timer); }
}
