'use strict';

/**
 * Everything that talks to Discord lives here: building the authorization URL,
 * exchanging the code for a token, and reading the user's profile.
 * Uses the built-in fetch (Node 18+), so no extra HTTP dependency is needed.
 */

const config = require('../config');

const API_BASE = 'https://discord.com/api/v10';
const AUTHORIZE_URL = 'https://discord.com/oauth2/authorize';
const CDN_BASE = 'https://cdn.discordapp.com';
const REQUEST_TIMEOUT_MS = 10000;

/** URL of Discord's official authorization page. */
function buildAuthorizeUrl(state) {
  const params = new URLSearchParams({
    client_id: config.discord.clientId,
    response_type: 'code',
    redirect_uri: config.discord.redirectUri,
    scope: config.discord.scope,
    state,
  });
  return `${AUTHORIZE_URL}?${params.toString()}`;
}

/** Trade the one-time authorization code for an access token (server-to-server). */
async function exchangeCode(code) {
  const response = await fetch(`${API_BASE}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.discord.clientId,
      client_secret: config.discord.clientSecret,
      grant_type: 'authorization_code',
      code,
      redirect_uri: config.discord.redirectUri,
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Discord token exchange failed (HTTP ${response.status})`);
  }
  return response.json();
}

/** Read the authenticated user's profile. */
async function fetchUser(accessToken) {
  const response = await fetch(`${API_BASE}/users/@me`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Discord user request failed (HTTP ${response.status})`);
  }
  return response.json();
}

/** Avatar URL for a Discord user, falling back to Discord's default avatars. */
function getAvatarUrl(user, size = 256) {
  if (user.avatar) {
    const extension = user.avatar.startsWith('a_') ? 'gif' : 'png';
    return `${CDN_BASE}/avatars/${user.id}/${user.avatar}.${extension}?size=${size}`;
  }

  const hasLegacyDiscriminator = user.discriminator && user.discriminator !== '0';
  const index = hasLegacyDiscriminator
    ? Number(user.discriminator) % 5
    : Number((BigInt(user.id) >> 22n) % 6n);
  return `${CDN_BASE}/embed/avatars/${index}.png`;
}

/** The small, safe subset of the profile we keep in the session. */
function toSessionUser(user) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.global_name || user.username,
    avatarUrl: getAvatarUrl(user),
  };
}

module.exports = {
  buildAuthorizeUrl,
  exchangeCode,
  fetchUser,
  getAvatarUrl,
  toSessionUser,
};
