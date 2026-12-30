/**
 * -------------------------------------------------------------------------
 * GLPI Playground
 * Copyright (C) 2026 by the TICGAL Team.
 * https://tic.gal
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
 * @link      https://tic.gal
 * @since     2026
 * -------------------------------------------------------------------------
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { ROOT, instanceDir } from './config.mjs';
import { buildApart, installFacade } from './build.mjs';
import { installArchive } from './install-archive.mjs';
import { download, findPlugins } from './plugins.mjs';
import { compare, missingVersions, offeredVersions, siteVersions } from './versions.mjs';
import { bootNode, glpiConsole } from './node-runtime.mjs';
import { handle, serialize, setUrlCode } from './http.mjs';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif',
  '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.map': 'application/json',
};

/** Answers with a file of `root`, unless it is missing, a PHP script, or outside of `root`. */
function sendFile(root, pathname, request, response, headers = {}) {
  let file;
  try {
    file = path.join(root, decodeURIComponent(pathname));
  } catch {
    return false;
  }
  if (!file.startsWith(root + path.sep) || file.endsWith('.php')) return false;
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile()) return false;
  // With the directory: two GLPI versions share the address.
  const etag = `"${path.basename(path.dirname(root))}-${stat.size}-${stat.mtimeMs}"`;
  if (request.headers['if-none-match'] === etag) {
    response.writeHead(304, { etag, ...headers }).end();
    return true;
  }
  response.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream', etag, ...headers });
  fs.createReadStream(file).pipe(response);
  return true;
}

/** `mounted`: every plugin in use, as GLPI complains about enabled plugins whose files are missing. */
export async function installPlugins(dir, plugins, mounted = plugins) {
  for (const plugin of plugins) {
    const key = path.basename(plugin);
    for (const args of [['plugin:install', '--username=glpi', '--force', key], ['plugin:activate', key]]) {
      const { code, output } = await glpiConsole(dir, args, mounted);
      if (code !== 0) throw new Error(`${args[0]} ${key} failed:\n${output}`);
    }
    console.log(`Plugin ${key} installed and enabled`);
  }
}

export function resetDatabase(dir) {
  fs.copyFileSync(path.join(dir, 'files/pristine.sqlite'), path.join(dir, 'files/playground.sqlite'));
  // Cached configuration and sessions belong to the previous database.
  for (const cache of ['_cache', '_sessions']) {
    for (const file of fs.readdirSync(path.join(dir, 'files', cache))) {
      if (!file.startsWith('.')) fs.rmSync(path.join(dir, 'files', cache, file), { recursive: true, force: true });
    }
  }
}

/** A file of src/web. The toolbar shows the "version" of package.json, "homepage" is the project page, and "helpPage" is where Help goes. */
export function readPage(name) {
  const settings = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const read = (file) => fs.readFileSync(path.join(ROOT, 'src/web', file), 'utf8');
  return read(name)
    .replace('{{about}}', () => read('about.html'))
    .replaceAll('{{legal}}', () => read('legal.html'))
    .replace(/\{\{(version|homepage|helpPage)\}\}/g, (_, key) => settings[key]);
}

/**
 * Signs the browser out when the GLPI version is not the one it used before. The "remember me" cookie has the same name
 * in every version but not the same content, and GLPI 11.0 fails with the one of a later version.
 */
function forgetOtherVersion(request, response, version) {
  const { host = '' } = request.headers;
  const port = host.split(':')[1] ?? '80';
  const mark = `glpi_playground_${port}`;
  if (request.headers.cookie?.split('; ').includes(`${mark}=${version}`)) return;
  // The names GLPI gives them: other GLPI on this computer have different ones, and keep their sessions.
  const name = `glpi_${createHash('sha512').update(`/glpi${host}${port}`).digest('hex')}`;
  response.setHeader('set-cookie', [
    `${mark}=${version}; Path=/; HttpOnly; SameSite=Lax`,
    ...[name, `${name}_rememberme`].map((cookie) => `${cookie}=; Path=/; Max-Age=0`),
  ]);
}

/** Somebody has used this version: its database is not the one of the installation. */
function isUsed(version) {
  const dir = instanceDir(version);
  if (!fs.existsSync(path.join(dir, '.ready'))) return false;
  const [current, pristine] = ['playground', 'pristine'].map((name) => path.join(dir, `files/${name}.sqlite`));
  return fs.statSync(current).size !== fs.statSync(pristine).size || !fs.readFileSync(current).equals(fs.readFileSync(pristine));
}

