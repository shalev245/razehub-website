/**
 * Admin page: add, change and delete the video that whitelisted people can watch.
 * The file is sent to the server as it is (no re-encoding), with a progress bar.
 */
(() => {
  'use strict';

  const MESSAGES = {
    bad_type: 'Only .mp4 and .webm videos are accepted.',
    too_large: 'That video is too big.',
    no_length: 'Could not read the size of the file. Try another file.',
    invalid_file: 'That file is not a real MP4 or WebM video.',
    no_video: 'There is no video.',
    network: 'The upload was interrupted. Check your connection and try again.',
    default: 'Something went wrong. Please try again.',
  };

  const $ = (id) => document.getElementById(id);
  const els = {
    form: $('video-form'),
    file: $('video-file'),
    caption: $('video-caption'),
    upload: $('video-upload'),
    progress: $('video-progress'),
    message: $('video-message'),
    current: $('video-current'),
    name: $('video-name'),
    meta: $('video-meta'),
    captionEdit: $('video-caption-edit'),
    captionSave: $('video-caption-save'),
    remove: $('video-delete'),
    limit: $('video-limit'),
  };

  let maxBytes = 0;

  /* ---- Helpers ------------------------------------------------------------- */

  function formatSize(bytes) {
    if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
    if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  function showMessage(text, type) {
    els.message.textContent = text;
    els.message.className = `panel__message panel__message--${type}`;
    els.message.hidden = false;
  }

  async function api(path, options = {}) {
    const headers = { Accept: 'application/json' };
    if (options.body) headers['Content-Type'] = 'application/json';

    const response = await fetch(path, { credentials: 'same-origin', ...options, headers });
    if (response.status === 401) {
      window.location.replace('/');
      throw new Error('unauthenticated');
    }
    if (response.status === 403) {
      window.location.replace('/dashboard');
      throw new Error('forbidden');
    }

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error || `HTTP ${response.status}`);
      error.code = data.error;
      throw error;
    }
    return data;
  }

  /* ---- Current video -------------------------------------------------------- */

  function showCurrent(video) {
    els.current.hidden = !video;
    if (!video) return;

    els.name.textContent = video.name;
    const when = new Date(video.uploadedAt);
    els.meta.textContent = [
      formatSize(video.size),
      Number.isNaN(when.getTime()) ? '' : `added ${when.toLocaleString()}`,
      video.uploadedBy ? `by ${video.uploadedBy}` : '',
    ].filter(Boolean).join(' · ');
    els.captionEdit.value = video.caption || '';
  }

  async function load() {
    try {
      const data = await api('/api/admin/video');
      maxBytes = data.maxMb * 1024 * 1024;
      els.limit.textContent = `Up to ${data.maxMb} MB. MP4 or WebM.`;
      showCurrent(data.video);
    } catch (err) {
      if (err.message === 'unauthenticated' || err.message === 'forbidden') return;
      console.error('Could not load the video info:', err);
      showMessage(MESSAGES.default, 'error');
    }
  }

  /* ---- Upload --------------------------------------------------------------- */

  function upload(file, caption) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const query = new URLSearchParams({ name: file.name, caption });
      xhr.open('PUT', `/api/admin/video?${query.toString()}`);
      xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');

      xhr.upload.addEventListener('progress', (event) => {
        if (event.lengthComputable) els.progress.value = Math.round((event.loaded / event.total) * 100);
      });
      xhr.addEventListener('load', () => {
        let data = {};
        try { data = JSON.parse(xhr.responseText); } catch (err) { /* not JSON */ }

        if (xhr.status === 401) { window.location.replace('/'); return; }
        if (xhr.status === 403) { window.location.replace('/dashboard'); return; }
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(data);
        } else {
          reject(Object.assign(new Error(data.error || `HTTP ${xhr.status}`), { code: data.error }));
        }
      });
      xhr.addEventListener('error', () => reject(Object.assign(new Error('network'), { code: 'network' })));
      xhr.addEventListener('abort', () => reject(Object.assign(new Error('network'), { code: 'network' })));
      xhr.send(file);
    });
  }

  els.form.addEventListener('submit', async (event) => {
    event.preventDefault();

    const file = els.file.files[0];
    if (!file) {
      showMessage('Choose a video file first.', 'error');
      return;
    }
    if (!/\.(mp4|webm)$/i.test(file.name)) {
      showMessage(MESSAGES.bad_type, 'error');
      return;
    }
    if (maxBytes && file.size > maxBytes) {
      showMessage(`That video is ${formatSize(file.size)}. The limit is ${formatSize(maxBytes)}.`, 'error');
      return;
    }
    if (els.current.hidden === false
      && !window.confirm('This replaces the current video. Continue?')) return;

    els.upload.disabled = true;
    els.progress.value = 0;
    els.progress.hidden = false;
    showMessage('Uploading... keep this page open.', 'ok');

    try {
      const data = await upload(file, els.caption.value.trim());
      showCurrent(data.video);
      els.form.reset();
      showMessage('Video added. Whitelisted people can now watch it in the Video tab.', 'ok');
    } catch (err) {
      console.error('Upload failed:', err);
      showMessage(MESSAGES[err.code] || MESSAGES.default, 'error');
    } finally {
      els.upload.disabled = false;
      els.progress.hidden = true;
    }
  });

  /* ---- Caption and delete ----------------------------------------------------- */

  els.captionSave.addEventListener('click', async () => {
    els.captionSave.disabled = true;
    try {
      const data = await api('/api/admin/video', {
        method: 'PATCH',
        body: JSON.stringify({ caption: els.captionEdit.value }),
      });
      showCurrent(data.video);
      showMessage('Caption saved.', 'ok');
    } catch (err) {
      if (err.message === 'unauthenticated' || err.message === 'forbidden') return;
      showMessage(MESSAGES[err.code] || MESSAGES.default, 'error');
    } finally {
      els.captionSave.disabled = false;
    }
  });

  els.remove.addEventListener('click', async () => {
    if (!window.confirm('Delete the video? Nobody will be able to watch it until you add a new one.')) return;
    els.remove.disabled = true;
    try {
      await api('/api/admin/video', { method: 'DELETE' });
      showCurrent(null);
      showMessage('Video deleted.', 'ok');
    } catch (err) {
      if (err.message === 'unauthenticated' || err.message === 'forbidden') return;
      showMessage(MESSAGES[err.code] || MESSAGES.default, 'error');
    } finally {
      els.remove.disabled = false;
    }
  });

  load();
})();