const base = process.argv[2];
const backend = process.argv[3];
if (!base || !/^https?:\/\//.test(base)) throw new Error('Usage: npm run smoke -- https://your-vercel-site.vercel.app');
const origin = new URL(base).origin;
const checks = [
  ['/api/health', 200, 'application/json'],
  ['/api/health/live', 200, 'application/json'],
  ['/api/auth/me', 401, 'application/json'],
  ['/api/not-a-route', 404, 'application/json'],
  ['/dashboard', 200, 'text/html'],
];
for (const [path, status, type] of checks) {
  const response = await fetch(origin + path, { signal: AbortSignal.timeout(15000), headers: { Accept: type } });
  if (response.status !== status || !response.headers.get('content-type')?.includes(type)) {
    throw new Error(`${path}: expected ${status} ${type}, received ${response.status} ${response.headers.get('content-type')}`);
  }
  if (path.startsWith('/api/') && !response.headers.get('cache-control')?.includes('no-store')) {
    throw new Error(`${path}: API responses must not be cached.`);
  }
  if (path === '/api/health') {
    const data = await response.json();
    if (!data.success || data.status !== 'healthy' || data.database?.status !== 'healthy') {
      throw new Error('Readiness returned HTTP 200 but the application/database is unhealthy.');
    }
  }
  console.log(`PASS ${path}`);
}
if (backend) {
  const apiOrigin = new URL(backend).origin;
  for (const [requestOrigin, expected] of [[origin, 200], ['https://untrusted.taskflow.invalid', 403]]) {
    const response = await fetch(`${apiOrigin}/api/health/live`, { headers: { Origin: requestOrigin }, signal: AbortSignal.timeout(90000) });
    if (response.status !== expected) throw new Error(`CORS check failed: expected ${expected}, received ${response.status}.`);
    if (expected === 200 && (response.headers.get('access-control-allow-origin') !== origin || response.headers.get('access-control-allow-credentials') !== 'true')) {
      throw new Error('The backend must allow credentials only for the exact frontend origin.');
    }
  }
  const response = await fetch(`${apiOrigin}/socket.io/?EIO=4&transport=polling`, { headers: { Origin: origin }, signal: AbortSignal.timeout(90000) });
  if (!response.ok || !(await response.text()).startsWith('0{') || response.headers.get('access-control-allow-origin') !== origin) {
    throw new Error('Socket.IO transport or its origin policy is unavailable.');
  }
  console.log('PASS backend CORS and Socket.IO transport');
}