/** The versions of the toolbar, newest first: the ones of the browser version, and those with data on this computer. */
function toolbarVersions(current) {
  const recent = siteVersions();
  const used = offeredVersions().filter((version) => !recent.includes(version) && isUsed(version));
  return [...new Set([...recent, ...used, current])].sort(compare).reverse();
}

/** PHP running one GLPI version. */
async function startInstance(dir, version, plugins) {
  await installPlugins(dir, plugins);
  const php = await bootNode(dir, plugins);
  const exclusive = serialize((task) => task());
  return {
    version,
    dir,
    setUrl: (url) => exclusive(() => php.run({ code: setUrlCode(url) })),
    run: (request) => exclusive(() => handle(php, request)),
    install: (name, archive) => exclusive(() => installArchive(php, name, archive, plugins.map((plugin) => path.basename(plugin).toLowerCase()))),
    // After the requests that are already waiting.
    stop: () => exclusive(() => php.exit()),
  };
}

export async function serve(dir, {
  version, port = 8080, host = '127.0.0.1', plugins = [], reset = false, quiet = false, toolbar = true, demo = true,
} = {}) {
  if (reset) resetDatabase(dir);
  let current = await startInstance(dir, version, plugins);
  let url;
  let switching = null;
  let error;

  async function switchTo(next) {
    switching = { version: next, step: 'Starting…' };
    error = undefined;
    try {
      const nextDir = instanceDir(next);
      await buildApart(next, { demo }, (step) => { switching.step = step; });
      switching.step = 'Starting…';
      installFacade(nextDir);
      const started = await startInstance(nextDir, next, plugins);
      await started.setUrl(url);
      const old = current;
      current = started;
      old.stop().catch(console.error);
      if (!quiet) console.log(`Now running GLPI ${next}`);
    } catch (problem) {
      console.error(problem);
      error = `GLPI ${next} could not start, still on ${current.version}. ${problem.message.replace(/\s+/g, ' ').trim().slice(0, 300)}`;
    } finally {
      switching = null;
    }
  }

  /** The toolbar's page and its requests, under /_playground. Returns false when the request is for GLPI. */
  async function answerToolbar(request, response, body) {
    const send = (status, type, content) => {
      response.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' }).end(content);
      return true;
    };
    // Only when a person opens the address: the frame, scripts and tests get GLPI.
    if (request.method === 'GET' && request.url === '/' && request.headers['sec-fetch-dest'] === 'document') {
      forgetOtherVersion(request, response, current.version);
      return send(200, MIME['.html'], readPage('local.html'));
    }
    const { pathname, searchParams } = new URL(request.url, 'http://localhost');
    const locale = pathname.match(/^\/_playground\/locales\/([a-z]{2}\.json)$/)?.[1];
    if (request.method === 'GET' && locale && fs.existsSync(path.join(ROOT, 'locales', locale))) {
      return send(200, MIME['.json'], fs.readFileSync(path.join(ROOT, 'locales', locale)));
    }
    const name = pathname.match(/^\/_playground\/([\w.-]+)$/)?.[1];
    if (!name) return false;
    if (request.method === 'GET' && ['local.js', 'bar.js', 'texts.js', 'version-list.js', 'style.css', 'logo.svg', 'symbol.svg', 'playground.svg', 'labs.svg'].includes(name)) {
      return send(200, MIME[path.extname(name)], readPage(name));
    }
    if (request.method === 'GET' && ['icon.png', 'platinum-partner.png', 'urbanist.woff2'].includes(name)) {
      return send(200, MIME[path.extname(name)], fs.readFileSync(path.join(ROOT, 'src/web', name)));
    }
    if (request.method === 'GET' && name === 'state') {
      return send(200, MIME['.json'], JSON.stringify({ version: current.version, versions: toolbarVersions(current.version), switching, error }));
    }
    if (request.method === 'POST' && name === 'version') {
      // JSON: other websites cannot send it here without the browser asking first.
      if (request.headers['content-type'] !== 'application/json') return send(415, 'text/plain', 'Send JSON');
      let next;
      try {
        ({ version: next } = JSON.parse(body));
      } catch {
        return send(400, 'text/plain', 'Send JSON');
      }
      if (!toolbarVersions(current.version).includes(next)) return send(400, 'text/plain', 'Unknown GLPI version');
      if (switching) return send(409, 'text/plain', `Already changing to GLPI ${switching.version}`);
      if (next !== current.version) switchTo(next);
      return send(202, 'text/plain', '');
    }
    if (request.method === 'GET' && name === 'plugins') {
      const found = await findPlugins([current.version]);
      return send(200, MIME['.json'], JSON.stringify(found.map(({ files, note, ...plugin }) => plugin)));
    }
    if (request.method === 'GET' && name === 'plugin-file') {
      const release = (await findPlugins([current.version])).find(({ key }) => key === searchParams.get('key'))?.files[current.version];
      if (!release) return send(404, 'text/plain', 'This plugin is no longer available');
      try {
        const file = await download(release);
        response.setHeader('x-file-name', release.file);
        return send(200, 'application/octet-stream', fs.readFileSync(file));
      } catch (problem) {
        return send(502, 'text/plain; charset=utf-8', `The plugin could not be downloaded: ${problem.message}`);
      }
    }
    if (request.method === 'POST' && name === 'plugin') {
      // For the same reason, only this type.
      if (request.headers['content-type'] !== 'application/octet-stream') return send(415, 'text/plain', 'Send the file');
      try {
        const plugin = await current.install(searchParams.get('name') ?? '', new Uint8Array(body));
        return send(200, MIME['.json'], JSON.stringify(plugin));
      } catch (problem) {
        return send(422, 'text/plain; charset=utf-8', problem.message);
      }
    }
    return send(404, 'text/plain', 'Not found');
  }

  const server = http.createServer(async (request, response) => {
    try {
      const { pathname } = new URL(request.url, 'http://localhost');
      const publicDir = path.join(current.dir, 'public');
      // Versions share the address: the browser has to ask if its copy is still the right one.
      if (sendFile(publicDir, pathname, request, response, { 'cache-control': 'no-cache' })) return;
      const [, key, file] = pathname.match(/^\/plugins\/([^/]+)(\/.+)$/) ?? [];
      const plugin = key && plugins.find((p) => path.basename(p) === key);
      if (plugin && sendFile(path.join(plugin, 'public'), file, request, response)) return;

      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const body = Buffer.concat(chunks);
      if (toolbar && await answerToolbar(request, response, body)) return;
      const result = await current.run({
        method: request.method,
        url: `http://${request.headers.host ?? `localhost:${port}`}${request.url}`,
        headers: Object.fromEntries(Object.entries(request.headers).map(([k, v]) => [k, Array.isArray(v) ? v.join(', ') : v])),
        body: body.length ? new Uint8Array(body) : undefined,
      });
      for (const [name, value] of Object.entries(result.headers)) {
        if (!['content-length', 'transfer-encoding', 'connection'].includes(name)) response.setHeader(name, value);
      }
      response.statusCode = result.status;
      response.end(Buffer.from(result.body));
    } catch (error) {
      console.error(error);
      if (!response.headersSent) response.writeHead(500, { 'content-type': 'text/html; charset=utf-8' });
      // In the colours of style.css.
      response.end('<!DOCTYPE html><html lang="en"><meta charset="utf-8"><title>GLPI Playground</title><body style="margin:0;min-height:100vh;display:grid;place-content:center;padding:16px;box-sizing:border-box;font:16px/1.4 system-ui,sans-serif;color:#fff;background:#2a5698"><p><img src="/_playground/playground.svg" alt="" width="96" height="96"></p><p>GLPI Playground has failed. The reason is in the terminal.</p></body></html>');
    }
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(port, host, resolve));
  url = `http://localhost:${server.address().port}`;
  await current.setUrl(url);
  if (!quiet) console.log(`\nGLPI ${version} is running on ${url}  (glpi / glpi)\nPress Ctrl+C to stop. Data is kept: use --reset for a clean start.`);
  return { url, close: () => new Promise((resolve) => server.close(resolve)) };
}

export function preview(root, port, host) {
  const list = path.join(root, 'versions.json');
  if (!fs.existsSync(list) || !fs.existsSync(path.join(root, 'index.html'))) {
    throw new Error('The browser version is not built yet. Run "npm run web", wait until it says "dist/ ready" (about one minute), and then "npm run preview" again.');
  }
  const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const { playground, versions } = JSON.parse(fs.readFileSync(list, 'utf8'));
  if (playground !== version) console.warn(`This site was built with ${playground ? `the playground ${playground}` : 'an earlier playground'}, and you have ${version}. Update it with "npm run web".`);
  const missing = missingVersions(versions);
  if (missing) console.warn(missing);
  http.createServer((request, response) => {
    let { pathname } = new URL(request.url, 'http://localhost');
    if (pathname.endsWith('/')) pathname += 'index.html';
    if (!sendFile(root, pathname, request, response, { 'cache-control': 'no-cache' })) response.writeHead(404).end('Not found');
  }).listen(port, host, () => console.log(`Playground on http://localhost:${port}\nPress Ctrl+C to stop.`));
}
