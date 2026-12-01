/**
 * Video page.
 *  - Not whitelisted: the player stays blurry with "You are not whitelisted!".
 *    The video address is never sent to them.
 *  - Whitelisted: a player with play/pause, seeking, volume, full screen and keys.
 *
 * Protection (a website cannot stop screen recording completely):
 *  - the video can only be fetched by whitelisted, logged-in people
 *  - no download button, right-click menu or picture-in-picture
 *  - the viewer's name + Discord ID drift over the picture
 *  - the picture goes black and pauses while this window is not in front
 */
(() => {
  'use strict';

  // Set to false to keep playing when the window is not in front.
  const BLACK_OUT_WHEN_NOT_IN_FRONT = true;
  const IDLE_HIDE_MS = 2500;
  const SKIP_SECONDS = 5;
  const MARK_COUNT = 3;
  const MARK_MOVE_MS = 7000;

  const $ = (id) => document.getElementById(id);
  const els = {
    stage: $('vstage'),
    player: $('vplayer'),
    video: $('video'),
    marks: $('vmarks'),
    big: $('vbig'),
    play: $('vplay'),
    mute: $('vmute'),
    volume: $('vvolume'),
    seek: $('vseek'),
    time: $('vtime'),
    full: $('vfull'),
    cover: $('vcover'),
    coverBtn: $('vcover-btn'),
    empty: $('vempty'),
    caption: $('vcaption'),
  };

  let ready = false;
  let seeking = false;
  let idleTimer = null;

  /* ---- Helpers ------------------------------------------------------------- */

  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
    const total = Math.floor(seconds);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = String(total % 60).padStart(2, '0');
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
  }

  const fullscreenElement = () => document.fullscreenElement || document.webkitFullscreenElement || null;

  /* ---- State: locked / empty / ready ------------------------------------------- */

  function setState(state) {
    els.stage.dataset.state = state;
    els.empty.hidden = state !== 'empty';
    // A locked player cannot be focused or clicked at all.
    els.player.inert = state === 'locked';
    els.player.setAttribute('aria-hidden', state === 'ready' ? 'false' : 'true');
  }

  /* ---- Drifting name marks ---------------------------------------------------- */

  function startMarks(viewer) {
    const text = `${viewer.name} · ${viewer.id}`;
    const marks = [];

    function place() {
      marks.forEach((mark) => {
        mark.style.left = `${Math.round(2 + Math.random() * 55)}%`;
        mark.style.top = `${Math.round(6 + Math.random() * 82)}%`;
      });
    }

    function build() {
      els.marks.replaceChildren();
      marks.length = 0;
      for (let i = 0; i < MARK_COUNT; i += 1) {
        const mark = document.createElement('span');
        mark.className = 'vmark';
        mark.textContent = text;
        els.marks.append(mark);
        marks.push(mark);
      }
      place();
    }

    build();
    window.setInterval(place, MARK_MOVE_MS);

    // If someone deletes the marks in the developer tools, stop the video.
    new MutationObserver(() => {
      if (els.marks.childElementCount !== MARK_COUNT) {
        els.video.pause();
        build();
      }
    }).observe(els.marks, { childList: true });
  }

  /* ---- Controls ---------------------------------------------------------------- */

  function togglePlay() {
    if (els.video.paused || els.video.ended) {
      els.video.play().catch(() => {});
    } else {
      els.video.pause();
    }
  }

  function toggleMute() {
    els.video.muted = !els.video.muted;
    if (!els.video.muted && els.video.volume === 0) els.video.volume = 0.5;
  }

  function skip(seconds) {
    const duration = els.video.duration || 0;
    els.video.currentTime = Math.max(0, Math.min(duration, els.video.currentTime + seconds));
  }

  function toggleFullscreen() {
    if (fullscreenElement()) {
      (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      return;
    }
    // The whole player goes full screen, so the name marks and controls stay on.
    const request = els.player.requestFullscreen || els.player.webkitRequestFullscreen;
    if (request) {
      const result = request.call(els.player);
      if (result && result.catch) result.catch(() => {});
    } else if (els.video.webkitEnterFullscreen) {
      els.video.webkitEnterFullscreen(); // iPhone Safari
    }
  }

  function wakeControls() {
    els.player.classList.remove('is-idle');
    window.clearTimeout(idleTimer);
    if (!els.video.paused) {
      idleTimer = window.setTimeout(() => els.player.classList.add('is-idle'), IDLE_HIDE_MS);
    }
  }

  function updateTime() {
    const { currentTime, duration } = els.video;
    els.time.textContent = `${formatTime(currentTime)} / ${formatTime(duration)}`;
    if (!seeking && duration) els.seek.value = String(Math.round((currentTime / duration) * 1000));
  }

  /* ---- Black out while the window is not in front ------------------------------ */

  function coverOn() {
    if (!ready || !BLACK_OUT_WHEN_NOT_IN_FRONT) return;
    els.video.pause();
    els.cover.hidden = false;
  }

  function coverOff() {
    els.cover.hidden = true;
  }

  /* ---- Wiring ------------------------------------------------------------------ */

  function bindPlayer() {
    const { video, player } = els;

    els.big.addEventListener('click', togglePlay);
    els.play.addEventListener('click', togglePlay);
    els.mute.addEventListener('click', toggleMute);
    els.full.addEventListener('click', toggleFullscreen);
    video.addEventListener('click', togglePlay);
    video.addEventListener('dblclick', toggleFullscreen);

    els.volume.addEventListener('input', () => {
      video.volume = Number(els.volume.value);
      video.muted = video.volume === 0;
    });

    els.seek.addEventListener('input', () => {
      seeking = true;
      if (video.duration) video.currentTime = (Number(els.seek.value) / 1000) * video.duration;
    });
    els.seek.addEventListener('change', () => { seeking = false; });

    video.addEventListener('timeupdate', updateTime);
    video.addEventListener('loadedmetadata', updateTime);
    video.addEventListener('play', () => { player.classList.add('is-playing'); wakeControls(); });
    video.addEventListener('pause', () => { player.classList.remove('is-playing'); wakeControls(); });
    video.addEventListener('ended', () => { player.classList.remove('is-playing'); wakeControls(); });
    video.addEventListener('volumechange', () => {
      player.classList.toggle('is-muted', video.muted || video.volume === 0);
      els.volume.value = String(video.muted ? 0 : video.volume);
    });
    video.addEventListener('error', () => {
      const error = document.getElementById('page-error');
      error.textContent = 'The video could not be loaded. Please refresh the page.';
      error.hidden = false;
    });

    // No right-click menu (it has "Save video as...").
    player.addEventListener('contextmenu', (event) => event.preventDefault());
    video.addEventListener('dragstart', (event) => event.preventDefault());

    player.addEventListener('mousemove', wakeControls);
    player.addEventListener('touchstart', wakeControls, { passive: true });

    const onFullscreenChange = () => {
      player.classList.toggle('is-fullscreen', fullscreenElement() === player);
      wakeControls();
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);

    document.addEventListener('keydown', (event) => {
      if (!ready || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.target instanceof HTMLInputElement && event.target.type !== 'range') return;

      switch (event.key.toLowerCase()) {
        case ' ':
        case 'k':
          event.preventDefault();
          togglePlay();
          break;
        case 'f':
          toggleFullscreen();
          break;
        case 'm':
          toggleMute();
          break;
        case 'arrowleft':
          event.preventDefault();
          skip(-SKIP_SECONDS);
          break;
        case 'arrowright':
          event.preventDefault();
          skip(SKIP_SECONDS);
          break;
        default:
      }
      wakeControls();
    });

    // Window not in front (another app, another window, recording software...)
    window.addEventListener('blur', coverOn);
    document.addEventListener('visibilitychange', () => { if (document.hidden) coverOn(); });
    els.coverBtn.addEventListener('click', () => { coverOff(); window.focus(); });
  }

  /* ---- Start ------------------------------------------------------------------- */

  async function init() {
    try {
      const response = await fetch('/api/video/info', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      if (response.status === 401) {
        window.location.replace('/');
        return;
      }
      const info = await response.json();

      if (!info.canWatch) {
        setState('locked');
        return;
      }
      if (!info.hasVideo || !info.video) {
        setState('empty');
        return;
      }

      setState('ready');
      ready = true;

      els.video.src = info.video.src;
      els.video.disablePictureInPicture = true;
      if (info.video.caption) {
        els.caption.textContent = info.video.caption;
        els.caption.hidden = false;
      }

      startMarks(info.viewer);
      bindPlayer();
      updateTime();
    } catch (err) {
      console.error('Could not load the video page:', err);
      setState('locked');
      const error = document.getElementById('page-error');
      error.textContent = 'Could not load the video. Please refresh the page.';
      error.hidden = false;
    }
  }

  init();
})();