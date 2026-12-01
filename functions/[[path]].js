/**
 * Cloudflare Pages Function: the "front door" of razehub.pages.dev.
 *
 * Cloudflare Pages can only host plain files, but Raze Hub is an Express app
 * (Discord login, keys, Admin, video). So the Express app runs on Render, and
 * this function passes EVERY request on to it and sends the answer back.
 * The browser only ever talks to razehub.pages.dev, so login cookies and
 * redirects keep working exactly like on localhost.
 *
 * Needs one setting in Cloudflare Pages -> Settings -> Variables and Secrets:
 *   BACKEND_URL = the address of the Render service, e.g. https://razehub.onrender.com
 */
export async function onRequest({ request, env }) {
  if (!env.BACKEND_URL) {
    return new Response('BACKEND_URL is not set in Cloudflare Pages.', { status: 500 });
  }

  const incoming = new URL(request.url);
  const target = new URL(incoming.pathname + incoming.search, env.BACKEND_URL);

  // Same request (method, headers, body, cookies), but aimed at the Express app.
  // Redirects are NOT followed here: they go back to the browser, which follows them.
  return fetch(new Request(target, request), { redirect: 'manual' });
}