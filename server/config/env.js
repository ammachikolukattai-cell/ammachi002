import dotenv from 'dotenv';
import crypto from 'crypto';

dotenv.config();

const runtimeJwtSecret = crypto.randomBytes(32).toString('hex');

export const env = {
  port: Number.parseInt(process.env.PORT || '3000', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  appUrl: process.env.APP_URL || '',
  supabaseUrl: process.env.SUPABASE_URL?.trim()
    ? process.env.SUPABASE_URL.trim().replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '')
    : '',
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
    ? process.env.SUPABASE_SERVICE_ROLE_KEY.trim()
    : '',
  dbHost: '',
  dbPort: '',
  dbUser: '',
  dbPassword: '',
  dbName: '',
  jwtSecret: process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16
    ? process.env.JWT_SECRET.trim()
    : runtimeJwtSecret,
  adminInitialEmail: (process.env.ADMIN_INITIAL_EMAIL || 'admin@ammachikolukattai.in').trim().toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD ? process.env.ADMIN_PASSWORD.trim() : '',
  googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY?.trim() ? process.env.GOOGLE_MAPS_API_KEY.trim() : '',
};