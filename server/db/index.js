import { createSupabaseStore } from './supabase.js';

let dbInstance = null;

export async function getDb() {
  if (dbInstance) return dbInstance;

  // Supabase is the only supported database
  // Use JSON store immediately if Supabase credentials aren't configured
  if (!process.env.SUPABASE_URL?.trim() || !process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    console.log('[DB] SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY not set. Using local preview datastore.');
    const { createJsonStore } = await import('./jsonStore.js');
    dbInstance = createJsonStore();
    return dbInstance;
  }

  // Connect to Supabase
  try {
    dbInstance = await createSupabaseStore({
      url: process.env.SUPABASE_URL.trim().replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, ''),
      serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY.trim(),
    });
    console.log('[DB] Connected to Supabase');
    return dbInstance;
  } catch (err) {
    console.warn(`[DB] Supabase connection failed (${err.message}). Check your SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY. Falling back to local datastore.`);
    console.log('[DB] Using local preview datastore');
    const { createJsonStore } = await import('./jsonStore.js');
    dbInstance = createJsonStore();
    return dbInstance;
  }
}