'use strict';

const path = require('path');
const express = require('express');
const session = require('express-session');

const config = require('./src/config');
const securityHeaders = require('./src/middleware/securityHeaders');
const requireAuth = require('./src/middleware/requireAuth');
const authRoutes = require('./src/routes/auth');
const apiRoutes = require('./src/routes/api');
const pageRoutes = require('./src/routes/pages');

const app = express();

const PUBLIC_DIR = path.join(__dirname, 'public'); // anyone can load these
const PRIVATE_DIR = path.join(__dirname, 'private'); // logged-in users only

app.disable('x-powered-by');
if (config.isProduction) {
  app.set('trust proxy', 1); // running behind a reverse proxy / hosting platform
}

app.use(securityHeaders);

// Public assets (login page, shared CSS, favicon). Served before sessions so
// they never create a session cookie.
app.use(express.static(PUBLIC_DIR, { index: false }));

// Session management. NOTE: the default in-memory store is fine for development
// but resets on restart. Use a persistent store (Redis, database) in production.
app.use(
  session({
    name: config.session.cookieName,
    secret: config.session.secret,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true, // not readable from JavaScript
      sameSite: 'lax',
      secure: config.isProduction, // HTTPS only in production
      maxAge: config.session.maxAgeMs,
    },
  })
);

// Landing page: login screen, or straight to the dashboard if already logged in.
app.get('/', (req, res) => {
  if (req.session.user) return res.redirect('/dashboard');
  res.sendFile(path.join(PUBLIC_DIR, 'login.html'));
});

app.use('/auth', authRoutes);
app.use('/api', apiRoutes);

// Protected area.
app.use('/app', requireAuth, express.static(PRIVATE_DIR, { index: false }));
app.use(pageRoutes);

// 404 and error handling.
app.use((req, res) => {
  res.status(404).type('text/plain').send('Page not found');
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error('[server] Unhandled error:', err);
  res.status(500).type('text/plain').send('Something went wrong');
});

app.listen(config.port, () => {
  console.log(`Server running at ${config.baseUrl}`);
  console.log(`Discord redirect URI: ${config.discord.redirectUri}`);
});
