(() => {
  'use strict';

  const ERROR_MESSAGES = {
    access_denied: 'You cancelled the Discord authorization. Press the button to try again.',
    invalid_state: 'Your login session expired or was invalid. Please try again.',
    auth_failed: 'Something went wrong while signing in with Discord. Please try again.',
  };

  const button = document.getElementById('discord-login');
  const label = button.querySelector('.btn-discord__label');
  const errorBox = document.getElementById('login-error');
  const defaultLabel = label.textContent;

  // Show a friendly message if the server redirected back with ?error=...
  const params = new URLSearchParams(window.location.search);
  const errorCode = params.get('error');
  if (errorCode) {
    errorBox.textContent = ERROR_MESSAGES[errorCode] || ERROR_MESSAGES.auth_failed;
    errorBox.hidden = false;
    window.history.replaceState({}, '', window.location.pathname); // clean the URL
  }

  // Give instant feedback while the browser heads to Discord.
  button.addEventListener('click', () => {
    button.classList.add('is-loading');
    button.setAttribute('aria-busy', 'true');
    label.textContent = 'Redirecting to Discord…';
  });

  // If the user comes back with the browser's back button, reset the button.
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
      button.classList.remove('is-loading');
      button.removeAttribute('aria-busy');
      label.textContent = defaultLabel;
    }
  });
})();
