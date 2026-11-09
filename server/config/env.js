'use strict';
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env'), quiet: true });

const env = process.env.NODE_ENV || 'development';
const isProd = env === 'production';

function required(name, fallback) {
  const v = process.env[name];
  if (v !== undefined && v !== '') return v;
  if (fallback !== undefined) return fallback;
  throw new Error(`Missing required environment variable ${name}. Copy .env.example to .env and fill it in.`);
}

const config = {
  env,
  isProd,
  isTest: env === 'test',
  port: Number(process.env.PORT || 3000),
  appUrl: (process.env.APP_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, ''),
  sessionSecret: required('SESSION_SECRET', 'dev-only-secret-change-me'),
  trustProxy: process.env.TRUST_PROXY === 'true',
  corsOrigins: (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
  db: {
    host: required('DB_HOST', 'localhost'),
    port: Number(process.env.DB_PORT || 3306),
    user: required('DB_USER', 'root'),
    password: process.env.DB_PASSWORD || '',
    database: required('DB_NAME', 'relationship_platform'),
    connectionLimit: Number(process.env.DB_POOL_SIZE || 10),
  },
  uploadDir: path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, '..', '..', 'uploads')),
  maxUploadBytes: Number(process.env.MAX_UPLOAD_MB || 3) * 1024 * 1024,
  schedulerEnabled: process.env.SCHEDULER_ENABLED !== 'false',
  defaultTimezone: process.env.DEFAULT_TIMEZONE || 'UTC',
};

if (isProd && config.sessionSecret === 'dev-only-secret-change-me') {
  throw new Error('SESSION_SECRET must be set in production.');
}

module.exports = config;
