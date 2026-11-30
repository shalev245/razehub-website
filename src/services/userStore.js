'use strict';

/**
 * Remembers the people who have logged in to the site (so admins can search for
 * them, even if they never redeemed a key) and the blacklist.
 *
 * Saved to data/users.json. (On a host with a temporary disk this file is wiped
 * on every restart or redeploy - use a database or a persistent disk there.)
 */

const fs = require('fs');
const path = require('path');

const TOUCH_AFTER_MS = 10 * 60 * 1000; // "last seen" is refreshed at most every 10 minutes

function createUserStore(filePath) {
  const data = load();
  let writeChain = Promise.resolve();

  function load() {
    let text;
    try {
      text = fs.readFileSync(filePath, 'utf8');
    } catch (err) {
      if (err.code !== 'ENOENT') console.error('[users] Could not read users file:', err.message);
      return { users: {}, blacklist: {} };
    }

    try {
      const parsed = JSON.parse(text);
      return {
        users: parsed.users && typeof parsed.users === 'object' ? parsed.users : {},
        blacklist: parsed.blacklist && typeof parsed.blacklist === 'object' ? parsed.blacklist : {},
      };
    } catch (err) {
      const backup = `${filePath}.damaged-${Date.now()}`;
      try {
        fs.copyFileSync(filePath, backup);
      } catch (copyErr) {
        console.error('[users] Could not back up damaged users file:', copyErr.message);
      }
      console.error(`[users] users.json is damaged, starting empty. Copy saved as ${backup}`);
      return { users: {}, blacklist: {} };
    }
  }

  /** Saves to disk. Writes are queued so they always happen in order. */
  function persist() {
    const snapshot = JSON.stringify(data, null, 2);
    writeChain = writeChain
      .then(async () => {
        await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
        const temp = `${filePath}.tmp`;
        await fs.promises.writeFile(temp, snapshot);
        await fs.promises.rename(temp, filePath);
      })
      .catch((err) => console.error('[users] Could not save users:', err.message));
    return writeChain;
  }

  /** Called whenever a logged-in person opens a page. */
  function touch(profile) {
    if (!profile || !profile.id) return;

    const now = new Date();
    const existing = data.users[profile.id];
    const changed = !existing
      || existing.username !== profile.username
      || existing.displayName !== profile.displayName
      || existing.avatarUrl !== profile.avatarUrl;
    const stale = existing && now.getTime() - Date.parse(existing.lastSeen) > TOUCH_AFTER_MS;
    if (!changed && !stale) return;

    data.users[profile.id] = {
      id: profile.id,
      username: profile.username,
      displayName: profile.displayName,
      avatarUrl: profile.avatarUrl,
      firstSeen: existing ? existing.firstSeen : now.toISOString(),
      lastSeen: now.toISOString(),
    };
    persist();
  }

  function get(id) {
    return data.users[id] ? { ...data.users[id] } : null;
  }

  function allIds() {
    return Object.keys(data.users);
  }

  /** The blacklist entry for this person, or null (expired entries are removed). */
  function getBlacklist(id) {
    const entry = data.blacklist[id];
    if (!entry) return null;
    if (entry.until && Date.parse(entry.until) <= Date.now()) {
      delete data.blacklist[id];
      persist();
      return null;
    }
    return { ...entry };
  }

  function blacklistedIds() {
    return Object.keys(data.blacklist).filter((id) => getBlacklist(id));
  }

  /** until = ISO date, or null for lifetime. */
  async function blacklist(id, until, by) {
    data.blacklist[id] = { until: until || null, at: new Date().toISOString(), by };
    await persist();
  }

  /** @returns {Promise<boolean>} true if they were blacklisted */
  async function unblacklist(id) {
    if (!getBlacklist(id)) return false;
    delete data.blacklist[id];
    await persist();
    return true;
  }

  return { touch, get, allIds, getBlacklist, blacklistedIds, blacklist, unblacklist };
}

// Default store used by the website. USERS_FILE is only meant for testing.
const DEFAULT_FILE = process.env.USERS_FILE || path.join(__dirname, '..', '..', 'data', 'users.json');

module.exports = { ...createUserStore(DEFAULT_FILE), createUserStore };