'use strict';

/**
 * Gatekeeper for every protected page, asset and API route.
 * - Logged in:  continues (and the response is marked non-cacheable so the
 *               browser's back button can't show private pages after logout).
 * - Logged out: API calls get 401 JSON, everything else goes to the login page.
 */
module.exports = function requireAuth(req, res, next) {
  if (req.session && req.session.user) {
    res.setHeader('Cache-Control', 'no-store');
    return next();
  }

  if (req.originalUrl.startsWith('/api/')) {
    return res.status(401).json({ error: 'unauthenticated' });
  }
  return res.redirect('/');
};
