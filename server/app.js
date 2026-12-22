import express from 'express';
import path from 'path';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { env } from './config/env.js';
import { getDb } from './db/index.js';
import { verifyCsrf } from './middleware/csrf.js';
import publicRoutes from './routes/public.js';
import authRoutes from './routes/auth.js';
import userRoutes from './routes/user.js';
import orderRoutes from './routes/orders.js';
import adminAuthRoutes from './routes/adminAuth.js';
import adminRoutes from './routes/admin.js';

export function createApp() {
  const app = express();
  const rootDir = process.cwd();
  const publicDir = path.resolve(rootDir, 'public');
  const imagesDir = path.resolve(rootDir, 'src', 'assets', 'images');

  app.set('trust proxy', 1);

  // Security headers (configured to allow AI Studio HTTPS iframe preview + Google Fonts)
  app.use(
    helmet({
      frameguard: false,
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
          connectSrc: ["'self'"],
          frameAncestors: ["'self'"],
        },
      },
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  // Basic rate limits
  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 600,
    standardHeaders: true,
    legacyHeaders: false,
  });
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 40,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts. Please wait a few minutes and try again.' },
  });

  app.use('/api', apiLimiter);
  app.use('/api/auth', authLimiter);
  app.use('/api/admin/auth', authLimiter);

  // CSRF check on all state-changing API routes
  app.use('/api', verifyCsrf);

  // API Routes
  app.use('/api', publicRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/user', userRoutes);
  app.use('/api/orders', orderRoutes);
  app.use('/api/admin/auth', adminAuthRoutes);
  app.use('/api/admin', adminRoutes);

  // Dynamic sitemap.xml for SEO
  app.get('/sitemap.xml', async (req, res) => {
    const base = env.appUrl || `${req.protocol}://${req.get('host')}`;
    const pages = [
      { loc: '/', priority: '1.0', changefreq: 'daily' },
      { loc: '/menu.html', priority: '0.9', changefreq: 'daily' },
      { loc: '/offers.html', priority: '0.8', changefreq: 'weekly' },
      { loc: '/track.html', priority: '0.8', changefreq: 'daily' },
      { loc: '/about.html', priority: '0.7', changefreq: 'monthly' },
    ];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages
  .map(
    (p) => `  <url>
    <loc>${base}${p.loc}</loc>
    <changefreq>${p.changefreq}</changefreq>
    <priority>${p.priority}</priority>
  </url>`
  )
  .join('\n')}
</urlset>`;
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.send(xml);
  });

  // Serve generated high-res images directly
  app.use('/src/assets/images', express.static(imagesDir, { maxAge: '7d' }));

  // Serve multi-page static storefront & admin panel from /public
  app.use(
    express.static(publicDir, {
      extensions: ['html'],
      maxAge: env.nodeEnv === 'production' ? '1h' : 0,
    })
  );

  // Clean /admin redirect
  app.get('/admin', (_req, res) => {
    res.redirect('/admin/dashboard.html');
  });

  // Health check
  app.get('/healthz', async (_req, res) => {
    const db = await getDb();
    res.json({ status: 'ok', db: db.engine });
  });

  // Friendly 404 handler for API vs HTML
  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use((_req, res) => {
    res.status(404).sendFile(path.join(publicDir, 'index.html'));
  });

  // Central error handler
  app.use((err, _req, res, _next) => {
    console.error('[Server Error]', err);
    const status = err.status || 500;
    res.status(status).json({
      error: status >= 500 ? 'Something went wrong on the server.' : err.message,
    });
  });

  return app;
}
