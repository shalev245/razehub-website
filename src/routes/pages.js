'use strict';

const fs = require('fs');
const path = require('path');
const express = require('express');
const requireAuth = require('../middleware/requireAuth');
const requireAllowedUser = require('../middleware/requireAllowedUser');
const { isAllowed } = require('../services/allowedUsers');
const keyStore = require('../services/keyStore');
const userStore = require('../services/userStore');

const router = express.Router();
const VIEWS_DIR = path.join(__dirname, '..', '..', 'views');

// The "Discord Server" tab opens this invite link in a new tab.
const DISCORD_INVITE = 'https://discord.gg/PCvtH7V55h';

const readView = (file) => fs.readFileSync(path.join(VIEWS_DIR, file), 'utf8');

/**
 * Builds a protected page: reads views/<view>.html, inserts the shared
 * navigation bar (views/partials/nav.html) where <!--NAV--> is, adds the extra
 * tabs for allowed users, shows the access pill (red "No access" or green
 * "Accessed" once the user has redeemed a key), and highlights the tab that
 * matches this page's URL.
 */
function renderPage(view, routePath, user) {
  // Remember who has logged in, so admins can search for them.
  userStore.touch({
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
  });

  const extraTabs = isAllowed(user.id) ? readView('partials/nav-allowed.html') : '';

  let nav = readView('partials/nav.html')
    .replace('<!--ALLOWED_TABS-->', extraTabs)
    .replace('{{DISCORD_INVITE}}', DISCORD_INVITE)
    .replace(
      `class="nav__link" href="${routePath}"`,
      `class="nav__link" href="${routePath}" aria-current="page"`
    );

  if (keyStore.hasRedeemed(user.id)) {
    // Keep their name and picture in the Admin list up to date.
    keyStore.refreshProfile({
      id: user.id,
      name: user.displayName,
      username: user.username,
      avatarUrl: user.avatarUrl,
    });

    nav = nav
      .replace('status-pill--no', 'status-pill--yes')
      .replace('>No access<', '>Accessed<');
  }

  return readView(`${view}.html`)
    .replace('<!--NAV-->', nav)
    .replaceAll('{{DISCORD_INVITE}}', DISCORD_INVITE);
}

/** Adds a protected page. Extra guards (like requireAllowedUser) run after login. */
function addPage(routePath, view, ...guards) {
  router.get(routePath, requireAuth, ...guards, (req, res) => {
    res.type('html').send(renderPage(view, routePath, req.session.user));
  });
}

/**
 * Protected pages. Their HTML lives in /views and is never served directly,
 * only through a route that runs requireAuth first.
 * To add a new page: create views/<name>.html (with <!--NAV--> in it), add its
 * tab to views/partials/nav.html (or nav-allowed.html), and add one line below.
 */
addPage('/dashboard', 'dashboard'); // Overview
addPage('/video', 'video');
addPage('/key-redeem', 'key-redeem');

// Old /discord-server address (bookmarks): send people to the invite link.
router.get('/discord-server', requireAuth, (req, res) => res.redirect(DISCORD_INVITE));

// Only for Discord IDs listed in allowed-users.txt
addPage('/admin', 'admin', requireAllowedUser);

module.exports = router;