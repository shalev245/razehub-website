'use strict';

const express = require('express');
const requireAuth = require('../middleware/requireAuth');
const requireAllowedUser = require('../middleware/requireAllowedUser');
const keyStore = require('../services/keyStore');
const userStore = require('../services/userStore');
const lookup = require('../services/discordLookup');

const router = express.Router();
const guard = [requireAuth, requireAllowedUser];

const ID_PATTERN = /^\d{17,20}$/;
const MAX_RESULTS = 20;
const UNIT_MS = { minutes: 60 * 1000, hours: 60 * 60 * 1000, days: 24 * 60 * 60 * 1000 };
const MAX_BLACKLIST_MS = 10 * 365 * UNIT_MS.days;

/* ---- Helpers --------------------------------------------------------------- */

/** What we know about this person (from their logins, or from a key they redeemed). */
function profileOf(id) {
  const seen = userStore.get(id);
  if (seen) {
    return {
      id,
      name: seen.displayName || seen.username,
      username: seen.username,
      avatarUrl: seen.avatarUrl,
    };
  }

  const record = keyStore.keyOf(id);
  if (record && record.redeemedBy) {
    const { name, username, avatarUrl } = record.redeemedBy;
    return { id, name, username, avatarUrl };
  }
  return null;
}

/** Everything the Admin page needs to show one person. */
function describe(id) {
  const profile = profileOf(id);
  const record = keyStore.keyOf(id);
  const banned = userStore.getBlacklist(id);
  const seen = userStore.get(id);

  return {
    id,
    known: Boolean(profile),
    name: profile ? profile.name : null,
    username: profile ? profile.username : null,
    avatarUrl: profile ? profile.avatarUrl : null,
    lastSeen: seen ? seen.lastSeen : null,
    key: record ? { key: record.key, redeemedAt: record.redeemedAt } : null,
    blacklist: banned
      ? { until: banned.until, at: banned.at, by: banned.by ? banned.by.name : null }
      : null,
  };
}

function adminOf(req) {
  const user = req.session.user;
  return { id: user.id, name: user.displayName };
}

/** Reads { lifetime: true } or { amount, unit } from the request. Returns { until } or null. */
function parseDuration(body) {
  if (!body) return null;
  if (body.lifetime === true) return { until: null };

  const amount = Number(body.amount);
  const unitMs = UNIT_MS[body.unit];
  if (!Number.isInteger(amount) || amount < 1 || !unitMs) return null;

  const total = amount * unitMs;
  if (total > MAX_BLACKLIST_MS) return null;
  return { until: new Date(Date.now() + total).toISOString() };
}

/** Runs an action for the Discord ID in the URL, after checking the ID looks right. */
function action(handler) {
  return async (req, res, next) => {
    try {
      const { id } = req.params;
      if (!ID_PATTERN.test(id)) return res.status(400).json({ error: 'invalid_user' });
      return await handler(req, res, id);
    } catch (err) {
      return next(err);
    }
  };
}

const fail = (res, status, error) => res.status(status).json({ error });
const done = (res, id) => res.json({ ok: true, user: describe(id) });

/* ---- Search ---------------------------------------------------------------- */

router.get('/admin/users', ...guard, async (req, res, next) => {
  try {
    const query = String(req.query.q || '').trim().toLowerCase().replace(/^@/, '').slice(0, 100);

    // Nothing is listed until the admin searches for someone.
    if (!query) {
      return res.json({ users: [], total: 0, discordSearch: lookup.canSearchByName, bot: 'ok' });
    }

    // Ask Discord itself, so people who never logged in can be found too.
    const remote = ID_PATTERN.test(query)
      ? [await lookup.findById(query)].filter(Boolean)
      : await lookup.searchMembers(query);
    // Remember them (name + picture) so the cards show properly.
    remote.forEach((p) => userStore.remember(p));

    // Everyone we know: logged in, redeemed a key, blacklisted or found on Discord.
    const ids = new Set([...userStore.allIds(), ...userStore.blacklistedIds()]);
    keyStore.list().forEach((record) => {
      if (record.redeemedBy && record.redeemedBy.id) ids.add(record.redeemedBy.id);
    });

    const remoteIds = new Set(remote.map((p) => p.id));
    let people = [...ids].map(describe).filter((p) => remoteIds.has(p.id)
      || [p.name, p.username, p.id].some((value) => value && String(value).toLowerCase().includes(query)));

    people.sort((a, b) => (b.lastSeen || '').localeCompare(a.lastSeen || '')
      || String(a.name).localeCompare(String(b.name)));

    // A full Discord ID can always be managed.
    if (ID_PATTERN.test(query) && !people.some((p) => p.id === query)) {
      people.unshift(describe(query));
    }

    return res.json({
      users: people.slice(0, MAX_RESULTS),
      total: people.length,
      discordSearch: lookup.canSearchByName,
      bot: lookup.status(),
    });
  } catch (err) {
    return next(err);
  }
});

/* ---- The five actions ------------------------------------------------------- */

// 1. Whitelist: creates a key and redeems it for them.
router.post('/admin/users/:id/whitelist', ...guard, action(async (req, res, id) => {
  if (userStore.getBlacklist(id)) return fail(res, 409, 'blacklisted');

  const result = await keyStore.grant(profileOf(id) || { id, name: 'Unknown user' }, adminOf(req));
  if (!result.ok) return fail(res, 409, result.reason);
  return done(res, id);
}));

// 2. Unwhitelist: deletes their key.
router.post('/admin/users/:id/unwhitelist', ...guard, action(async (req, res, id) => {
  const removed = await keyStore.removeByUser(id);
  if (!removed) return fail(res, 409, 'no_key');
  return done(res, id);
}));

// 3. Blacklist: removes their key (if any) and stops them from redeeming, for a time or forever.
router.post('/admin/users/:id/blacklist', ...guard, action(async (req, res, id) => {
  const duration = parseDuration(req.body);
  if (!duration) return fail(res, 400, 'invalid_duration');

  await keyStore.removeByUser(id);
  await userStore.blacklist(id, duration.until, adminOf(req));
  return done(res, id);
}));

// 4. Unblacklist: lifts the blacklist.
router.post('/admin/users/:id/unblacklist', ...guard, action(async (req, res, id) => {
  const lifted = await userStore.unblacklist(id);
  if (!lifted) return fail(res, 409, 'not_blacklisted');
  return done(res, id);
}));

// 5. Force redeem: redeems a key the admin typed, for the person the admin chose.
router.post('/admin/users/:id/force-redeem', ...guard, action(async (req, res, id) => {
  if (userStore.getBlacklist(id)) return fail(res, 409, 'blacklisted');

  const result = await keyStore.redeem(req.body ? req.body.key : undefined, profileOf(id) || { id, name: 'Unknown user' });
  if (!result.ok) return fail(res, result.reason === 'invalid' ? 400 : 409, result.reason);
  return done(res, id);
}));

module.exports = router;