'use strict';

const crypto = require('crypto');
const express = require('express');

const config = require('../config');
const discord = require('../services/discord');

const router = express.Router();

// Promise wrappers around express-session's callback API.
const regenerateSession = (req) =>
  new Promise((resolve, reject) => req.session.regenerate((err) => (err ? reject(err) : resolve())));
const saveSession = (req) =>
  new Promise((resolve, reject) => req.session.save((err) => (err ? reject(err) : resolve())));

function statesMatch(received, expected) {
  if (typeof received !== 'string' || typeof expected !== 'string') return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Step 1 - send the visitor to Discord's official authorization page.
 * A random "state" value is stored in the session and checked on the way back
 * to protect against cross-site request forgery.
 */
router.get('/discord', async (req, res) => {
  try {
    req.session.oauthState = crypto.randomBytes(24).toString('hex');
    await saveSession(req);
    res.redirect(discord.buildAuthorizeUrl(req.session.oauthState));
  } catch (err) {
    console.error('[auth] Could not start login:', err.message);
    res.redirect('/?error=auth_failed');
  }
});

/**
 * Step 2 - Discord sends the visitor back here with a one-time code.
 * We exchange it for a token (using the secret, server-side only), read the
 * profile, and create a fresh logged-in session.
 */
router.get('/discord/callback', async (req, res) => {
  const { code, state, error } = req.query;
  const expectedState = req.session.oauthState;
  delete req.session.oauthState; // single use

  if (error) {
    return res.redirect(`/?error=${error === 'access_denied' ? 'access_denied' : 'auth_failed'}`);
  }
  if (!statesMatch(state, expectedState) || typeof code !== 'string' || !code) {
    return res.redirect('/?error=invalid_state');
  }

  try {
    const token = await discord.exchangeCode(code);
    const profile = await discord.fetchUser(token.access_token);

    // New session ID on login prevents session fixation.
    await regenerateSession(req);
    req.session.user = discord.toSessionUser(profile);
    await saveSession(req);

    res.redirect('/dashboard');
  } catch (err) {
    console.error('[auth] Discord login failed:', err.message);
    res.redirect('/?error=auth_failed');
  }
});

/** Log out: destroy the server-side session and clear the cookie. */
router.post('/logout', (req, res) => {
  req.session.destroy((err) => {
    res.clearCookie(config.session.cookieName, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.isProduction,
    });
    if (err) {
      console.error('[auth] Logout failed:', err.message);
      return res.status(500).json({ ok: false });
    }
    res.json({ ok: true });
  });
});

module.exports = router;
