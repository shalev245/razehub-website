/**
 * Shared script for every protected page: fills in the user pill in the top bar,
 * handles Log out, and sends logged-out visitors back to the login page.
 */
(() => {
  'use strict';

  const els = {
    error: document.getElementById('page-error'),
    chip: document.getElementById('user-chip'),
    chipAvatar: document.getElementById('chip-avatar'),
    chipName: document.getElementById('chip-name'),
    logout: document.getElementById('logout-btn'),
  };

  function showError(message) {
    els.error.textContent = message;
    els.error.hidden = false;
  }

  // Everything is written with textContent / src, never innerHTML.
  function renderUser(user) {
    els.chipAvatar.src = user.avatarUrl;
    els.chipAvatar.alt = `${user.displayName}'s Discord avatar`;
    els.chipName.textContent = user.displayName;
    els.chip.hidden = false;
  }

  async function loadProfile() {
    try {
      const response = await fetch('/api/me', {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });

      if (response.status === 401) {
        window.location.replace('/'); // session expired
        return;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const { user } = await response.json();
      renderUser(user);
    } catch (err) {
      console.error('Could not load profile:', err);
      showError('We could not load your profile. Please refresh the page.');
    }
  }

  async function logout() {
    els.logout.disabled = true;
    try {
      const response = await fetch('/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      window.location.replace('/');
    } catch (err) {
      console.error('Logout failed:', err);
      els.logout.disabled = false;
      showError('Logout failed. Please try again.');
    }
  }

  els.logout.addEventListener('click', logout);

  // Back/forward cache: never show a stale private page after logging out.
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) window.location.reload();
  });

  loadProfile();
})();