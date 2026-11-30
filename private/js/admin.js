/**
 * Admin page: create keys, and show a live list of all keys.
 * The list refreshes by itself every few seconds, so you can see the moment
 * someone redeems a key.
 */
(() => {
  'use strict';

  const POLL_MS = 5000;

  const els = {
    error: document.getElementById('page-error'),
    form: document.getElementById('create-form'),
    count: document.getElementById('create-count'),
    createBtn: document.getElementById('create-btn'),
    createMessage: document.getElementById('create-message'),
    list: document.getElementById('keys-list'),
    empty: document.getElementById('keys-empty'),
    total: document.getElementById('stat-total'),
    unused: document.getElementById('stat-unused'),
    redeemed: document.getElementById('stat-redeemed'),
    deleteUnused: document.getElementById('delete-unused'),
    deleteAll: document.getElementById('delete-all'),
    peopleSearch: document.getElementById('people-search'),
    peopleList: document.getElementById('people-list'),
    peopleEmpty: document.getElementById('people-empty'),
    peopleCount: document.getElementById('people-count'),
  };

  let lastSignature = null; // used to skip re-drawing when nothing changed
  let freshKeys = new Set(); // keys created just now (shown with a green flash)
  let currentKeys = []; // the latest list from the server (used by the people list)

  /* ---- Server calls ----------------------------------------------------- */

  async function api(path, options = {}) {
    const headers = { Accept: 'application/json' };
    if (options.body) headers['Content-Type'] = 'application/json';

    const response = await fetch(path, { credentials: 'same-origin', ...options, headers });

    if (response.status === 401) {
      window.location.replace('/'); // session expired
      throw new Error('unauthenticated');
    }
    if (response.status === 403) {
      window.location.replace('/dashboard'); // not an allowed user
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

  /* ---- Drawing the list -------------------------------------------------- */

  function formatDate(iso) {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleString();
  }

  function makeButton(label, className, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = label;
    button.addEventListener('click', () => onClick(button));
    return button;
  }

  function buildRow(record) {
    const redeemed = Boolean(record.redeemedAt);

    const row = document.createElement('li');
    row.className = 'key-row';
    if (redeemed) row.classList.add('is-used');
    if (freshKeys.has(record.key)) row.classList.add('is-fresh');

    const main = document.createElement('div');
    main.className = 'key-row__main';

    const code = document.createElement('code');
    code.className = 'key-row__code';
    code.textContent = record.key;

    const badge = document.createElement('span');
    badge.className = `badge ${redeemed ? 'badge--used' : 'badge--unused'}`;
    badge.textContent = redeemed ? 'Redeemed' : 'Unused';

    main.append(code, badge);

    const actions = document.createElement('div');
    actions.className = 'key-row__actions';
    actions.append(makeButton('Copy', 'btn-small', (button) => copyKey(record.key, button)));
    actions.append(makeButton('Delete', 'btn-small btn-small--danger', (button) => deleteKey(record, button)));

    const meta = document.createElement('p');
    meta.className = 'key-row__meta';
    const createdBy = record.createdBy ? record.createdBy.name : 'unknown';
    meta.textContent = `Created by ${createdBy} · ${formatDate(record.createdAt)}`;

    row.append(main, actions, meta);

    if (redeemed) {
      const who = record.redeemedBy ? `${record.redeemedBy.name} (${record.redeemedBy.id})` : 'unknown';
      const used = document.createElement('p');
      used.className = 'key-row__meta key-row__meta--used';
      used.textContent = `Used by ${who} · ${formatDate(record.redeemedAt)}`;
      row.append(used);
    }
    return row;
  }

  /* ---- People who redeemed ---------------------------------------------- */

  /** One entry per person (their most recent redeemed key), newest first. */
  function peopleFrom(keys) {
    const byId = new Map();
    keys
      .filter((record) => record.redeemedAt && record.redeemedBy)
      .forEach((record) => {
        const existing = byId.get(record.redeemedBy.id);
        if (!existing || record.redeemedAt > existing.redeemedAt) byId.set(record.redeemedBy.id, record);
      });
    return [...byId.values()].sort((a, b) => b.redeemedAt.localeCompare(a.redeemedAt));
  }

  function buildAvatar(person) {
    const name = person.name || person.username || '?';

    const fallback = document.createElement('span');
    fallback.className = 'person__avatar person__avatar--fallback';
    fallback.textContent = name.trim().charAt(0).toUpperCase() || '?';

    if (!person.avatarUrl) return fallback;

    const img = document.createElement('img');
    img.className = 'person__avatar';
    img.src = person.avatarUrl;
    img.alt = '';
    img.width = 44;
    img.height = 44;
    img.loading = 'lazy';
    img.addEventListener('error', () => img.replaceWith(fallback)); // picture could not load
    return img;
  }

  function buildPerson(record) {
    const person = record.redeemedBy;

    const item = document.createElement('li');
    item.className = 'person';

    const info = document.createElement('div');
    info.className = 'person__info';

    const name = document.createElement('strong');
    name.className = 'person__name';
    name.textContent = person.name || person.username || 'Unknown';

    const handle = document.createElement('span');
    handle.className = 'person__handle';
    handle.textContent = person.username ? `@${person.username}` : '';

    const id = document.createElement('span');
    id.className = 'person__meta';
    id.textContent = `Discord ID: ${person.id}`;

    const used = document.createElement('span');
    used.className = 'person__meta';
    used.textContent = `Redeemed ${formatDate(record.redeemedAt)}`;

    info.append(name);
    if (person.username) info.append(handle);
    info.append(id, used);

    const key = document.createElement('code');
    key.className = 'person__key';
    key.textContent = record.key;

    const side = document.createElement('div');
    side.className = 'person__side';
    side.append(key, makeButton('Delete key', 'btn-small btn-small--danger', (button) => deleteKey(record, button)));

    item.append(buildAvatar(person), info, side);
    return item;
  }

  function renderPeople() {
    const everyone = peopleFrom(currentKeys);
    els.peopleCount.textContent = String(everyone.length);

    const query = els.peopleSearch.value.trim().toLowerCase().replace(/^@/, '');
    const matches = query
      ? everyone.filter(({ redeemedBy: p }) =>
        [p.name, p.username, p.id].some((value) => value && String(value).toLowerCase().includes(query)))
      : everyone;

    if (matches.length === 0) {
      els.peopleEmpty.textContent = everyone.length === 0
        ? 'Nobody has redeemed a key yet.'
        : `No one found for "${els.peopleSearch.value.trim()}".`;
    }
    els.peopleEmpty.hidden = matches.length > 0;
    els.peopleList.replaceChildren(...matches.map(buildPerson));
  }

  function render(keys) {
    const signature = JSON.stringify(keys) + [...freshKeys].join(',');
    if (signature === lastSignature) return;
    lastSignature = signature;

    const redeemedCount = keys.filter((record) => record.redeemedAt).length;
    els.total.textContent = String(keys.length);
    els.redeemed.textContent = String(redeemedCount);
    els.unused.textContent = String(keys.length - redeemedCount);

    els.empty.hidden = keys.length > 0;
    els.list.replaceChildren(...keys.map(buildRow));

    currentKeys = keys;
    renderPeople();
  }

  /* ---- Actions ----------------------------------------------------------- */

  function showError(message) {
    els.error.textContent = message;
    els.error.hidden = false;
  }

  function showCreateMessage(text, type) {
    els.createMessage.textContent = text;
    els.createMessage.className = `panel__message panel__message--${type}`;
    els.createMessage.hidden = false;
  }

  async function loadKeys() {
    try {
      const { keys } = await api('/api/admin/keys');
      els.error.hidden = true;
      render(keys);
    } catch (err) {
      if (err.message === 'unauthenticated' || err.message === 'forbidden') return;
      console.error('Could not load keys:', err);
      showError('We could not load the keys. Check your connection; this page will keep trying.');
    }
  }

  async function createKeys(event) {
    event.preventDefault();

    const count = Number(els.count.value);
    if (!Number.isInteger(count) || count < 1 || count > 20) {
      showCreateMessage('Enter a number between 1 and 20.', 'error');
      return;
    }

    els.createBtn.disabled = true;
    try {
      const { keys } = await api('/api/admin/keys', {
        method: 'POST',
        body: JSON.stringify({ count }),
      });
      freshKeys = new Set(keys.map((record) => record.key));
      showCreateMessage(keys.length === 1 ? 'Created 1 key.' : `Created ${keys.length} keys.`, 'ok');
      await loadKeys();
      window.setTimeout(() => {
        freshKeys = new Set(); // stop highlighting on the next refresh
      }, POLL_MS);
    } catch (err) {
      if (err.message === 'unauthenticated' || err.message === 'forbidden') return;
      console.error('Could not create keys:', err);
      showCreateMessage('Could not create the keys. Please try again.', 'error');
    } finally {
      els.createBtn.disabled = false;
    }
  }

  async function copyKey(key, button) {
    try {
      await navigator.clipboard.writeText(key);
      button.textContent = 'Copied';
    } catch (err) {
      console.error('Copy failed:', err);
      button.textContent = 'Copy failed';
    }
    window.setTimeout(() => {
      button.textContent = 'Copy';
    }, 1500);
  }

  async function deleteKey(record, button) {
    const question = record.redeemedAt
      ? `Delete key ${record.key}?\n\nIt was already used, and deleting it removes the record of who used it, so that person could redeem another key. This cannot be undone.`
      : `Delete key ${record.key}? This cannot be undone.`;
    if (!window.confirm(question)) return;

    button.disabled = true;
    try {
      await api(`/api/admin/keys/${encodeURIComponent(record.key)}`, { method: 'DELETE' });
      await loadKeys();
    } catch (err) {
      if (err.message === 'unauthenticated' || err.message === 'forbidden') return;
      console.error('Could not delete key:', err);
      button.disabled = false;
      showCreateMessage('Could not delete the key. Please try again.', 'error');
    }
  }

  async function deleteMany(scope, button) {
    const question = scope === 'all'
      ? 'Delete ALL keys, including the ones that were already redeemed?\n\nPeople who redeemed a key will be able to redeem another one. This cannot be undone.'
      : 'Delete all unused keys? Redeemed keys are kept. This cannot be undone.';
    if (!window.confirm(question)) return;

    button.disabled = true;
    try {
      const { deleted } = await api(`/api/admin/keys?scope=${scope}`, { method: 'DELETE' });
      showCreateMessage(deleted === 1 ? 'Deleted 1 key.' : `Deleted ${deleted} keys.`, 'ok');
      await loadKeys();
    } catch (err) {
      if (err.message === 'unauthenticated' || err.message === 'forbidden') return;
      console.error('Could not delete keys:', err);
      showCreateMessage('Could not delete the keys. Please try again.', 'error');
    } finally {
      button.disabled = false;
    }
  }

  /* ---- Start ------------------------------------------------------------- */

  els.form.addEventListener('submit', createKeys);
  els.peopleSearch.addEventListener('input', renderPeople);
  els.deleteUnused.addEventListener('click', () => deleteMany('unused', els.deleteUnused));
  els.deleteAll.addEventListener('click', () => deleteMany('all', els.deleteAll));

  loadKeys();
  window.setInterval(() => {
    if (!document.hidden) loadKeys();
  }, POLL_MS);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) loadKeys();
  });
})();