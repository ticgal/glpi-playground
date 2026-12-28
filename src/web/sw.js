/**
 * -------------------------------------------------------------------------
 * GLPI Playground
 * Copyright (C) 2026 by the TICGAL Team.
 * https://www.tic.gal
 * -------------------------------------------------------------------------
 * LICENSE
 * This file is part of GLPI Playground.
 * GLPI Playground is free software; you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation; either version 3 of the License, or
 * (at your option) any later version.
 * GLPI Playground is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 * You should have received a copy of the GNU Affero General Public License
 * along with GLPI Playground. If not, see <http://www.gnu.org/licenses/>.
 * -------------------------------------------------------------------------
 * @package   glpi-playground
 * @author    the TICGAL team
 * @copyright Copyright (c) 2026 TICGAL team
 * @license   AGPL License 3.0 or (at your option) any later version
 *            http://www.gnu.org/licenses/agpl-3.0-standalone.html
 * @link      https://www.tic.gal
 * @since     2026
 * -------------------------------------------------------------------------
 */

/* Routes <base>/i/<instance>/* : static assets to the web server, the rest to PHP in the playground page. */
const BUILD = '__BUILD__';
const base = new URL('./', self.location.href);
const assets = new Map();

/** Static files of a GLPI version. */
function loadAssets(version) {
  if (!assets.has(version)) {
    assets.set(version, fetch(new URL(`${version}/assets.json?${BUILD}`, base))
      .then((response) => response.json())
      .then((files) => new Map(Object.entries(files)))
      .catch((error) => {
        assets.delete(version);
        throw error;
      }));
  }
  return assets.get(version);
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== base.origin || !url.pathname.startsWith(`${base.pathname}i/`)) return;
  const [, instance, path] = url.pathname.slice(base.pathname.length).match(/^i\/([^/]+)\/?(.*)$/) ?? [];
  if (instance) event.respondWith(respond(event.request, url, instance, path));
});

async function respond(request, url, instance, path) {
  path = path.replace(/\/{2,}/g, '/'); // GLPI asks for build/vue//file.js
  const version = instance.slice(0, instance.lastIndexOf('-')); // 12.0.3-1
  const files = await loadAssets(version);
  // The site only has the minified version of the libraries.
  for (const file of [path, path.replace(/\.(js|css)$/, '.min.$1')]) {
    const stored = files.get(decodeURIComponent(file));
    if (stored) {
      const { body, status, headers } = await fetch(new URL(`static/${stored}`, base));
      // A new response, without the address of the stored file: the relative links of a style sheet start from GLPI's.
      return new Response(body, { status, headers });
    }
  }

  const headers = Object.fromEntries(request.headers);
  if (request.referrer) headers.referer = request.referrer;
  if (request.method !== 'GET') headers.origin = url.origin;
  const body = ['GET', 'HEAD'].includes(request.method) ? undefined : new Uint8Array(await request.arrayBuffer());
  const answer = await ask(instance, { method: request.method, url: url.href, headers, body });
  if (!answer) {
    return new Response(message(await closedText()), {
      status: 503,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
  }

  const location = answer.headers.location?.[0];
  if (location && answer.status >= 300 && answer.status < 400) {
    // Browsers only follow redirects made with Response.redirect().
    return Response.redirect(new URL(location, url), answer.status);
  }
  const responseHeaders = new Headers();
  for (const [name, values] of Object.entries(answer.headers)) {
    if (['set-cookie', 'content-length', 'transfer-encoding'].includes(name)) continue;
    for (const value of values) responseHeaders.append(name, value);
  }
  const empty = [101, 204, 205, 304].includes(answer.status) || request.method === 'HEAD';
  return new Response(empty ? null : answer.body, { status: answer.status, headers: responseHeaders });
}

/** In the language of the browser. */
async function closedText() {
  const language = navigator.languages.map((one) => one.slice(0, 2)).find((one) => ['en', 'gl', 'es', 'fr', 'pt'].includes(one)) ?? 'en';
  try {
    return (await (await fetch(new URL(`app/locales/${language}.json`, base))).json()).notice.closed;
  } catch {
    return 'The playground page is closed. Open it again to use this GLPI.';
  }
}

/** A page with a message, in the colours of style.css. */
const message = (text) => `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><title>GLPI Playground</title><body style="margin:0;min-height:100vh;display:grid;place-content:center;padding:16px;box-sizing:border-box;font:16px/1.4 system-ui,sans-serif;color:#fff;background:#2a5698"><p><img src="${new URL('app/playground.svg', base).pathname}" alt="" width="96" height="96"></p><p>${text}</p></body></html>`;

/** Asks every open playground page: only the one that runs this instance answers. */
async function ask(instance, request) {
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const pages = windows.filter((client) => {
    const { pathname } = new URL(client.url);
    return pathname === base.pathname || pathname === `${base.pathname}index.html`;
  });
  if (pages.length === 0) return null;
  return new Promise((resolve) => {
    let refused = 0;
    for (const page of pages) {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = ({ data }) => {
        if (data) resolve(data);
        else if (++refused === pages.length) resolve(null);
      };
      page.postMessage({ type: 'request', instance, request }, [port2]);
    }
  });
}
