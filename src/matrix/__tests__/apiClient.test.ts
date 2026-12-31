import { expect, test } from 'bun:test';
import { apiRequest, setUnauthorizedHandler } from '../../services/apiClient.ts';
import { moduleFetch } from '../../services/modulesApi.ts';

const originalFetch = globalThis.fetch;
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');

function installBrowserGlobals(): void {
  Object.defineProperty(globalThis, 'window', { configurable: true, value: globalThis });
}

function restoreBrowserGlobals(): void {
  globalThis.fetch = originalFetch;
  setUnauthorizedHandler(null);
  if (originalWindow) {
    Object.defineProperty(globalThis, 'window', originalWindow);
  } else {
    delete (globalThis as { window?: unknown }).window;
  }
}

function jsonResponse(status: number, payload: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => 'application/json' },
    json: async () => payload,
  } as unknown as Response;
}

test('authenticated 401 clears the session handler but login 401 does not', async () => {
  installBrowserGlobals();
  let unauthorizedCalls = 0;
  setUnauthorizedHandler(() => {
    unauthorizedCalls += 1;
  });
  globalThis.fetch = (async () =>
    jsonResponse(401, { error: { code: 'invalid_session', message: 'Session expirée' } })) as typeof fetch;

  try {
    await expect(apiRequest('/protected', { token: 'token' })).rejects.toMatchObject({ status: 401 });
    expect(unauthorizedCalls).toBe(1);

    await expect(apiRequest('/login', { method: 'POST', body: {} })).rejects.toMatchObject({
      status: 401,
    });
    expect(unauthorizedCalls).toBe(1);
  } finally {
    restoreBrowserGlobals();
  }
});

test('async unauthorized cleanup is awaited before the 401 is returned', async () => {
  installBrowserGlobals();
  let cleaned = false;
  setUnauthorizedHandler(async () => {
    await Promise.resolve();
    cleaned = true;
  });
  globalThis.fetch = (async () =>
    jsonResponse(401, { error: { code: 'invalid_session', message: 'Session expirée' } })) as typeof fetch;

  try {
    await expect(apiRequest('/protected', { token: 'token' })).rejects.toMatchObject({ status: 401 });
    expect(cleaned).toBe(true);
  } finally {
    restoreBrowserGlobals();
  }
});

test('module API 401 invokes the same session cleanup handler', async () => {
  installBrowserGlobals();
  let cleanupCalls = 0;
  setUnauthorizedHandler(() => {
    cleanupCalls += 1;
  });
  globalThis.fetch = (async () =>
    jsonResponse(401, { error: { code: 'invalid_session', message: 'Session expirée' } })) as typeof fetch;

  try {
    await expect(moduleFetch('/albums', 'token')).rejects.toMatchObject({ message: 'Session expirée' });
    expect(cleanupCalls).toBe(1);
  } finally {
    restoreBrowserGlobals();
  }
});

test('readiness returns a valid degraded body with HTTP 503', async () => {
  installBrowserGlobals();
  globalThis.fetch = (async () =>
    jsonResponse(503, {
      status: 'degraded',
      service: 'lienor-api',
      api_version: 'v1',
      timestamp: new Date().toISOString(),
      checks: {},
    })) as typeof fetch;

  try {
    const result = await apiRequest<{ status: string }>('/api/v1/health', {
      acceptedStatuses: [503],
    });
    expect(result.status).toBe('degraded');
  } finally {
    restoreBrowserGlobals();
  }
});
