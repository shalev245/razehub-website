'use strict';

/**
 * Stores the keys that admins create and users redeem.
 *
 * Keys are kept in memory and saved to data/keys.json after every change, so they
 * survive a restart of the site. (On a host with a temporary disk, such as a free
 * hosting plan, that file is wiped on every restart or redeploy - use a database
 * or a persistent disk there.)
 *
 * Redeeming a key is "check and mark as used" in one synchronous step, so the
 * same key can never be redeemed twice, even if two people press Redeem at once.
 * Each Discord user can redeem only one key.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0, O, 1, I (easy to misread)
const GROUPS = 3;
const GROUP_LENGTH = 4;
const PREFIX = 'RAZE';

function generateKey() {
  const groups = [];
  for (let g = 0; g < GROUPS; g += 1) {
    let part = '';
    for (let i = 0; i < GROUP_LENGTH; i += 1) {
      part += ALPHABET[crypto.randomInt(ALPHABET.length)];
    }
    groups.push(part);
  }
  return `${PREFIX}-${groups.join('-')}`;
}

/** "raze-abcd efgh-2345" and "RAZEABCDEFGH2345" are treated as the same key. */
function canonical(input) {
  if (typeof input !== 'string' || input.length > 64) return '';
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function createStore(filePath) {
  let records = loadFromDisk();
  const index = new Map(); // canonical key -> record
  records.forEach((record) => index.set(canonical(record.key), record));

  let writeChain = Promise.resolve();

  function loadFromDisk() {
    let text;
    try {
      text = fs.readFileSync(filePath, 'utf8');
    } catch (err) {
      if (err.code !== 'ENOENT') console.error('[keys] Could not read keys file:', err.message);
      return [];
    }

    try {
      const data = JSON.parse(text);
      return Array.isArray(data.keys) ? data.keys : [];
    } catch (err) {
      // Never overwrite a damaged file: keep a copy so nothing is lost.
      const backup = `${filePath}.damaged-${Date.now()}`;
      try {
        fs.copyFileSync(filePath, backup);
      } catch (copyErr) {
        console.error('[keys] Could not back up damaged keys file:', copyErr.message);
      }
      console.error(`[keys] keys.json is damaged, starting empty. Copy saved as ${backup}`);
      return [];
    }
  }

  /** Saves to disk. Writes are queued so they always happen in order. */
  function persist() {
    const snapshot = JSON.stringify({ keys: records }, null, 2);
    writeChain = writeChain
      .then(async () => {
        await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
        const temp = `${filePath}.tmp`;
        await fs.promises.writeFile(temp, snapshot);
        await fs.promises.rename(temp, filePath);
      })
      .catch((err) => console.error('[keys] Could not save keys:', err.message));
    return writeChain;
  }

  /** All keys, newest first. */
  function list() {
    return records
      .map((record) => ({ ...record }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async function create(count, createdBy) {
    const created = [];
    const now = Date.now();

    for (let i = 0; i < count; i += 1) {
      let key = generateKey();
      while (index.has(canonical(key))) key = generateKey();

      // Slightly different timestamps keep a batch in a stable order.
      const record = { key, createdAt: new Date(now + i).toISOString(), createdBy };
      records.push(record);
      index.set(canonical(key), record);
      created.push({ ...record });
    }

    await persist();
    return created;
  }

  /** @returns {Promise<{ok: true} | {ok: false, reason: 'invalid' | 'used' | 'already_has_key'}>} */
  async function redeem(input, user) {
    // One key per Discord user. Checked in the same synchronous step as the
    // marking below, so two quick clicks can't redeem two keys.
    if (user && user.id && records.some((r) => r.redeemedBy && r.redeemedBy.id === user.id)) {
      return { ok: false, reason: 'already_has_key' };
    }

    const record = index.get(canonical(input));
    if (!record) return { ok: false, reason: 'invalid' };
    if (record.redeemedAt) return { ok: false, reason: 'used' };

    // Marked as used right here, before any waiting, so it can't be redeemed twice.
    record.redeemedAt = new Date().toISOString();
    record.redeemedBy = user;

    await persist();
    return { ok: true };
  }

  /**
   * Deletes one key, used or not. (Deleting a used key also removes the record
   * of who used it, so that person could redeem another key.)
   */
  async function remove(input) {
    const record = index.get(canonical(input));
    if (!record) return 'not_found';

    records = records.filter((r) => r !== record);
    index.delete(canonical(input));

    await persist();
    return 'deleted';
  }

  /**
   * Deletes many keys at once.
   * scope 'unused' keeps the redeemed keys; scope 'all' deletes everything
   * (users who redeemed a key could then redeem another one).
   * @returns {Promise<number>} how many keys were deleted
   */
  async function removeAll(scope) {
    const before = records.length;
    records = scope === 'unused' ? records.filter((r) => r.redeemedAt) : [];

    index.clear();
    records.forEach((record) => index.set(canonical(record.key), record));

    await persist();
    return before - records.length;
  }

  /** True if this Discord user has redeemed a key (that still exists). */
  function hasRedeemed(userId) {
    return records.some((r) => r.redeemedBy && r.redeemedBy.id === userId);
  }

  /**
   * Keeps the saved name, username and picture of someone who redeemed a key up
   * to date (and fills them in for keys redeemed before pictures were saved).
   */
  function refreshProfile(user) {
    let changed = false;
    records.forEach((record) => {
      const who = record.redeemedBy;
      if (!who || who.id !== user.id) return;
      ['name', 'username', 'avatarUrl'].forEach((field) => {
        if (user[field] && who[field] !== user[field]) {
          who[field] = user[field];
          changed = true;
        }
      });
    });
    if (changed) persist();
  }

  /** The key this Discord user redeemed, or null. */
  function keyOf(userId) {
    const record = records.find((r) => r.redeemedBy && r.redeemedBy.id === userId);
    return record ? { ...record } : null;
  }

  /**
   * Creates a key and redeems it for this user in one step (the "whitelist"
   * action). @returns {Promise<{ok: true, key: string} | {ok: false, reason: 'already_has_key'}>}
   */
  async function grant(user, createdBy) {
    if (records.some((r) => r.redeemedBy && r.redeemedBy.id === user.id)) {
      return { ok: false, reason: 'already_has_key' };
    }

    let key = generateKey();
    while (index.has(canonical(key))) key = generateKey();

    const now = new Date().toISOString();
    const record = {
      key,
      createdAt: now,
      createdBy,
      redeemedAt: now,
      redeemedBy: {
        id: user.id,
        name: user.name,
        username: user.username,
        avatarUrl: user.avatarUrl,
      },
    };
    records.push(record);
    index.set(canonical(key), record);

    await persist();
    return { ok: true, key };
  }

  /** Deletes the key this user redeemed (the "unwhitelist" action). @returns the deleted key or null */
  async function removeByUser(userId) {
    const record = records.find((r) => r.redeemedBy && r.redeemedBy.id === userId);
    if (!record) return null;

    records = records.filter((r) => r !== record);
    index.delete(canonical(record.key));

    await persist();
    return record.key;
  }

  return {
    list, create, redeem, remove, removeAll, hasRedeemed, refreshProfile, keyOf, grant, removeByUser,
  };
}

// Default store used by the website. KEYS_FILE is only meant for testing.
const DEFAULT_FILE = process.env.KEYS_FILE || path.join(__dirname, '..', '..', 'data', 'keys.json');

module.exports = { ...createStore(DEFAULT_FILE), createStore, generateKey, canonical };