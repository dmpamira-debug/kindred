'use strict';
const path = require('path');
const fs = require('fs');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const config = require('./config/env');
const MySQLSessionStore = require('./config/sessionStore');
const apiRoutes = require('./routes');
const photos = require('./services/photos');
const { requireAppHeader, apiLimiter, notFoundApi, errorHandler } = require('./middleware');

const CLIENT_DIR = path.join(__dirname, '..', 'client');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);

  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'default-src': ["'self'"],
        'script-src': ["'self'"],
        'style-src': ["'self'", "'unsafe-inline'"],
        'font-src': ["'self'"],
        'img-src': ["'self'", 'data:', 'blob:'],
        'connect-src': ["'self'"],
        'form-action': ["'self'"],
        'frame-ancestors': ["'none'"],
        'upgrade-insecure-requests': config.isProd ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
  }));

  // CORS: same-origin by default. Extra origins (e.g. a separately hosted frontend) can be allowed explicitly.
  app.use('/api', (req, res, next) => {
    const origin = req.get('Origin');
    if (origin && config.corsOrigins.includes(origin)) {
      res.set({
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Headers': 'Content-Type, X-Requested-With, X-Participant-Token',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE',
        Vary: 'Origin',
      });
      if (req.method === 'OPTIONS') return res.sendStatus(204);
    }
    next();
  });

  app.use(express.json({ limit: '1mb' }));
  app.use(session({
    name: 'kindred.sid',
    secret: config.sessionSecret,
    store: new MySQLSessionStore(),
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.isProd,
      maxAge: 1000 * 60 * 60 * 24 * 30,
    },
  }));

  app.use('/api', apiLimiter, requireAppHeader, apiRoutes);
  app.use('/api', notFoundApi);

  // Illustrated default pictures. The seed is an opaque string (never a name), and output is deterministic,
  // so responses can be cached for a long time.
  const avatarCache = new Map();
  let avatarModule;
  app.get('/avatars/:seed.svg', async (req, res, next) => {
    const { seed } = req.params;
    if (!/^[a-z0-9-]{1,40}$/.test(seed)) return res.status(404).end();
    try {
      let svg = avatarCache.get(seed);
      if (!svg) {
        avatarModule = avatarModule || (await import('./services/avatarService.mjs'));
        svg = avatarModule.avatarSvg(seed);
        if (avatarCache.size > 1000) avatarCache.delete(avatarCache.keys().next().value);
        avatarCache.set(seed, svg);
      }
      res.set({ 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=31536000, immutable' });
      res.send(svg);
    } catch (err) { next(err); }
  });

  // Private uploaded images: only the owner can fetch their own files.
  app.get('/media/:userId/:file', (req, res) => {
    const { userId, file } = req.params;
    if (!req.session.userId || String(req.session.userId) !== userId || !/^[a-f0-9]{32}\.(jpg|png|webp|gif)$/.test(file)) {
      return res.status(404).end();
    }
    const full = path.join(config.uploadDir, userId, file);
    if (!fs.existsSync(full)) return res.status(404).end();
    res.set('Cache-Control', 'private, max-age=86400');
    res.sendFile(full);
  });

  // App photography (local files; see services/photos.js).
  app.get('/photos/:key', photos.serve);

  app.use(express.static(CLIENT_DIR, { extensions: ['html'], maxAge: config.isProd ? '1h' : 0 }));
  app.use((req, res) => res.status(404).sendFile(path.join(CLIENT_DIR, '404.html')));
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
