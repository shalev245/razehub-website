'use strict';

const { isAllowed } = require('../services/allowedUsers');

/**
 * Use AFTER requireAuth on pages and API routes that only allowed users may use.
 * Hiding a tab is not enough on its own, so the page itself is protected too.
 * Anyone not listed in allowed-users.txt gets a 403 error on API routes and is
 * sent back to the Overview page on normal pages.
 */
module.exports = function requireAllowedUser(req, res, next) {
  if (req.session && req.session.user && isAllowed(req.session.user.id)) {
    return next();
  }

  if (req.originalUrl.startsWith('/api/')) {
    return res.status(403).json({ error: 'forbidden' });
  }
  return res.redirect('/dashboard');
};