const base = process.argv[2];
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
  console.log(`PASS ${path}`);
}
