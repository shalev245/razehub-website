'use strict';

/**
 * Reads the list of allowed Discord user IDs from allowed-users.txt
 * (one ID per line, "#" starts a comment).
 *
 * The file is read every time it is needed, so changes take effect right away
 * without restarting the site. If the file is missing or unreadable, nobody
 * is allowed.
 */

const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', '..', 'allowed-users.txt');
const ID_PATTERN = /^\d{17,20}$/; // Discord IDs are 17-20 digits

function readAllowedIds() {
  const ids = new Set();

  let text;
  try {
    text = fs.readFileSync(FILE, 'utf8');
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.error('[allowed-users] Could not read allowed-users.txt:', err.message);
    }
    return ids;
  }

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.split('#')[0].trim(); // drop comments and spaces
    if (ID_PATTERN.test(line)) ids.add(line);
  }
  return ids;
}

function isAllowed(userId) {
  return typeof userId === 'string' && readAllowedIds().has(userId);
}

module.exports = { isAllowed };1039473209520705567,1454864750444806207,1543868320015589477