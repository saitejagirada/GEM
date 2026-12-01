/**
 * Shared Hard-Timeout HTTP Utility & Zero-PII Endpoint Health Tracker
 *
 * Wraps BOTH `fetch()` header resolution AND `response.text()` body streaming
 * inside a single `Promise.race` + `AbortController` ceiling. On React Native
 * Android (OkHttp), stalled chunked responses can hang `response.text()` forever
 * if the timer is cleared early — this guarantees deterministic termination on
 * flaky 4G/5G networks across all GeM public clients.
 *
 * Also tracks lightweight, strictly zero-PII endpoint health metadata (host,
 * last HTTP status, latency, timestamp) for HelpScreen's diagnostic snapshot.
 */

export interface HardTimeoutResponse {
  ok: boolean;
  status: number;
  contentType: string;
  text: string;
  headers: Headers;
}

export interface EndpointHealthRecord {
  host: string;
  lastStatus: number | 'TIMEOUT' | 'NETWORK_ERR';
  ok: boolean;
  latencyMs: number;
  checkedAtIso: string;
}

const endpointHealthMap = new Map<string, EndpointHealthRecord>();

function extractHost(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return 'unknown';
  }
}

export function recordEndpointHealth(
  url: string,
  status: number | 'TIMEOUT' | 'NETWORK_ERR',
  ok: boolean,
  latencyMs: number
): void {
  const host = extractHost(url);
  endpointHealthMap.set(host, {
    host,
    lastStatus: status,
    ok,
    latencyMs: Math.max(0, Math.round(latencyMs)),
    checkedAtIso: new Date().toISOString(),
  });
}

export function getEndpointHealthSnapshot(): EndpointHealthRecord[] {
  return Array.from(endpointHealthMap.values()).sort((a, b) => a.host.localeCompare(b.host));
}

export function resetEndpointHealthForTests(): void {
  endpointHealthMap.clear();
}

export async function fetchWithHardTimeout(
  url: string,
  init: Omit<RequestInit, 'signal'> = {},
  timeoutMs: number = 12000,
  options?: { readBodyOnError?: boolean }
): Promise<HardTimeoutResponse> {
  const startedAt = Date.now();
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let timedOut = false;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      try {
        controller.abort();
      } catch {
        // Ignore abort errors
      }
      reject(new Error(`Request timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });

  try {
    const result = await Promise.race([
      (async () => {
        const resp = await fetch(url, {
          ...init,
          signal: controller.signal,
        });
        const contentType = resp.headers?.get?.('content-type') || '';
        const shouldReadBody = resp.ok || Boolean(options?.readBodyOnError);
        const text = shouldReadBody ? await resp.text() : '';
        return {
          ok: resp.ok,
          status: resp.status,
          contentType,
          text,
          headers: resp.headers,
        };
      })(),
      timeoutPromise,
    ]);

    recordEndpointHealth(url, result.status, result.ok, Date.now() - startedAt);
    return result;
  } catch (err) {
    recordEndpointHealth(
      url,
      timedOut ? 'TIMEOUT' : 'NETWORK_ERR',
      false,
      Date.now() - startedAt
    );
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
