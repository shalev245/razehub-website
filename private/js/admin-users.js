/**
 * Admin page: find a user and manage them.
 * Nobody is listed until you search for a username or a Discord ID.
 *   Whitelist       creates a key and redeems it for them
 *   Unwhitelist     deletes their key
 *   Blacklist       removes their key and stops them from redeeming (for a time, or forever)
 *   Unblacklist     lifts the blacklist
 *   Force redeem    redeems a key you type, for them
 */
(() => {
  'use strict';

  const SEARCH_DELAY_MS = 250;

  const MESSAGES = {
    invalid_user: 'That is not a valid Discord ID.',
    already_has_key: 'This user already has a key. Unwhitelist them first.',
    no_key: 'This user has no key.',
    blacklisted: 'This user is blacklisted. Unblacklist them first.',
    not_blacklisted: 'This user is not blacklisted.',
    invalid: 'That key does not exist.',
    used: 'That key has already been used.',
    invalid_duration: 'Choose a valid time.',
    default: 'Something went wrong. Please try again.',
  };

  const els = {
    search: document.getElementById('user-search'),
    results: document.getElementById('user-results'),
    empty: document.getElementById('user-empty'),
    hint: document.getElementById('user-hint'),
  };

  let searchTimer = null;
  let latestRequest = 0;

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

  /* ---- Small helpers ---------------------------------------------------- */

  function formatDate(iso) {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleString();
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function button(label, className, onClick) {
    const node = el('button', className, label);
    node.type = 'button';
    node.addEventListener('click', () => onClick(node));
    return node;
  }

  function buildAvatar(user) {
    const name = user.name || user.username || '?';

    const fallback = el('span', 'person__avatar person__avatar--fallback', name.trim().charAt(0).toUpperCase() || '?');
    if (!user.avatarUrl) return fallback;

    const img = el('img', 'person__avatar');
    img.src = user.avatarUrl;
    img.alt = '';
    img.width = 44;
    img.height = 44;
    img.loading = 'lazy';
    img.addEventListener('error', () => img.replaceWith(fallback)); // picture could not load
    return img;
  }

  function blacklistText(banned) {
    return banned.until ? `Blacklisted until ${formatDate(banned.until)}` : 'Blacklisted forever';
  }

  /* ---- One user card ------------------------------------------------------ */

  function buildCard(user, notice) {
    const card = el('li', 'ucard');

    // Top: picture, names, status
    const head = el('div', 'ucard__head');

    const info = el('div', 'ucard__info');
    info.append(el('strong', 'person__name', user.name || user.username || 'Unknown user'));
    if (user.username) info.append(el('span', 'person__handle', `@${user.username}`));
    info.append(el('span', 'person__meta', `Discord ID: ${user.id}`));
    if (!user.known) {
      info.append(el('span', 'person__meta', 'Not found on Discord (or no bot set up), so no name or picture.'));
    }

    const status = el('div', 'ucard__status');
    if (user.key) status.append(el('span', 'badge badge--unused', 'Whitelisted'));
    if (user.blacklist) status.append(el('span', 'badge badge--banned', blacklistText(user.blacklist)));
    if (!user.key && !user.blacklist) status.append(el('span', 'badge', 'No key'));

    head.append(buildAvatar(user), info, status);
    card.append(head);

    // Their key
    if (user.key) {
      const keyLine = el('p', 'ucard__key');
      keyLine.append('Key: ', el('code', 'person__key', user.key.key), ` · redeemed ${formatDate(user.key.redeemedAt)}`);
      card.append(keyLine);
    }

    // Forms that open under the buttons
    const blacklistForm = buildBlacklistForm(user, card);
    const forceForm = buildForceForm(user, card);

    // The five buttons
    const actions = el('div', 'ucard__actions');

    const whitelistBtn = button('Whitelist', 'btn-small', (btn) => run(card, user, 'whitelist', {}, 'Whitelisted: a key was created and redeemed for them.', btn));
    const unwhitelistBtn = button('Unwhitelist', 'btn-small btn-small--danger', (btn) => {
      if (!window.confirm(`Delete the key of ${user.name || user.id}? They will lose access.`)) return;
      run(card, user, 'unwhitelist', {}, 'Unwhitelisted: their key was deleted.', btn);
    });
    const blacklistBtn = button('Blacklist', 'btn-small btn-small--danger', () => {
      forceForm.hidden = true;
      blacklistForm.hidden = !blacklistForm.hidden;
    });
    const unblacklistBtn = button('Unblacklist', 'btn-small', (btn) => run(card, user, 'unblacklist', {}, 'Unblacklisted: they can redeem keys again.', btn));
    const forceBtn = button('Force redeem', 'btn-small', () => {
      blacklistForm.hidden = true;
      forceForm.hidden = !forceForm.hidden;
      if (!forceForm.hidden) forceForm.querySelector('input').focus();
    });

    // Buttons that make no sense right now are switched off.
    whitelistBtn.disabled = Boolean(user.key || user.blacklist);
    unwhitelistBtn.disabled = !user.key;
    unblacklistBtn.disabled = !user.blacklist;
    forceBtn.disabled = Boolean(user.key || user.blacklist);

    whitelistBtn.title = 'Creates a key and redeems it for them';
    unwhitelistBtn.title = 'Deletes their key';
    blacklistBtn.title = 'Removes their key and stops them from redeeming';
    unblacklistBtn.title = 'Lifts the blacklist';
    forceBtn.title = 'Redeems a key you type, for them';

    actions.append(whitelistBtn, unwhitelistBtn, blacklistBtn, unblacklistBtn, forceBtn);
    card.append(actions, blacklistForm, forceForm);

    // Result of the last action
    const message = el('p', 'ucard__message');
    message.hidden = true;
    if (notice) {
      message.textContent = notice.text;
      message.classList.add(`ucard__message--${notice.type}`);
      message.hidden = false;
    }
    card.append(message);

    return card;
  }

  function buildBlacklistForm(user, card) {
    const form = el('form', 'ucard__form');
    form.hidden = true;
    form.noValidate = true;

    const label = el('label', 'ucard__field');
    label.append(el('span', undefined, 'For how long?'));

    const amount = el('input');
    amount.type = 'number';
    amount.min = '1';
    amount.max = '3650';
    amount.value = '1';
    amount.inputMode = 'numeric';

    const unit = el('select');
    [['minutes', 'Minutes'], ['hours', 'Hours'], ['days', 'Days'], ['lifetime', 'Lifetime (forever)']].forEach(([value, text]) => {
      const option = el('option', undefined, text);
      option.value = value;
      unit.append(option);
    });
    unit.value = 'days';
    unit.addEventListener('change', () => {
      amount.disabled = unit.value === 'lifetime';
    });

    const row = el('div', 'ucard__row');
    row.append(amount, unit);
    label.append(row);

    const submit = el('button', 'btn-small btn-small--danger', 'Blacklist');
    submit.type = 'submit';
    const cancel = button('Cancel', 'btn-small', () => { form.hidden = true; });

    const buttons = el('div', 'ucard__row');
    buttons.append(submit, cancel);

    form.append(label, buttons);
    form.addEventListener('submit', (event) => {
      event.preventDefault();

      const body = unit.value === 'lifetime'
        ? { lifetime: true }
        : { amount: Number(amount.value), unit: unit.value };
      const forWhat = unit.value === 'lifetime' ? 'forever' : `for ${amount.value} ${unit.value}`;
      if (!window.confirm(`Blacklist ${user.name || user.id} ${forWhat}? Their key will be deleted and they will not be able to redeem keys.`)) return;

      run(card, user, 'blacklist', body, `Blacklisted ${forWhat}.`, submit);
    });
    return form;
  }

  function buildForceForm(user, card) {
    const form = el('form', 'ucard__form');
    form.hidden = true;
    form.noValidate = true;

    const label = el('label', 'ucard__field');
    label.append(el('span', undefined, 'Key to redeem for them'));

    const input = el('input');
    input.type = 'text';
    input.placeholder = 'RAZE-XXXX-XXXX-XXXX';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.maxLength = 64;
    label.append(input);

    const submit = el('button', 'btn-small', 'Force redeem');
    submit.type = 'submit';
    const cancel = button('Cancel', 'btn-small', () => { form.hidden = true; });

    const buttons = el('div', 'ucard__row');
    buttons.append(submit, cancel);

    form.append(label, buttons);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const key = input.value.trim();
      if (!key) {
        input.focus();
        return;
      }
      run(card, user, 'force-redeem', { key }, 'Key redeemed for them.', submit);
    });
    return form;
  }

  /* ---- Running an action -------------------------------------------------- */

  async function run(card, user, name, body, successText, trigger) {
    trigger.disabled = true;
    try {
      const data = await api(`/api/admin/users/${encodeURIComponent(user.id)}/${name}`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      card.replaceWith(buildCard(data.user, { type: 'ok', text: successText }));
    } catch (err) {
      if (err.message === 'unauthenticated' || err.message === 'forbidden') return;
      console.error(`Could not ${name}:`, err);
      trigger.disabled = false;
      card.replaceWith(buildCard(user, { type: 'error', text: MESSAGES[err.code] || MESSAGES.default }));
    }
  }

  /* ---- Searching ---------------------------------------------------------- */

  // Explains why Discord could not be searched (only shown when it matters).
  function botMessage(bot) {
    if (!bot || bot === 'ok') return '';
    if (bot === 'off') return 'Only people who logged in to the site can be found by name. To find anyone, add DISCORD_BOT_TOKEN and DISCORD_GUILD_ID to .env and restart. (A full Discord ID always works once the bot token is set.)';
    if (bot === 'no_guild') return 'Bot token found, but DISCORD_GUILD_ID is missing or wrong in .env, so searching by name is off.';
    return `Discord search problem: ${bot}. (403 = bot is not in your server or Server Members Intent is off. 401 = wrong bot token. 404 = wrong server ID.)`;
  }

  async function search() {
    const query = els.search.value.trim();
    const request = ++latestRequest;

    try {
      const { users, total, discordSearch, bot } = await api(`/api/admin/users?q=${encodeURIComponent(query)}`);
      if (request !== latestRequest) return; // a newer search is already running

      els.results.replaceChildren(...users.map((user) => buildCard(user)));

      // Nothing typed: show nobody.
      if (!query) {
        els.empty.hidden = true;
        els.hint.textContent = 'Type a username or a Discord ID to find someone.';
        return;
      }

      if (users.length === 0) {
        els.empty.textContent = discordSearch
          ? `No one found for "${query}". Try their exact username, or paste their full Discord ID.`
          : `No one found for "${query}". Paste their full Discord ID, or ask them to log in once.`;
      }
      els.empty.hidden = users.length > 0;

      els.hint.textContent = botMessage(bot)
        || (total > users.length ? `Showing ${users.length} of ${total}. Type more to narrow it down.` : '');
    } catch (err) {
      if (err.message === 'unauthenticated' || err.message === 'forbidden') return;
      console.error('Search failed:', err);
      els.hint.textContent = 'Could not search. Please try again.';
    }
  }

  els.search.addEventListener('input', () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(search, SEARCH_DELAY_MS);
  });

  search();
})();