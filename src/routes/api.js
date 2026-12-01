'use strict';

const express = require('express');
const requireAuth = require('../middleware/requireAuth');
const keysRoutes = require('./keys');
const usersRoutes = require('./users');
const videoRoutes = require('./video');

const router = express.Router();

// Reads JSON request bodies (only for requests sent as application/json).
router.use(express.json({ limit: '2kb' }));

/** The currently logged-in user (used by the frontend to render the profile). */
router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.session.user });
});

router.use(keysRoutes);
router.use(usersRoutes);
router.use(videoRoutes);

// A broken or oversized JSON body is the sender's mistake, not a server error.
// eslint-disable-next-line no-unused-vars
router.use((err, req, res, next) => {
  if (err && (err.type === 'entity.parse.failed' || err.type === 'entity.too.large')) {
    return res.status(400).json({ error: 'bad_request' });
  }
  return next(err);
});

module.exports = router;