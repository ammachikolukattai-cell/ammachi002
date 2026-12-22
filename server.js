import { env } from './server/config/env.js';
import { getDb } from './server/db/index.js';
import { createApp } from './server/app.js';

async function start() {
  await getDb();
  const app = createApp();
  app.listen(env.port, '0.0.0.0', () => {
    console.log(`Ammachi Kolukattai server listening on http://0.0.0.0:${env.port}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
