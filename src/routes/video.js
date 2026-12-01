'use strict';

const fs = require('fs');
const path = require('path');
const { Transform } = require('stream');
const { pipeline } = require('stream/promises');
const express = require('express');
const requireAuth = require('../middleware/requireAuth');
const requireAllowedUser = require('../middleware/requireAllowedUser');
const { isAllowed } = require('../services/allowedUsers');
const keyStore = require('../services/keyStore');
const videoStore = require('../services/videoStore');

const router = express.Router();
const guard = [requireAuth, requireAllowedUser];

const MAX_MB = Number(process.env.VIDEO_MAX_MB) || 500;
const MAX_BYTES = MAX_MB * 1024 * 1024;
const MAX_CAPTION = 300;
const TYPES = { '.mp4': 'video/mp4', '.webm': 'video/webm' };

/* ---- Helpers --------------------------------------------------------------- */

/** Who may watch: people with a redeemed/whitelisted key, and admins. */
function canWatch(user) {
  return Boolean(user) && (keyStore.hasRedeemed(user.id) || isAllowed(user.id));
}

function cleanCaption(value) {
  return String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, MAX_CAPTION);
}

function cleanName(value) {
  return path.basename(String(value || 'video')).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 120) || 'video';
}

/** What the Admin page is allowed to see about the video. */
function adminView(meta) {
  if (!meta) return null;
  return {
    name: meta.name,
    caption: meta.caption,
    size: meta.size,
    type: meta.type,
    uploadedAt: meta.uploadedAt,
    uploadedBy: meta.uploadedBy ? meta.uploadedBy.name : null,
  };
}

/** Checks the first bytes, so a renamed .exe or .txt is not accepted as a video. */
async function looksLikeVideo(file, ext) {
  const handle = await fs.promises.open(file, 'r');
  try {
    const head = Buffer.alloc(12);
    const { bytesRead } = await handle.read(head, 0, 12, 0);
    if (bytesRead < 12) return false;
    if (ext === '.mp4') return head.toString('latin1', 4, 8) === 'ftyp';
    if (ext === '.webm') return head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3;
    return false;
  } finally {
    await handle.close();
  }
}

const fail = (res, status, error) => res.status(status).json({ error });

/* ---- Watching (any logged-in user; only whitelisted people get the video) -- */

router.get('/video/info', requireAuth, (req, res) => {
  const user = req.session.user;
  const meta = videoStore.get();
  const allowed = canWatch(user);

  res.setHeader('Cache-Control', 'no-store');
  res.json({
    canWatch: allowed,
    hasVideo: Boolean(meta),
    // The video address is only handed out to people who may watch.
    video: allowed && meta
      ? { caption: meta.caption, type: meta.type, src: `/api/video/stream?v=${encodeURIComponent(meta.file)}` }
      : null,
    viewer: { id: user.id, name: user.displayName },
  });
});

router.get('/video/stream', requireAuth, (req, res, next) => {
  if (!canWatch(req.session.user)) return fail(res, 403, 'not_whitelisted');

  const meta = videoStore.get();
  if (!meta) return fail(res, 404, 'no_video');

  // sendFile also handles seeking (Range requests), which the player needs.
  return res.sendFile(videoStore.filePath(), {
    cacheControl: false,
    headers: {
      'Content-Type': meta.type,
      'Content-Disposition': 'inline',
      'Cache-Control': 'private, no-store',
    },
  }, (err) => {
    if (err && !res.headersSent) next(err);
  });
});

/* ---- Admin: see, upload, change the caption, delete ---------------------- */

router.get('/admin/video', ...guard, (req, res) => {
  res.json({ video: adminView(videoStore.get()), maxMb: MAX_MB });
});

// The browser sends the raw file as the request body: PUT /api/admin/video?name=a.mp4&caption=...
router.put('/admin/video', ...guard, async (req, res, next) => {
  let temp = null;
  try {
    const name = cleanName(req.query.name);
    const ext = path.extname(name).toLowerCase();
    if (!TYPES[ext]) return fail(res, 415, 'bad_type');

    const length = Number(req.headers['content-length']);
    if (!Number.isFinite(length) || length <= 0) return fail(res, 411, 'no_length');
    if (length > MAX_BYTES) {
      res.setHeader('Connection', 'close');
      return fail(res, 413, 'too_large');
    }

    await videoStore.ensureDir();
    temp = videoStore.tempPath();

    let received = 0;
    const counter = new Transform({
      transform(chunk, encoding, callback) {
        received += chunk.length;
        if (received > MAX_BYTES) return callback(Object.assign(new Error('too_large'), { code: 'too_large' }));
        return callback(null, chunk);
      },
    });
    await pipeline(req, counter, fs.createWriteStream(temp));

    if (!(await looksLikeVideo(temp, ext))) {
      await fs.promises.rm(temp, { force: true });
      return fail(res, 400, 'invalid_file');
    }

    const user = req.session.user;
    const meta = await videoStore.replace(temp, {
      name,
      ext,
      type: TYPES[ext],
      size: received,
      caption: cleanCaption(req.query.caption),
      uploadedAt: new Date().toISOString(),
      uploadedBy: { id: user.id, name: user.displayName },
    });
    temp = null;
    return res.status(201).json({ ok: true, video: adminView(meta) });
  } catch (err) {
    if (temp) await fs.promises.rm(temp, { force: true }).catch(() => {});
    if (err.code === 'too_large') {
      res.setHeader('Connection', 'close');
      return fail(res, 413, 'too_large');
    }
    if (err.code === 'ERR_STREAM_PREMATURE_CLOSE' || req.aborted) return undefined; // the browser stopped the upload
    return next(err);
  }
});

router.patch('/admin/video', ...guard, async (req, res, next) => {
  try {
    const ok = await videoStore.setCaption(cleanCaption(req.body && req.body.caption));
    if (!ok) return fail(res, 404, 'no_video');
    return res.json({ ok: true, video: adminView(videoStore.get()) });
  } catch (err) {
    return next(err);
  }
});

router.delete('/admin/video', ...guard, async (req, res, next) => {
  try {
    const removed = await videoStore.clear();
    if (!removed) return fail(res, 404, 'no_video');
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;