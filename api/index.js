import { getDb } from '../server/db/index.js';
import { createApp } from '../server/app.js';

const app = createApp();
let dbReadyPromise = null;

export default async function handler(req, res) {
  if (!dbReadyPromise) {
    dbReadyPromise = getDb().catch((err) => {
      dbReadyPromise = null;
      throw err;
    });
  }
  await dbReadyPromise;
  return app(req, res);
}
