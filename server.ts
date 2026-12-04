import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { createServer as createViteServer } from 'vite';
import { handleAdminApiRequest, checkIpAccess } from './lib/adminSecurity.ts';
import { SITE_INDEXABLE } from './src/siteConfig.ts';

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  app.set('trust proxy', true);

  // Security & Robots header middleware
  app.use((req, res, next) => {
    if (!SITE_INDEXABLE || req.path.startsWith('/admin') || req.path.startsWith('/api/admin')) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    }
    next();
  });

  // Google Search Console verification file
  app.get('/google9a655d2e395f3abf.html', (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send('google-site-verification: google9a655d2e395f3abf.html\n');
  });

  // Admin API routes (/api/admin/gate, /api/admin/2fa/*)
  app.all('/api/admin/*', async (req, res) => {
    const actionPath = req.path.replace(/^\/api\/admin\/?/, '');
    await handleAdminApiRequest(req, res, actionPath);
  });

  // Enforce HTTP 403 on direct /admin document navigation when IP is unauthorized
  app.get(['/admin', '/admin/*'], (req, res, next) => {
    const ipCheck = checkIpAccess(req);
    if (!ipCheck.allowed) {
      res.status(403);
    }
    next();
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { index: false }));

    app.get('*', (req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
