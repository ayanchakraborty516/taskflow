import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const input = process.argv[2];
let origin;
try {
  const url = new URL(input);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash || /(^|\.)example\.(com|org|net)$/.test(url.hostname)) throw new Error();
  origin = url.origin;
} catch {
  console.error('Usage: npm run deploy:configure -- https://your-actual-backend.onrender.com');
  process.exit(1);
}

for (const name of ['../vercel.json', '../client/vercel.json']) {
  const filename = fileURLToPath(new URL(name, import.meta.url));
  const config = JSON.parse(fs.readFileSync(filename, 'utf8'));
  config.rewrites.find((rule) => rule.source === '/api/:path*').destination = `${origin}/api/:path*`;
  const csp = config.headers.flatMap((rule) => rule.headers).find((header) => header.key === 'Content-Security-Policy');
  csp.value = csp.value.replace(/connect-src[^;]+/, `connect-src 'self' ${origin} ${origin.replace('https:', 'wss:')}`);
  fs.writeFileSync(filename, JSON.stringify(config, null, 2) + '\n');
}
console.log(`Vercel API proxy configured for ${origin}. Set CLIENT_URL on the backend to your exact Vercel origin.`);
