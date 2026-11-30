'use strict';

const config = require('../config');

/**
 * Basic security headers. The Content-Security-Policy only allows our own
 * scripts/styles plus Discord's CDN for avatar images, so pages must not use
 * inline <script> or inline style="" attributes.
 */
const CSP = [
  "default-src 'self'",
  "img-src 'self' https://cdn.discordapp.com data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

module.exports = function securityHeaders(req, res, next) {
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  if (config.isProduction) {
    res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  }
  next();
};
