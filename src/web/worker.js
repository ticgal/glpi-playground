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

import { loadWebRuntime } from '@php-wasm/web';
import { PHP, setPhpIniEntries } from '@php-wasm/universal';
import { Client, ENV, PHP_INI, handle, listUsers, serialize, setUrlCode } from '../http.mjs';
import { installArchive } from '../install-archive.mjs';
import * as storage from './storage.js';

let php;
let client;

/** PHP does one thing at a time: requests, installations and saving share this queue. */
const exclusive = serialize((task) => task());

/** Reads a stream into one buffer, reporting the progress from 0 to 1. */
async function readAll(stream, size, onProgress) {
  const data = new Uint8Array(size);
  let offset = 0;
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    data.set(value, offset);
    offset += value.length;
    onProgress(offset / size);
  }
  if (offset !== size) throw new Error('The GLPI package is incomplete. Reload the page to try again.');
  return data;
}

function unpack(data) {
  const length = new DataView(data.buffer).getUint32(0, true);
  const index = JSON.parse(new TextDecoder().decode(data.subarray(4, 4 + length)));
  const directories = new Set();
  let offset = 4 + length;
  for (const [name, size] of index) {
    const file = `/glpi/${name}`;
    const directory = file.slice(0, file.lastIndexOf('/'));
    if (!directories.has(directory)) {
      php.mkdirTree(directory);
      directories.add(directory);
    }
    php.writeFile(file, data.slice(offset, offset + size));
    offset += size;
  }
  // Empty directories are not in the pack.
  for (const directory of ['_cache', '_cron', '_graphs', '_inventories', '_locales', '_lock', '_log', '_pictures', '_plugins', '_rss', '_sessions', '_themes', '_tmp', '_uploads']) {
    php.mkdirTree(`/glpi/files/${directory}`);
  }
  php.mkdirTree('/glpi/plugins');
  php.mkdirTree('/glpi/marketplace');
}

/** End of GLPI's own error log. */
const lastErrors = () => {
  const log = '/glpi/files/_log/php-errors.log';
  return php.fileExists(log) ? php.readFileAsText(log).split('\n').filter((line) => line.startsWith('[') || line.startsWith('  ./src')).slice(-12).join('\n') : '';
};

let timer;
const saveNow = () => {
  clearTimeout(timer);
  return exclusive(storage.save);
};
const saveSoon = () => {
  clearTimeout(timer);
  timer = setTimeout(saveNow, 1000);
};

const methods = {
  async boot({ url, packUrl, packSize, user, version, keep, language }) {
    const progress = (value, text) => postMessage({ progress: value, text });
    progress(0, 'Downloading GLPI and PHP');
    const [runtime, data] = await Promise.all([
      loadWebRuntime('8.4', { extensions: ['intl'], emscriptenOptions: { ENV: { ...ENV, PLAYGROUND_BROWSER: '1' } } }),
      fetch(packUrl).then((response) => {
        if (!response.ok) throw new Error(`Cannot download GLPI (HTTP ${response.status})`);
        return readAll(response.body.pipeThrough(new DecompressionStream('gzip')), packSize, (p) => progress(p * 0.7, 'Downloading GLPI and PHP'));
      }),
    ]);
    php = new PHP(runtime);
    // GLPI asks for secure cookies on HTTPS, and does not work with them without it.
    await setPhpIniEntries(php, { ...PHP_INI, ...(url.startsWith('https:') && { 'session.cookie_secure': 'on' }) });
    progress(0.75, 'Unpacking files');
    unpack(data);
    storage.setup(php, version, (result) => postMessage({ saved: result }));
    if (keep) {
      progress(0.8, 'Restoring your data');
      try {
        await storage.restore();
      } catch (error) {
        // Do not save over what could not be read.
        console.error(error);
        keep = false;
        postMessage({ saved: { error: `Your saved data could not be read, so changes are temporary: ${error.message}` } });
      }
    }
    await php.run({ code: "<?php require '/glpi/playground/keys.php';" });
    progress(0.85, 'Starting GLPI');
    await php.run({ code: setUrlCode(url) });
    const base = new URL(url).pathname.replace(/\/$/, '');
    client = new Client((request, prefix) => exclusive(async () => {
      const response = await handle(php, request, prefix);
      if (response.status >= 500) console.error(`GLPI answered ${response.status} to ${request.url}\n${lastErrors()}`);
      if (storage.enabled()) saveSoon();
      return response;
    }), url, base);
    client.language = language;
    const users = await methods.users();
    if (!users.includes(user)) user = users[0];
    // With kept data, anything may have changed: show the login page then.
    const home = await methods.signIn({ user }).catch((error) => {
      if (!keep) throw error;
      return `${url}/`;
    });
    if (keep) await methods.keep();
    return { home, keep, users, user };
  },

  signIn: ({ user }) => client.signIn(user),

  language: ({ language }) => client.speak(language),

  users: () => exclusive(() => listUsers(php)),

  async request({ method, url, headers, body }) {
    // Background tasks would block the only PHP process.
    if (new URL(url).pathname.endsWith('/front/cron.php')) return { status: 204, headers: {}, body: null };
    return client.request(method, url, { headers, body });
  },

  keep() {
    storage.enable(true);
    return saveNow();
  },

  save: () => (storage.enabled() ? saveNow() : undefined),

  async installPlugin({ name, data }) {
    const plugin = await exclusive(() => installArchive(php, name, new Uint8Array(data)));
    if (storage.enabled()) await saveNow();
    return plugin;
  },

  /** The keys of the plugins that are enabled. */
  plugins: () => exclusive(async () => {
    const { text } = await php.run({
      code: `<?php
$db = new PDO('sqlite:/glpi/files/playground.sqlite');
echo json_encode($db->query('SELECT directory FROM glpi_plugins WHERE state = 1')->fetchAll(PDO::FETCH_COLUMN));`,
    });
    return JSON.parse(text);
  }),

  current: () => exclusive(storage.current),

  copy: ({ name }) => exclusive(() => storage.copyCurrent(name)),

  /** The GLPI version of a database, or null when it is not one of GLPI. */
  versionOf: ({ database }) => exclusive(async () => {
    php.writeFile('/tmp/import.sqlite', database);
    const { text } = await php.run({
      code: `<?php
try {
    $db = new PDO('sqlite:/tmp/import.sqlite');
    echo json_encode($db->query("SELECT value FROM glpi_configs WHERE context = 'core' AND name = 'version'")->fetchColumn() ?: null);
} catch (PDOException) {
    echo 'null';
}
unlink('/tmp/import.sqlite');`,
    });
    return JSON.parse(text);
  }),
};

self.onmessage = async ({ data: { id, method, params } }) => {
  try {
    postMessage({ id, result: await methods[method](params ?? {}) });
  } catch (error) {
    console.error(error);
    postMessage({ id, error: error.message });
  }
};
