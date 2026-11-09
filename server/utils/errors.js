'use strict';

class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
    this.expose = true;
  }
}

const badRequest = (msg = 'Please check the details and try again.', details) => new HttpError(400, msg, details);
const unauthorized = (msg = 'Please sign in to continue.') => new HttpError(401, msg);
const forbidden = (msg = 'You do not have access to this.') => new HttpError(403, msg);
const notFound = (msg = 'We could not find that.') => new HttpError(404, msg);
const conflict = (msg) => new HttpError(409, msg);
const gone = (msg) => new HttpError(410, msg);

module.exports = { HttpError, badRequest, unauthorized, forbidden, notFound, conflict, gone };
