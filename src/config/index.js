'use strict';

/**
 * Central configuration. Reads environment variables (from .env in development)
 * and fails fast with a clear message if something important is missing.
 * Secrets only ever live here, on the server.
 */

require('dotenv').config();

const env = process.env;

const REQUIRED = ['DISCORD_CLIENT_ID', 'DISCORD_CLIENT_SECRET', 'SESSION_SECRET'];
const isPlaceholder = (value) => /^(your_|change_me)/i.test(value);

const missing = REQUIRED.filter((key) => !env[key] || isPlaceholder(env[key]));
if (missing.length > 0) {
  console.error(
    `\nMissing or unset environment variables: ${missing.join(', ')}\n` +
      'Copy .env.example to .env and fill in the values (see README.md).\n'
  );
  process.exit(1);
}

if (env.SESSION_SECRET.length < 32) {
  console.error('\nSESSION_SECRET must be at least 32 characters long (see .env.example).\n');
  process.exit(1);
}

const port = Number(env.PORT) || 3000;
const baseUrl = (env.BASE_URL || `http://localhost:${port}`).replace(/\/+$/, '');
const isProduction = env.NODE_ENV === 'production';

module.exports = Object.freeze({
  port,
  baseUrl,
  isProduction,
  discord: Object.freeze({
    clientId: env.DISCORD_CLIENT_ID,
    clientSecret: env.DISCORD_CLIENT_SECRET,
    redirectUri: env.DISCORD_REDIRECT_URI || `${baseUrl}/auth/discord/callback`,
    scope: 'identify', // username, id and avatar only - no email, no servers
  }),
  session: Object.freeze({
    secret: env.SESSION_SECRET,
    cookieName: 'sid',
    maxAgeMs: 7 * 24 * 60 * 60 * 1000, // 7 days
  }),
});
