import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ApiClient } from '../lib/api/apiClient.js';
import { tokenStore } from '../lib/security/tokenStore.js';

describe('ApiClient: Request Dispatch, Security & Single-Flight Refresh', () => {
  let client;
  let originalFetch;

  beforeEach(() => {
    tokenStore.clearAccessToken();
    client = new ApiClient('/api/v1');
    originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('1. automatically attaches Authorization: Bearer and X-TaskFlow-Client: web headers', async () => {
    tokenStore.setAccessToken('valid.access.jwt');

    globalThis.fetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { status: 'ok' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const result = await client.post('/projects', { name: 'New Project' });
    expect(result).toEqual({ status: 'ok' });

    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    const [calledUrl, calledConfig] = globalThis.fetch.mock.calls[0];

    expect(calledUrl).toBe('/api/v1/projects');
    expect(calledConfig.method).toBe('POST');
    expect(calledConfig.headers.get('Authorization')).toBe('Bearer valid.access.jwt');
    expect(calledConfig.headers.get('X-TaskFlow-Client')).toBe('web');
    expect(calledConfig.headers.get('Content-Type')).toBe('application/json');
    expect(calledConfig.credentials).toBe('include');
  });

  it('2. does NOT attach Authorization header or credentials to untrusted third-party URLs', async () => {
    tokenStore.setAccessToken('sensitive.secret.token');

    globalThis.fetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ external: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    await client.get('https://malicious-external-site.com/data');

    const [, calledConfig] = globalThis.fetch.mock.calls[0];
    expect(calledConfig.headers.get('Authorization')).toBeNull();
    expect(calledConfig.headers.get('X-TaskFlow-Client')).toBeNull();
    expect(calledConfig.credentials).toBe('omit');
  });

  it('3. normalizes fetch network errors into ApiError with isNetworkError = true', async () => {
    globalThis.fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    await expect(client.get('/tasks')).rejects.toMatchObject({
      name: 'ApiError',
      isNetworkError: true,
      message: expect.stringContaining('network connection'),
    });
  });

  it('4. executes single-flight refresh for concurrent 401s with TOKEN_EXPIRED and replays both requests', async () => {
    tokenStore.setAccessToken('expired.jwt.token');

    // Setup:
    // Request 1: GET /projects -> 401 TOKEN_EXPIRED
    // Request 2: GET /tasks -> 401 TOKEN_EXPIRED
    // Single-Flight: POST /auth/refresh -> 200 { accessToken: 'fresh.rotated.jwt' }
    // Replay Request 1: GET /projects -> 200 { projects: [] }
    // Replay Request 2: GET /tasks -> 200 { tasks: [] }

    globalThis.fetch
      .mockImplementationOnce(async () => {
        return new Response(
          JSON.stringify({
            success: false,
            error: { code: 'TOKEN_EXPIRED', message: 'Access token has expired.' },
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      })
      .mockImplementationOnce(async () => {
        return new Response(
          JSON.stringify({
            success: false,
            error: { code: 'TOKEN_EXPIRED', message: 'Access token has expired.' },
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      })
      .mockImplementationOnce(async () => {
        return new Response(
          JSON.stringify({
            success: true,
            data: { accessToken: 'fresh.rotated.jwt', expiresIn: 900 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      })
      .mockImplementationOnce(async () => {
        return new Response(
          JSON.stringify({ success: true, data: { items: ['project-1'] } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      })
      .mockImplementationOnce(async () => {
        return new Response(
          JSON.stringify({ success: true, data: { items: ['task-1'] } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });

    // Launch both requests simultaneously
    const [projectsRes, tasksRes] = await Promise.all([
      client.get('/projects'),
      client.get('/tasks'),
    ]);

    expect(projectsRes).toEqual({ items: ['project-1'] });
    expect(tasksRes).toEqual({ items: ['task-1'] });

    // In-memory token store must be updated with the rotated token
    expect(tokenStore.getAccessToken()).toBe('fresh.rotated.jwt');

    // Exactly one refresh call was executed across both concurrent requests!
    const refreshCalls = globalThis.fetch.mock.calls.filter(call =>
      call[0].includes('/auth/refresh')
    );
    expect(refreshCalls.length).toBe(1);
  });

  it('syncs a rotated session once using both credentials, including for downloads', async () => {
    tokenStore.setAccessToken('prior');
    const rotated = () =>
      Response.json({ error: { code: 'SESSION_ROTATED' } }, { status: 401 });
    globalThis.fetch
      .mockResolvedValueOnce(rotated())
      .mockResolvedValueOnce(rotated())
      .mockResolvedValueOnce(
        Response.json({ data: { accessToken: 'current', expiresIn: 30 } })
      )
      .mockResolvedValueOnce(Response.json({ data: { ok: true } }))
      .mockResolvedValueOnce(new Response('file contents'));

    const [data, blob] = await Promise.all([
      client.post('/tasks', { title: 'Work' }),
      client.downloadBlob('/files/1'),
    ]);
    expect(data.ok).toBe(true);
    expect(blob.size).toBe(13);
    expect(globalThis.fetch).toHaveBeenCalledTimes(5);
    const [url, sync] = globalThis.fetch.mock.calls[2];
    expect(url).toBe('/api/v1/auth/sync');
    expect(sync.credentials).toBe('include');
    expect(sync.headers.get('Authorization')).toBe('Bearer prior');
    expect(sync.headers.get('X-TaskFlow-Client')).toBe('web');
    for (const [, options] of globalThis.fetch.mock.calls.slice(3)) {
      expect(options.headers.get('Authorization')).toBe('Bearer current');
    }
  });

  it('ignores session errors from third parties and requests made before a new login', async () => {
    tokenStore.setAccessToken('prior');
    globalThis.fetch.mockImplementation(async () =>
      Response.json({ error: { code: 'SESSION_ROTATED' } }, { status: 401 })
    );
    await expect(client.get('https://example.org/data')).rejects.toMatchObject({
      status: 401,
    });
    const pending = client.post('/tasks', { title: 'Work' });
    tokenStore.setAccessToken('other-login');
    await expect(pending).rejects.toMatchObject({ status: 401 });
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
    expect(tokenStore.getAccessToken()).toBe('other-login');
  });

  it('5. does not retry more than once and avoids infinite refresh loops', async () => {
    tokenStore.setAccessToken('expired.token');

    // First call -> 401 TOKEN_EXPIRED
    // Refresh -> 200
    // Replayed call -> 401 UNAUTHORIZED (e.g. user lacks permission)
    globalThis.fetch
      .mockImplementationOnce(async () => {
        return new Response(
          JSON.stringify({
            success: false,
            error: { code: 'TOKEN_EXPIRED', message: 'Access token has expired.' },
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      })
      .mockImplementationOnce(async () => {
        return new Response(
          JSON.stringify({
            success: true,
            data: { accessToken: 'new.token', expiresIn: 900 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      })
      .mockImplementationOnce(async () => {
        return new Response(
          JSON.stringify({
            success: false,
            error: { code: 'UNAUTHORIZED', message: 'Unauthorized' },
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      });

    await expect(client.get('/secure-data')).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHORIZED',
    });

    const refreshCalls = globalThis.fetch.mock.calls.filter(call =>
      call[0].includes('/auth/refresh')
    );
    expect(refreshCalls.length).toBe(1);
    expect(globalThis.fetch).toHaveBeenCalledTimes(3);
  });

  it('6. never executes refresh for non-retryable fatal session codes (e.g. SESSION_FAMILY_REVOKED)', async () => {
    tokenStore.setAccessToken('active.token');

    globalThis.fetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          error: {
            code: 'SESSION_FAMILY_REVOKED',
            message: 'Session has been revoked',
          },
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const revokedListener = vi.fn();
    client.onSessionRevoked(revokedListener);

    await expect(client.get('/dashboard-metrics')).rejects.toMatchObject({
      status: 401,
      code: 'SESSION_FAMILY_REVOKED',
    });

    // Zero refresh calls made
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    expect(revokedListener).toHaveBeenCalledTimes(1);
    expect(tokenStore.getAccessToken()).toBeNull();
  });

  it('7. never executes refresh for generic 401 UNAUTHORIZED or missing token expiration codes', async () => {
    tokenStore.setAccessToken('active.token');

    // Generic 401 (e.g. without TOKEN_EXPIRED)
    globalThis.fetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          error: {
            code: 'UNAUTHORIZED',
            message: 'Authentication failed.',
          },
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      )
    );

    await expect(client.get('/some-route')).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHORIZED',
    });

    // Zero refresh calls made!
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    const refreshCalls = globalThis.fetch.mock.calls.filter(call =>
      call[0].includes('/auth/refresh')
    );
    expect(refreshCalls.length).toBe(0);
  });

  it('8. never executes refresh for invalid credentials / invalid current password (401 INVALID_CREDENTIALS)', async () => {
    tokenStore.setAccessToken('active.token');

    globalThis.fetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          error: {
            code: 'INVALID_CREDENTIALS',
            message: 'Invalid current password.',
          },
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      )
    );

    await expect(
      client.post('/auth/change-password', {
        currentPassword: 'WrongPassword',
        newPassword: 'ValidPassword123!',
      })
    ).rejects.toMatchObject({
      status: 401,
      code: 'INVALID_CREDENTIALS',
    });

    // Zero refresh calls made
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  it('9. bounded recovery on HTTP 409 concurrency collision: retries refresh once with rotated cookie', async () => {
    // Call 1: returns 409 CONCURRENT_REFRESH_IN_PROGRESS
    // Call 2 (retry): returns 200 with new token
    globalThis.fetch
      .mockImplementationOnce(async () => {
        return new Response(
          JSON.stringify({
            success: false,
            error: {
              code: 'CONCURRENT_REFRESH_IN_PROGRESS',
              message: 'Refresh in progress',
            },
          }),
          { status: 409, headers: { 'Content-Type': 'application/json' } }
        );
      })
      .mockImplementationOnce(async () => {
        return new Response(
          JSON.stringify({
            success: true,
            data: { accessToken: 'token.from.cookie.retry', expiresIn: 900 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });

    const refreshedToken = await client.executeSingleFlightRefresh();
    expect(refreshedToken).toBe('token.from.cookie.retry');
    expect(tokenStore.getAccessToken()).toBe('token.from.cookie.retry');
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
  });

  it('10. epoch race guard: in-flight refresh response is discarded if user logged out before resolution', async () => {
    tokenStore.setAccessToken('old.token');

    let resolveRefreshNetwork;
    const refreshNetworkPromise = new Promise(resolve => {
      resolveRefreshNetwork = resolve;
    });

    globalThis.fetch.mockImplementationOnce(async () => {
      return refreshNetworkPromise;
    });

    // Start single-flight refresh
    const refreshExecution = client.executeSingleFlightRefresh();

    // User explicitly logs out while refresh is in flight!
    tokenStore.clearAccessToken();
    expect(tokenStore.getAccessToken()).toBeNull();

    // Stale refresh response now arrives over the network
    resolveRefreshNetwork(
      new Response(
        JSON.stringify({
          success: true,
          data: { accessToken: 'stale.ghost.token', expiresIn: 900 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    // Refresh execution must reject with session revocation
    await expect(refreshExecution).rejects.toMatchObject({
      status: 401,
      code: 'SESSION_REVOKED',
    });

    // Crucial: tokenStore MUST NOT be revived by the ghost token!
    expect(tokenStore.getAccessToken()).toBeNull();
  });

  it('11. epoch race guard: in-flight refresh cannot overwrite a newer login', async () => {
    let resolveRefreshNetwork;
    const refreshNetworkPromise = new Promise(resolve => {
      resolveRefreshNetwork = resolve;
    });

    globalThis.fetch.mockImplementationOnce(async () => {
      return refreshNetworkPromise;
    });

    // Start single-flight refresh for Session 1
    const refreshExecution = client.executeSingleFlightRefresh();

    // In the meantime, user completes a new login for Session 2!
    tokenStore.setAccessToken('session2.fresh.token', 900);
    expect(tokenStore.getAccessToken()).toBe('session2.fresh.token');

    // Stale refresh response for Session 1 arrives
    resolveRefreshNetwork(
      new Response(
        JSON.stringify({
          success: true,
          data: { accessToken: 'session1.stale.token', expiresIn: 900 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    await expect(refreshExecution).rejects.toMatchObject({
      status: 401,
      code: 'SESSION_REVOKED',
    });

    // Crucial: tokenStore MUST preserve the newer login's token!
    expect(tokenStore.getAccessToken()).toBe('session2.fresh.token');
  });
});
