import fs from 'node:fs';

for (const name of ['../vercel.json', '../client/vercel.json']) {
  const config = JSON.parse(fs.readFileSync(new URL(name, import.meta.url), 'utf8'));
  const destination = config.rewrites.find((rule) => rule.source === '/api/:path*')?.destination;
  if (!destination || /YOUR-BACKEND|example\.(com|org|net)/i.test(destination) || !destination.startsWith('https://')) {
    throw new Error('Configure the actual backend before deploying: npm run deploy:configure -- https://your-backend.onrender.com');
  }
}
if (process.env.VITE_API_URL && process.env.VITE_API_URL !== '/api') {
  throw new Error('Use VITE_API_URL=/api with the Vercel proxy so sessions use first-party cookies.');
}
console.log('Deployment configuration is valid.');
