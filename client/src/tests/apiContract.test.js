import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { authApi } from '../features/auth/api/authApi.js';
import { tokenStore } from '../lib/security/tokenStore.js';

describe('Auth API Contract & Wire Protocol Verification', () => {
  let originalFetch;

  beforeEach(() => {
    tokenStore.clearAccessToken();
    originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('1. authApi.register transmits exact JSON contract { email, displayName, password }', async () => {
    globalThis.fetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: { id: 'usr-123', email: 'user@example.com', displayName: 'Jane Doe' },
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      )
    );

    // Call with standard displayName
    await authApi.register({
      email: 'user@example.com',
      displayName: 'Jane Doe',
      password: 'StrongPassword123!',
    });

    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    const [url, config] = globalThis.fetch.mock.calls[0];

    expect(url).toBe('/api/v1/auth/register');
    expect(config.method).toBe('POST');
    expect(config.headers.get('Content-Type')).toBe('application/json');
    expect(config.headers.get('X-TaskFlow-Client')).toBe('web');
    expect(JSON.parse(config.body)).toEqual({
      email: 'user@example.com',
      displayName: 'Jane Doe',
      password: 'StrongPassword123!',
    });
  });

  it('2. authApi.register transparently maps { name } argument to backend { displayName }', async () => {
    globalThis.fetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: { id: 'usr-456', email: 'alex@example.com', displayName: 'Alex Smith' },
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      )
    );

    // Call with { name } alias
    await authApi.register({
      email: 'alex@example.com',
      name: 'Alex Smith',
      password: 'StrongPassword123!',
    });

    const [, config] = globalThis.fetch.mock.calls[0];
    expect(JSON.parse(config.body)).toEqual({
      email: 'alex@example.com',
      displayName: 'Alex Smith',
      password: 'StrongPassword123!',
    });
  });

  it('3. authApi.login transmits { email, password } and sets in-memory token on success', async () => {
    globalThis.fetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            accessToken: 'mock.access.token',
            expiresIn: 900,
            user: { id: 'usr-1', email: 'user@example.com' },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const result = await authApi.login({
      email: 'user@example.com',
      password: 'Password123!',
    });

    expect(result.accessToken).toBe('mock.access.token');
    expect(tokenStore.getAccessToken()).toBe('mock.access.token');

    const [url, config] = globalThis.fetch.mock.calls[0];
    expect(url).toBe('/api/v1/auth/login');
    expect(config.method).toBe('POST');
    expect(JSON.parse(config.body)).toEqual({
      email: 'user@example.com',
      password: 'Password123!',
    });
  });

  it('4. authApi.refresh executes POST /auth/refresh with HttpOnly cookie credentials and CSRF header', async () => {
    globalThis.fetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: { accessToken: 'refreshed.access.token', expiresIn: 900 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const token = await authApi.refresh();
    expect(token).toBe('refreshed.access.token');
    expect(tokenStore.getAccessToken()).toBe('refreshed.access.token');

    const [url, config] = globalThis.fetch.mock.calls[0];
    expect(url).toBe('/api/v1/auth/refresh');
    expect(config.method).toBe('POST');
    expect(config.credentials).toBe('include');
    expect(config.headers.get('X-TaskFlow-Client')).toBe('web');
  });

  it('5. authApi.logout executes POST /auth/logout and clears in-memory tokenStore', async () => {
    tokenStore.setAccessToken('active.token');

    globalThis.fetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { message: 'Logged out' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    await authApi.logout();

    expect(tokenStore.getAccessToken()).toBeNull();
    const [url, config] = globalThis.fetch.mock.calls[0];
    expect(url).toBe('/api/v1/auth/logout');
    expect(config.method).toBe('POST');
    expect(config.credentials).toBe('include');
  });

  it('6. authApi.logoutAll executes POST /auth/logout-all with Bearer token and clears memory', async () => {
    tokenStore.setAccessToken('active.session.token');

    globalThis.fetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ success: true, data: { message: 'All sessions revoked' } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    await authApi.logoutAll();

    expect(tokenStore.getAccessToken()).toBeNull();
    const [url, config] = globalThis.fetch.mock.calls[0];
    expect(url).toBe('/api/v1/auth/logout-all');
    expect(config.headers.get('Authorization')).toBe('Bearer active.session.token');
    expect(config.headers.get('X-TaskFlow-Client')).toBe('web');
  });

  it('7. authApi.getMe executes GET /auth/me with Bearer token', async () => {
    tokenStore.setAccessToken('valid.user.token');

    globalThis.fetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: { user: { id: 'usr-1', displayName: 'Jane Doe' } },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const res = await authApi.getMe();
    expect(res).toEqual({ user: { id: 'usr-1', displayName: 'Jane Doe' } });

    const [url, config] = globalThis.fetch.mock.calls[0];
    expect(url).toBe('/api/v1/auth/me');
    expect(config.method).toBe('GET');
    expect(config.headers.get('Authorization')).toBe('Bearer valid.user.token');
  });

  it('8. authApi.forgotPassword transmits { email }', async () => {
    globalThis.fetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ success: true, data: { message: 'Reset email sent' } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    await authApi.forgotPassword({ email: 'user@example.com' });

    const [url, config] = globalThis.fetch.mock.calls[0];
    expect(url).toBe('/api/v1/auth/forgot-password');
    expect(config.method).toBe('POST');
    expect(JSON.parse(config.body)).toEqual({ email: 'user@example.com' });
  });

  it('9. authApi.resetPassword transmits exact { token, password } handling both password and newPassword', async () => {
    globalThis.fetch.mockImplementation(
      () =>
        new Response(
          JSON.stringify({
            success: true,
            data: { message: 'Password reset successful' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
    );

    const validToken = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOP1'; // 43 chars

    // Case A: { token, password }
    await authApi.resetPassword({ token: validToken, password: 'NewPassword123!' });
    const [, configA] = globalThis.fetch.mock.calls[0];
    expect(JSON.parse(configA.body)).toEqual({
      token: validToken,
      password: 'NewPassword123!',
    });

    // Case B: { token, newPassword }
    await authApi.resetPassword({ token: validToken, newPassword: 'NewPassword123!' });
    const [, configB] = globalThis.fetch.mock.calls[1];
    expect(JSON.parse(configB.body)).toEqual({
      token: validToken,
      password: 'NewPassword123!',
    });
  });

  it('10. authApi.changePassword transmits { currentPassword, newPassword } and purges tokenStore', async () => {
    tokenStore.setAccessToken('authenticated.session.token');

    globalThis.fetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: { message: 'Password changed successfully' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    await authApi.changePassword({
      currentPassword: 'OldPassword123!',
      newPassword: 'BrandNewPassword123!',
    });

    expect(tokenStore.getAccessToken()).toBeNull();
    const [url, config] = globalThis.fetch.mock.calls[0];
    expect(url).toBe('/api/v1/auth/change-password');
    expect(config.headers.get('Authorization')).toBe(
      'Bearer authenticated.session.token'
    );
    expect(config.headers.get('X-TaskFlow-Client')).toBe('web');
    expect(JSON.parse(config.body)).toEqual({
      currentPassword: 'OldPassword123!',
      newPassword: 'BrandNewPassword123!',
    });
  });
});
