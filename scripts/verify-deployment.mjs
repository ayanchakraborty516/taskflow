import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const clientRequire = createRequire(new URL('../client/package.json', import.meta.url));
const { loadEnv } = await import(pathToFileURL(clientRequire.resolve('vite')).href);

for (const name of ['../vercel.json', '../client/vercel.json']) {
  const config = JSON.parse(fs.readFileSync(new URL(name, import.meta.url), 'utf8'));
  const destination = config.rewrites.find((rule) => rule.source === '/api/:path*')?.destination;
  if (!destination || /YOUR-BACKEND|example\.(com|org|net)/i.test(destination) || !destination.startsWith('https://')) {
    throw new Error('Configure the actual backend before deploying: npm run deploy:configure -- https://your-backend.onrender.com');
  }
}
// Check the same client environment files that Vite will actually load.
const clientEnv = loadEnv('production', fileURLToPath(new URL('../client', import.meta.url)), 'VITE_');
if (clientEnv.VITE_API_URL && clientEnv.VITE_API_URL !== '/api') {
  throw new Error('Use VITE_API_URL=/api with the Vercel proxy so sessions use first-party cookies.');
}
if (Object.keys(clientEnv).some((key) => /SECRET|PASSWORD|PRIVATE_KEY|DATABASE_URL/.test(key))) {
  throw new Error('Remove secret-bearing VITE_* variables; Vite exposes them in the browser bundle.');
}
console.log('Deployment configuration is valid.');
