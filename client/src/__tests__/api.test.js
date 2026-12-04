import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClient } from '../api/client';

const response = (status, data) => ({ ok: status < 400, status, json: async () => data });
let api;
beforeEach(() => {
  vi.stubGlobal('window', { localStorage: { getItem: () => null, removeItem: vi.fn(), setItem: vi.fn() }, dispatchEvent: vi.fn() });
  vi.stubGlobal('fetch', vi.fn());
  api = new ApiClient();
});
afterEach(() => vi.unstubAllGlobals());

describe('API session recovery', () => {
  it('discards a response from the previous workspace after switching', async () => {
    let resolveRequest;
    api.setWorkspaceId('old-workspace');
    fetch.mockReturnValue(new Promise((resolve) => { resolveRequest = resolve; }));
    const pending = api.get('/tasks');
    api.setWorkspaceId('new-workspace');
    resolveRequest(response(200, { tasks: [{ title: 'Old workspace task' }] }));
    await expect(pending).rejects.toThrow('Workspace changed');
  });
  it('refreshes once for concurrent expired requests and retries them with the new session', async () => {
    let refreshes = 0;
    fetch.mockImplementation(async (url, options) => {
      if (url.endsWith('/auth/refresh')) { refreshes++; return response(200, { success: true, token: 'renewed' }); }
      return options.headers.Authorization === 'Bearer renewed' ? response(200, { success: true }) : response(401, { message: 'Expired' });
    });
    const result = await Promise.all([api.get('/tasks'), api.get('/projects')]);
    expect(result.every((item) => item.success)).toBe(true);
    expect(refreshes).toBe(1);
    expect(window.localStorage.setItem).not.toHaveBeenCalled();
  });
  it('clears the session only after an invalid refresh', async () => {
    api.setToken('old');
    fetch.mockResolvedValue(response(401, { message: 'Expired' }));
    await expect(api.get('/tasks')).rejects.toThrow('Expired');
    expect(api.token).toBeNull();
    expect(window.dispatchEvent).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('preserves the session during a temporary network failure', async () => {
    api.setToken('current');
    fetch.mockRejectedValue(new TypeError('Network unavailable'));
    await expect(api.get('/tasks')).rejects.toThrow(/Unable to reach/);
    expect(api.token).toBe('current');
    expect(window.dispatchEvent).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledOnce();
  });
  it('does not refresh invalid login credentials or retry writes automatically', async () => {
    fetch.mockResolvedValue(response(401, { message: 'Invalid credentials' }));
    await expect(api.post('/auth/login', {})).rejects.toThrow('Invalid credentials');
    expect(fetch).toHaveBeenCalledOnce();
  });
  it('rejects HTML responses and refuses to send credentials to arbitrary hosts', async () => {
    fetch.mockResolvedValue({ ok: true, status: 200, json: async () => { throw new Error(); } });
    await expect(api.get('/tasks')).rejects.toThrow(/unexpected response/);
    await expect(api.get('https://attacker.example/tasks')).rejects.toThrow(/relative endpoint/);
    expect(fetch).toHaveBeenCalledOnce();
  });
});
