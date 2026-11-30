'use strict';

const express = require('express');
const requireAuth = require('../middleware/requireAuth');
const requireAllowedUser = require('../middleware/requireAllowedUser');
const keyStore = require('../services/keyStore');
const userStore = require('../services/userStore');

const router = express.Router();

const MAX_KEYS_PER_REQUEST = 20;

/* ---- Admin (allowed users only): list, create and delete keys ------------ */

router.get('/admin/keys', requireAuth, requireAllowedUser, (req, res) => {
  res.json({ keys: keyStore.list() });
});

router.post('/admin/keys', requireAuth, requireAllowedUser, async (req, res, next) => {
  try {
    const count = Number(req.body && req.body.count !== undefined ? req.body.count : 1);
    if (!Number.isInteger(count) || count < 1 || count > MAX_KEYS_PER_REQUEST) {
      return res.status(400).json({ error: 'invalid_count' });
    }

    const user = req.session.user;
    const created = await keyStore.create(count, { id: user.id, name: user.displayName });
    return res.status(201).json({ keys: created });
  } catch (err) {
    return next(err);
  }
});

// Delete many keys at once: DELETE /api/admin/keys?scope=unused  or  ?scope=all
router.delete('/admin/keys', requireAuth, requireAllowedUser, async (req, res, next) => {
  try {
    const { scope } = req.query;
    if (scope !== 'unused' && scope !== 'all') {
      return res.status(400).json({ error: 'invalid_scope' });
    }
    const deleted = await keyStore.removeAll(scope);
    return res.json({ ok: true, deleted });
  } catch (err) {
    return next(err);
  }
});

router.delete('/admin/keys/:key', requireAuth, requireAllowedUser, async (req, res, next) => {
  try {
    const result = await keyStore.remove(req.params.key);
    if (result === 'not_found') return res.status(404).json({ error: 'not_found' });
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

/* ---- Redeem (any logged-in user) ----------------------------------------- */

router.post('/keys/redeem', requireAuth, async (req, res, next) => {
  try {
    const user = req.session.user;
    const banned = userStore.getBlacklist(user.id);
    if (banned) return res.status(403).json({ error: 'blacklisted', until: banned.until });

    const key = req.body ? req.body.key : undefined;
    const result = await keyStore.redeem(key, {
      id: user.id,
      name: user.displayName,
      username: user.username,
      avatarUrl: user.avatarUrl,
    });

    if (!result.ok) {
      return res.status(result.reason === 'invalid' ? 400 : 409).json({ error: result.reason });
    }
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;