/**
 * Key Redeem page: sends the typed key to the server and shows the result.
 */
(() => {
  'use strict';

  const MESSAGES = {
    empty: 'Please enter a key.',
    invalid: 'That key is not valid. Check it and try again.',
    used: 'This key has already been used.',
    already_has_key: 'You have already redeemed a key. Each Discord account can redeem only one key.',
    network: 'Could not reach the server. Check your connection and try again.',
    default: 'Something went wrong. Please try again.',
  };

  const form = document.getElementById('redeem-form');
  const field = document.getElementById('redeem-field');
  const input = document.getElementById('redeem-key');
  const button = document.getElementById('redeem-btn');
  const message = document.getElementById('redeem-message');

  let busy = false;

  function blacklistedMessage(until) {
    if (!until) return 'You are blacklisted and cannot redeem keys.';
    return `You are blacklisted and cannot redeem keys until ${new Date(until).toLocaleString()}.`;
  }

  // Turns the pill in the top bar green ("Accessed") without reloading the page.
  function showAccessGranted() {
    const pill = document.getElementById('access-status');
    const label = document.getElementById('access-label');
    if (pill) {
      pill.classList.remove('status-pill--no');
      pill.classList.add('status-pill--yes');
    }
    if (label) label.textContent = 'Accessed';
  }

  function showMessage(text, type) {
    message.textContent = text;
    message.className = `redeem__message redeem__message--${type}`;
    message.hidden = false;
  }

  // Red border + shake on the text box.
  function showFieldError() {
    field.classList.remove('is-shaking');
    void field.offsetWidth; // restart the animation if it was already running
    field.classList.add('is-error', 'is-shaking');
  }

  function clearFieldError() {
    field.classList.remove('is-error', 'is-shaking');
  }

  function setBusy(value) {
    busy = value;
    button.disabled = value;
    button.textContent = value ? 'Redeeming…' : 'Redeem';
  }

  field.addEventListener('animationend', (event) => {
    if (event.animationName === 'redeem-shake') field.classList.remove('is-shaking');
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;

    const key = input.value.trim();
    if (!key) {
      showFieldError();
      showMessage(MESSAGES.empty, 'error');
      input.focus();
      return;
    }

    clearFieldError();
    setBusy(true);

    try {
      const response = await fetch('/api/keys/redeem', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ key }),
      });

      if (response.status === 401) {
        window.location.replace('/'); // session expired
        return;
      }

      const data = await response.json().catch(() => ({}));

      if (response.ok) {
        input.value = '';
        showMessage('Key redeemed successfully!', 'success');
        showAccessGranted();
      } else {
        showFieldError();
        showMessage(data.error === 'blacklisted' ? blacklistedMessage(data.until) : (MESSAGES[data.error] || MESSAGES.default), 'error');
      }
    } catch (err) {
      console.error('Redeem failed:', err);
      showMessage(MESSAGES.network, 'error');
    } finally {
      setBusy(false);
    }
  });

  // Clear the error and hide the old message as soon as the user types again.
  input.addEventListener('input', () => {
    clearFieldError();
    message.hidden = true;
  });
})();