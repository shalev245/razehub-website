'use strict';

/**
 * Keeps the one video that whitelisted people can watch.
 *
 * The video file and a small info file (video.json: name, caption, size ...)
 * live in data/video/. (On a host with a temporary disk, such as a free hosting
 * plan, this folder is wiped on every restart or redeploy - use a persistent
 * disk or cloud storage there.)
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DIR = process.env.VIDEO_DIR || path.join(__dirname, '..', '..', 'data', 'video');
const META_FILE = path.join(DIR, 'video.json');

let meta = load();

function load() {
  try {
    const parsed = JSON.parse(fs.readFileSync(META_FILE, 'utf8'));
    if (parsed && parsed.file && fs.existsSync(path.join(DIR, parsed.file))) return parsed;
  } catch (err) {
    if (err.code !== 'ENOENT') console.error('[video] Could not read video info:', err.message);
  }
  return null;
}

async function writeMeta() {
  await fs.promises.mkdir(DIR, { recursive: true });
  const temp = `${META_FILE}.tmp`;
  await fs.promises.writeFile(temp, JSON.stringify(meta, null, 2));
  await fs.promises.rename(temp, META_FILE);
}

const removeFile = (name) => fs.promises.rm(path.join(DIR, name), { force: true }).catch(() => {});

/** The current video's info, or null. */
function get() {
  return meta ? { ...meta } : null;
}

/** Full path of the current video file, or null. */
function filePath() {
  return meta ? path.join(DIR, meta.file) : null;
}

async function ensureDir() {
  await fs.promises.mkdir(DIR, { recursive: true });
}

/** A fresh name for a file that is still uploading. */
function tempPath() {
  return path.join(DIR, `upload-${crypto.randomBytes(6).toString('hex')}.tmp`);
}

/** Makes the uploaded temp file the current video (the old one is deleted). */
async function replace(tempFile, info) {
  const file = `video-${Date.now()}${info.ext}`;
  await fs.promises.rename(tempFile, path.join(DIR, file));

  const old = meta;
  meta = { ...info, file };
  await writeMeta();
  if (old) await removeFile(old.file);
  return get();
}

async function setCaption(caption) {
  if (!meta) return false;
  meta.caption = caption;
  await writeMeta();
  return true;
}

/** Deletes the current video. @returns {Promise<boolean>} false if there was none */
async function clear() {
  if (!meta) return false;
  const old = meta;
  meta = null;
  await removeFile(old.file);
  await removeFile('video.json');
  return true;
}

module.exports = { get, filePath, ensureDir, tempPath, replace, setCaption, clear };