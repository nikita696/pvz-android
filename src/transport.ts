// No runtime overrides from query parameters, storage or other websites.
const primary = 'https://pvz-android.vercel.app';
const relay = 'https://hukvhzcwaejwkexiutqk.supabase.co/functions/v1/pvz';

export function apiRoutes(webOrigin?: string, override?: string): string[] {
  if (override !== undefined) return [override.replace(/\/$/, '')];
  if (webOrigin === undefined) return [primary, relay];
  if (webOrigin === primary) return ['', relay];
  if (webOrigin === 'https://nikita696.github.io') return [relay];
  return [''];
}

const networkError = 'Не удалось подключиться. Проверьте интернет и попробуйте ещё раз.';

export class ApiRequestError extends Error {
  constructor(message: string, readonly status: number, readonly code: string) {
    super(message);
  }
}

type Payload = { error?: string; message?: string };

async function request(base: string, path: string, init: RequestInit, timeout: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(base + path, {
      ...init, signal: controller.signal, redirect: 'error', credentials: 'omit', cache: 'no-store',
    });
    // Include the body in the deadline. Some networks accept the connection
    // but stop delivering data after a few packets.
    const data = await response.json() as Payload;
    if (!data || typeof data !== 'object' || (!response.ok && typeof data.error !== 'string')) {
      throw new Error('Unexpected response');
    }
    return { status: response.status, ok: response.ok, data };
  } catch {
    throw new ApiRequestError(networkError, 0, 'NETWORK_ERROR');
  } finally {
    clearTimeout(timer);
  }
}

export function createTransport(routes: string[]) {
  let preferred = routes[0];

  async function read(headers?: Record<string, string>) {
    const candidates = [preferred, ...routes.filter(route => route !== preferred)];
    for (const [i, base] of candidates.entries()) {
      const last = i === candidates.length - 1;
      try {
        const result = await request(base, '/api/state', { headers }, last ? 14_000 : 4_500);
        if (result.ok || (result.status === 401 && result.data.error === 'UNAUTHORIZED')) {
          preferred = base;
          return result;
        }
        if (last) return result;
      } catch (reason) {
        if (last) throw reason;
      }
    }
    throw new ApiRequestError(networkError, 0, 'NETWORK_ERROR');
  }

  return {
    read,
    async post(path: '/api/state' | '/api/invites/claim', body: unknown, headers?: Record<string, string>) {
      // Before first login, check connectivity without sending the invite.
      if (path === '/api/invites/claim' && routes.length > 1) {
        const check = await read();
        if (check.status !== 401 || check.data.error !== 'UNAUTHORIZED') {
          throw new ApiRequestError(networkError, 0, 'NETWORK_ERROR');
        }
      }
      // A POST may have committed even if its response is lost. Never replay.
      return request(preferred, path, {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      }, 30_000);
    },
  };
}
