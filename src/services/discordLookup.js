'use strict';

/**
 * Finds people on Discord itself (not only people who logged in to the site).
 * Needs a bot token in .env:
 *   DISCORD_BOT_TOKEN  - your bot's token (Developer Portal -> Bot -> Reset Token)
 *   DISCORD_GUILD_ID   - the ID of your Discord server (to search by name)
 * Without a token this does nothing and the Admin search only knows people who
 * logged in to the site.
 */

const discord = require('./discord');

const API_BASE = 'https://discord.com/api/v10';
const TIMEOUT_MS = 8000;

const token = process.env.DISCORD_BOT_TOKEN;
const guildId = process.env.DISCORD_GUILD_ID;

const enabled = Boolean(token && !/^your_/i.test(token));
const canSearchByName = enabled && Boolean(guildId && /^\d{17,20}$/.test(guildId));

let lastError = '';

/** What the Admin page shows when the search finds nothing. */
function status() {
  if (!enabled) return 'off';
  if (!canSearchByName) return 'no_guild';
  return lastError || 'ok';
}

function toProfile(user) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.global_name || user.username,
    avatarUrl: discord.getAvatarUrl(user),
  };
}

async function call(path) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: { Authorization: `Bot ${token}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(`HTTP ${response.status}${body.message ? ` - ${body.message}` : ''}`);
  }
  lastError = '';
  return response.json();
}

/** Any Discord user by ID. Returns a profile or null. */
async function findById(id) {
  if (!enabled) return null;
  try {
    return toProfile(await call(`/users/${id}`));
  } catch (err) {
    lastError = err.message;
    console.error('[lookup]', err.message);
    return null;
  }
}

/** Members of your Discord server whose name starts with the text. */
async function searchMembers(query) {
  if (!canSearchByName || !query) return [];
  try {
    const members = await call(`/guilds/${guildId}/members/search?query=${encodeURIComponent(query)}&limit=10`);
    return members.filter((m) => m.user).map((m) => {
      const profile = toProfile(m.user);
      if (m.nick) profile.displayName = m.nick;
      return profile;
    });
  } catch (err) {
    lastError = err.message;
    console.error('[lookup]', err.message);
    return [];
  }
}

module.exports = { enabled, canSearchByName, status, findById, searchMembers };