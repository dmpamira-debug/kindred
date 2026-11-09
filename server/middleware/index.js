'use strict';
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const { unauthorized, badRequest, HttpError } = require('../utils/errors');
const config = require('../config/env');

/** Requires a signed-in user; exposes req.userId. */
function requireAuth(req, _res, next) {
  if (!req.session || !req.session.userId) return next(unauthorized());
  req.userId = req.session.userId;
  next();
}

/**
 * CSRF defence: state-changing API calls must carry a custom header. Browsers will not send
 * custom headers cross-site without a CORS preflight, which we do not grant.
 */
function requireAppHeader(req, _res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('X-Requested-With') !== 'kindred') {
    return next(new HttpError(403, 'Request blocked. Please refresh the page and try again.'));
  }
  next();
}

/** Validate req[source] against a zod schema and replace it with the parsed value. */
function validate(schema, source = 'body') {
  return (req, _res, next) => {
    const result = schema.safeParse(req[source] ?? {});
    if (!result.success) {
      const fields = {};
      for (const issue of result.error.issues) {
        const key = issue.path.join('.') || 'form';
        if (!fields[key]) fields[key] = issue.message;
      }
      return next(badRequest(Object.values(fields)[0] || 'Please check the details and try again.', { fields }));
    }
    if (source === 'query') req.validQuery = result.data; // req.query is read-only in Express 5
    else if (source === 'body') req.body = result.data;
    next();
  };
}

const idParam = validate(z.object({ id: z.coerce.number().int().positive('Invalid id.') }).passthrough(), 'params');

function limiter(windowMinutes, max, message) {
  return rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit: config.isTest ? 10000 : max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: message },
  });
}

const authLimiter = limiter(15, 20, 'Too many attempts. Please wait a few minutes and try again.');
const joinLimiter = limiter(10, 60, 'Too many join attempts. Please wait a moment.');
const apiLimiter = limiter(1, 300, 'You are going a little fast. Please slow down for a moment.');
const publicGameLimiter = limiter(1, 240, 'Too many requests. Please slow down.');

function notFoundApi(_req, res) {
  res.status(404).json({ error: 'Not found.' });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, _next) {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request could not be read.' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'That request is too large.' });
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: `Images must be smaller than ${Math.round(config.maxUploadBytes / 1048576)} MB.` });

  const dbDown = ['ECONNREFUSED', 'PROTOCOL_CONNECTION_LOST', 'ER_ACCESS_DENIED_ERROR', 'ETIMEDOUT', 'ER_BAD_DB_ERROR', 'ENOTFOUND'];
  if (dbDown.includes(err.code)) {
    console.error('[db] unavailable:', err.code, err.message);
    return res.status(503).json({ error: 'We are having trouble reaching our database. Please try again in a moment.' });
  }
  if (err.status && err.expose) {
    return res.status(err.status).json({ error: err.message, ...(err.details ? { details: err.details } : {}) });
  }
  console.error('[error]', req.method, req.originalUrl, err);
  res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
}

module.exports = {
  requireAuth, requireAppHeader, validate, idParam, authLimiter, joinLimiter, apiLimiter, publicGameLimiter,
  notFoundApi, errorHandler,
};
