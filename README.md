# Discord Login Website

A Node.js + Express website where every page is protected behind **Login with Discord** (OAuth2).

## Project structure

```
discord-website/
├── server.js                 # App entry point: middleware, sessions, route wiring
├── package.json
├── .env.example              # Template for your secrets (copy to .env)
├── .gitignore
├── .vscode/launch.json       # "Run website" debug config for VS Code
│
├── src/                      # Backend code
│   ├── config/index.js       # Reads + validates environment variables
│   ├── services/discord.js   # Discord OAuth2 + profile + avatar logic
│   ├── middleware/
│   │   ├── requireAuth.js    # Blocks logged-out users from protected content
│   │   └── securityHeaders.js
│   └── routes/
│       ├── auth.js           # /auth/discord, /auth/discord/callback, /auth/logout
│       ├── api.js            # /api/me (current user, protected)
│       └── pages.js          # Protected pages (/dashboard)
│
├── public/                   # Open to everyone (login page + shared assets)
│   ├── login.html
│   ├── css/base.css          # Design tokens + shared styles
│   ├── css/login.css
│   ├── js/login.js
│   └── assets/favicon.svg
│
├── private/                  # CSS/JS served ONLY to logged-in users, under /app/
│   ├── css/dashboard.css
│   └── js/dashboard.js
│
└── views/                    # Protected HTML pages (served only through routes)
    └── dashboard.html
```

## 1. Configure the Discord Developer Portal

1. Go to <https://discord.com/developers/applications> and log in.
2. Click **New Application**, give it a name, accept the terms, and click **Create**.
3. In the left menu open **OAuth2**.
4. Copy the **Client ID**.
5. Under **Client secret** click **Reset Secret**, confirm, and copy the secret immediately (Discord only shows it once).
6. Under **Redirects** click **Add Redirect** and enter exactly:

   ```
   http://localhost:3000/auth/discord/callback
   ```

   Click **Save Changes**. The URL must match character for character (scheme, host, port, path, no trailing slash).
7. You do **not** need a bot. The site only requests the `identify` scope (username, ID, avatar).

When you deploy, add a second redirect with your real domain, for example `https://your-domain.com/auth/discord/callback`.

## 2. Set up the project in VS Code

1. Install [Node.js](https://nodejs.org/) 18.17 or newer.
2. Open the `discord-website` folder in VS Code (**File → Open Folder**).
3. Open the terminal (**Terminal → New Terminal**) and install dependencies:

   ```bash
   npm install
   ```

4. Create your environment file:

   ```bash
   cp .env.example .env        # on Windows PowerShell: Copy-Item .env.example .env
   ```

5. Edit `.env` and fill in:

   | Variable | What to put |
   | --- | --- |
   | `DISCORD_CLIENT_ID` | Client ID from the portal |
   | `DISCORD_CLIENT_SECRET` | Client Secret from the portal |
   | `SESSION_SECRET` | A random string, 32+ characters |
   | `BASE_URL` | `http://localhost:3000` locally |

   Generate a session secret with:

   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

6. Start the site:

   ```bash
   npm run dev      # restarts automatically when you edit files
   # or
   npm start
   ```

7. Open <http://localhost:3000>. You should see the login page.

## How it works

1. **Login page** (`/`): shown to logged-out visitors. Logged-in users are sent to `/dashboard`.
2. **Login with Discord** goes to `/auth/discord`, which creates a random `state` value and redirects to Discord's official authorization page.
3. After the user approves, Discord redirects to `/auth/discord/callback?code=...&state=...`.
4. The server checks `state`, exchanges the `code` for a token using the **Client Secret (server-side only)**, reads the user's profile, and creates a new session.
5. The user lands on `/dashboard`, which loads their profile from `/api/me`.
6. **Log out** sends `POST /auth/logout`, which destroys the session and clears the cookie.

## Security notes

- The Client Secret lives only in `.env` and is read only by the backend. `.env` is in `.gitignore`.
- The OAuth `state` parameter protects against CSRF; the session ID is regenerated on login to prevent session fixation.
- The session cookie is `HttpOnly`, `SameSite=Lax`, and `Secure` when `NODE_ENV=production`.
- The Discord access token is used once and is **not** stored. Only the ID, username, display name and avatar URL are kept in the session.
- A Content-Security-Policy is set, so pages must not use inline `<script>` or inline `style=""`.
- **Production:** the default in-memory session store loses sessions on restart and is not meant for production. Use a persistent store (for example Redis with `connect-redis`) before going live, serve the site over HTTPS, and set `NODE_ENV=production` and `BASE_URL=https://your-domain.com`.

## Adding new protected pages later

1. Create `views/my-page.html` (link `/css/base.css`, put page-specific files in `private/css` and `private/js`, and reference them as `/app/css/...` and `/app/js/...`).
2. Add one line to `src/routes/pages.js`:

   ```js
   router.get('/my-page', requireAuth, sendView('my-page'));
   ```

Anything under `/app`, `/api/*` (except where noted) and the routes in `pages.js` requires login automatically.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| Discord shows **Invalid OAuth2 redirect_uri** | The redirect in the portal must exactly match `DISCORD_REDIRECT_URI` (or `BASE_URL` + `/auth/discord/callback`). |
| Server exits with "Missing or unset environment variables" | Check that `.env` exists and has real values, not the `your_...` placeholders. |
| Login works locally but not in production | Production needs HTTPS (cookies are `Secure`) and a reverse proxy that forwards `X-Forwarded-Proto`. |
| "Your login session expired or was invalid" | The `state` check failed: cookies were blocked, or the login page was left open for a long time. Try again. |
