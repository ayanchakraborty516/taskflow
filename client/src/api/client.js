// Normalize API base URL: ensure https and /api path suffix
const getApiBase = () => {
  const envUrl = (import.meta.env.VITE_API_URL || '').trim();
  if (!envUrl) return '/api';

  let cleaned = envUrl.replace(/\/+$/, '');
  if (!cleaned.endsWith('/api')) {
    cleaned = `${cleaned}/api`;
  }
  return cleaned;
};

const API_BASE = getApiBase();

const getStorage = (key) => {
  if (typeof window !== 'undefined') {
    try {
      return window.localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }
  return null;
};

const setStorage = (key, val) => {
  if (typeof window !== 'undefined') {
    try {
      if (val) {
        window.localStorage.setItem(key, val);
      } else {
        window.localStorage.removeItem(key);
      }
    } catch (e) {
      // Ignore storage errors
    }
  }
};

export class ApiClient {
  constructor() {
    this.workspaceId = getStorage('taskflow_workspace_id');
    this.token = null;
    this.refreshPromise = null;
    setStorage('taskflow_token', null);
  }

  setToken(token) {
    this.token = token;
    // Access tokens live only in memory; the server owns persistent HttpOnly cookies.
    setStorage('taskflow_token', null);
  }

  setWorkspaceId(id) {
    this.workspaceId = id;
    setStorage('taskflow_workspace_id', id);
  }

  async refreshSession() {
    if (!this.refreshPromise) {
      const refresh = async () => {
        const result = await this.request('/auth/refresh', { method: 'POST', body: {}, skipSessionRecovery: true });
        this.setToken(result.token);
        return result;
      };
      // Serialize rotating-cookie refreshes across tabs as well as within this tab.
      this.refreshPromise = (globalThis.navigator?.locks
        ? navigator.locks.request('taskflow-session-refresh', refresh)
        : refresh()).finally(() => { this.refreshPromise = null; });
    }
    return this.refreshPromise;
  }

  async request(endpoint, options = {}) {
    const requestWorkspace = this.workspaceId;
    if (/^(https?:)?\/\//i.test(endpoint)) throw new Error('API requests must use a relative endpoint.');
    const { skipSessionRecovery = false, ...fetchOptions } = options;
    let url = endpoint;
    if (!endpoint.startsWith('http')) {
      const normalizedPath = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
      const cleanPath = normalizedPath.startsWith('/api/')
        ? normalizedPath.replace(/^\/api/, '')
        : normalizedPath;
      url = `${API_BASE}${cleanPath}`;
    }

    const headers = {
      'Content-Type': 'application/json',
      ...options.headers,
    };

    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }

    if (this.workspaceId) {
      headers['x-workspace-id'] = this.workspaceId;
    }

    const config = {
      ...fetchOptions,
      headers,
      credentials: 'include', // essential for HTTP-only cookies
      signal: options.signal || AbortSignal.timeout(20000),
    };

    if (['POST', 'PUT', 'PATCH'].includes(config.method) && config.body === undefined) config.body = {};

    if (config.body && typeof config.body === 'object' && !(config.body instanceof FormData)) {
      config.body = JSON.stringify(config.body);
    }

    try {
      const response = await fetch(url, config);
      if (!endpoint.startsWith('/auth/') && requestWorkspace !== this.workspaceId) throw new Error('Workspace changed. Please try again.');
      const data = await response.json().catch(() => null);
      if (!data) {
        const error = new Error('The server returned an unexpected response. Please try again.');
        error.status = response.status;
        throw error;
      }

      if (!response.ok) {
        const error = new Error(data.errors?.[0]?.message || data.message || `Request failed with status ${response.status}`);
        error.status = response.status;
        error.data = data;
        throw error;
      }

      return data;
    } catch (error) {
      const publicAuth = /^\/auth\/(login|register|refresh|logout)$/.test(endpoint);
      if (error.status === 401 && !publicAuth && !skipSessionRecovery) {
        try {
          await this.refreshSession();
          if (requestWorkspace !== this.workspaceId) throw new Error('Workspace changed. Please try again.');
        } catch (refreshError) {
          if (refreshError.status === 401) this.clearSession();
          throw refreshError;
        }
        return this.request(endpoint, { ...options, skipSessionRecovery: true });
      }
      if (error.status === 401 && !publicAuth) this.clearSession();
      if (error.name === 'TimeoutError') throw new Error('The server took too long to respond. Please try again.');
      if (error instanceof TypeError) throw new Error('Unable to reach TaskFlow. Check your connection and try again.');
      throw error;
    }
  }

  clearSession() {
    this.setToken(null);
    this.setWorkspaceId(null);
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') window.dispatchEvent(new Event('taskflow_unauthorized'));
  }

  get(endpoint, headers = {}) {
    return this.request(endpoint, { method: 'GET', headers });
  }

  post(endpoint, body, headers = {}) {
    return this.request(endpoint, { method: 'POST', body, headers });
  }

  put(endpoint, body, headers = {}) {
    return this.request(endpoint, { method: 'PUT', body, headers });
  }

  delete(endpoint, headers = {}) {
    return this.request(endpoint, { method: 'DELETE', headers });
  }
}

export const api = new ApiClient();
