import { describe, it, expect, beforeEach } from 'vitest';
import { tokenStore } from '../lib/security/tokenStore.js';

describe('TokenStore: In-Memory Token Security', () => {
  beforeEach(() => {
    tokenStore.clearAccessToken();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('1. correctly stores and retrieves access token strictly in JavaScript memory', () => {
    expect(tokenStore.getAccessToken()).toBeNull();
    expect(tokenStore.hasAccessToken()).toBe(false);

    tokenStore.setAccessToken('mock.jwt.token');

    expect(tokenStore.getAccessToken()).toBe('mock.jwt.token');
    expect(tokenStore.hasAccessToken()).toBe(true);

    // Strict Security Invariant: localStorage and sessionStorage must remain 100% empty
    expect(localStorage.getItem('token')).toBeNull();
    expect(sessionStorage.getItem('token')).toBeNull();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('2. tracks token expiration metadata with 5-second preemptive buffer', () => {
    // Token valid for 60 seconds -> not expired
    tokenStore.setAccessToken('mock.jwt.token', 60);
    expect(tokenStore.isTokenExpired()).toBe(false);

    // Token with 2 seconds remaining -> considered expired due to 5-second buffer
    tokenStore.setAccessToken('mock.jwt.token', 2);
    expect(tokenStore.isTokenExpired()).toBe(true);

    // Token without explicit expiration -> defaults to false while token exists
    tokenStore.setAccessToken('mock.jwt.token');
    expect(tokenStore.isTokenExpired()).toBe(false);
  });

  it('3. purges token and expiration metadata completely on clearAccessToken()', () => {
    tokenStore.setAccessToken('mock.jwt.token', 900);
    expect(tokenStore.hasAccessToken()).toBe(true);

    tokenStore.clearAccessToken();

    expect(tokenStore.getAccessToken()).toBeNull();
    expect(tokenStore.hasAccessToken()).toBe(false);
    expect(tokenStore.isTokenExpired()).toBe(true);
  });

  it('4. ignores invalid or empty token values and resets cleanly', () => {
    tokenStore.setAccessToken('mock.jwt.token');
    tokenStore.setAccessToken('   ');

    expect(tokenStore.getAccessToken()).toBeNull();
    expect(tokenStore.hasAccessToken()).toBe(false);

    tokenStore.setAccessToken(null);
    expect(tokenStore.getAccessToken()).toBeNull();
  });

  it('5. increments authentication epoch on setAccessToken and clearAccessToken to guard against races', () => {
    const epoch1 = tokenStore.getEpoch();
    tokenStore.setAccessToken('token.one');
    const epoch2 = tokenStore.getEpoch();
    expect(epoch2).toBeGreaterThan(epoch1);

    tokenStore.clearAccessToken();
    const epoch3 = tokenStore.getEpoch();
    expect(epoch3).toBeGreaterThan(epoch2);
  });
});
