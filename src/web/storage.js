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

/**
 * Keeps an instance in the browser (IndexedDB): the database, and the files that GLPI or the user can change.
 * Each GLPI version has its data in <version>/…, and the copies that people make of it are in copies/<id>/….
 */

const DATABASE = '/glpi/files/playground.sqlite';
/** Files of GLPI that are only useful while it runs. */
const TEMPORARY = 'files/(_cache|_sessions|_log|_tmp|_lock)/';

// The change counter of the SQLite header, then the size and date of each file: tells what has to be saved again.
const LIST = `<?php
clearstatcache();
$files = [];
foreach (['config', 'plugins', 'marketplace', 'files'] as $root) {
    $iterator = new RecursiveIteratorIterator(new RecursiveDirectoryIterator("/glpi/$root", FilesystemIterator::SKIP_DOTS));
    foreach ($iterator as $file) {
        $path = $file->getPathname();
        if ($file->isFile() && !preg_match('#^/glpi/${TEMPORARY}|playground\\.sqlite#', $path)) {
            $files[$path] = $file->getSize() . ':' . $file->getMTime();
        }
    }
}
ksort($files);
$counter = bin2hex(file_get_contents('${DATABASE}', false, null, 24, 4));
echo json_encode(['database' => $counter . ':' . filesize('${DATABASE}'), 'files' => $files], JSON_FORCE_OBJECT);`;

let php;
let version;
let report;
let on = false;
let last = {};
let sizes = {};

export function setup(runtime, glpiVersion, onSaved) {
  php = runtime;
  version = glpiVersion;
  report = onSaved;
}

export const enabled = () => on;

export function enable(value) {
  on = value;
  last = {};
}

const promise = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

async function transaction(mode, run) {
  const open = indexedDB.open('glpi-playground', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('data');
  const connection = await promise(open);
  try {
    const action = connection.transaction('data', mode);
    const done = new Promise((resolve, reject) => {
      action.oncomplete = resolve;
      action.onabort = () => reject(action.error ?? new Error('This data is no longer in the browser'));
    });
    const result = run(action.objectStore('data'));
    await done;
    return result;
  } finally {
    connection.close();
  }
}

/** Saves what has changed since the last time. The database and the files are written together or not at all. */
export async function save() {
  if (!on) return;
  try {
    const { text } = await php.run({ code: LIST });
    const list = JSON.parse(text);
    const files = JSON.stringify(list.files);
    const changed = { database: list.database !== last.database, files: files !== last.files };
    if (changed.database || changed.files) {
      const database = changed.database && php.readFileAsBuffer(DATABASE);
      const contents = changed.files && Object.keys(list.files).map((file) => [file, php.readFileAsBuffer(file)]);
      if (!on) return; // forgotten in the meantime
      await transaction('readwrite', (store) => {
        if (database) store.put(database, `${version}/database`);
        if (contents) store.put(contents, `${version}/files`);
        if (database) sizes.database = database.length;
        if (contents) sizes.files = contents.reduce((sum, [, content]) => sum + content.length, 0);
        store.put({ time: Date.now(), size: sizes.database + sizes.files }, `${version}/info`);
      });
      last = { database: list.database, files };
    }
    report({ time: Date.now() });
  } catch (error) {
    console.error(error);
    report({ error: error.name === 'QuotaExceededError' ? 'There is no space left in the browser to keep your data' : `Your data could not be saved: ${error.message}` });
  }
}

/** What is saved of a version: its database, and its files as [[path, content]…]. */
const read = (which) => transaction('readonly', (store) =>
  Promise.all([promise(store.get(`${which}/database`)), promise(store.get(`${which}/files`))]));

const relative = ([file, content]) => [file.replace(/^\/glpi\//, ''), content];

/** What GLPI has now, also when it is not saved: like saved(). */
export async function current() {
  const { text } = await php.run({ code: LIST });
  return [DATABASE, ...Object.keys(JSON.parse(text).files)].map((file) => relative([file, php.readFileAsBuffer(file)]));
}

/**
 * The files of a download that can be imported: [database, others]. Not the PHP of config/, as the site has its own.
 * Fails if it is not a download of the playground.
 */
export function readDownload(files) {
  const wanted = files.filter(([name]) => !name.startsWith('__MACOSX/') && !/^config\/[^/]+\.php$/.test(name) && !new RegExp(`^${TEMPORARY}`).test(name));
  const unknown = wanted.find(([name]) => !/^(config|files|marketplace|plugins)\//.test(name) || /[\\\0]|\/\/|(^|\/)\.\.?(\/|$)/.test(name));
  const database = wanted.find(([name]) => name === 'files/playground.sqlite')?.[1];
  if (unknown || !database) throw new Error('This is not a file of the playground. Choose a ZIP file made with Download.');
  return [database, wanted.filter(([name]) => name !== 'files/playground.sqlite')];
}

/** An error that a person understands when the browser is full. */
const explain = (error) => (error.name === 'QuotaExceededError'
  ? new Error('There is no space left in the browser. Nothing has changed. Delete copies or data that you do not need.') : error);

const newCopy = () => `copies/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** Copies what is saved in one place to another: all of it or, if there is an error, nothing. */
export const duplicate = (from, to, info = {}) => transaction('readwrite', async (store) => {
  const [database, files, old] = await Promise.all(['database', 'files', 'info'].map((part) => promise(store.get(`${from}/${part}`))));
  if (!database || !files) {
    store.transaction.abort();
    return;
  }
  store.put(database, `${to}/database`);
  store.put(files, `${to}/files`);
  store.put({ size: old?.size, time: Date.now(), ...info }, `${to}/info`);
}).catch((error) => { throw explain(error); });

/** Makes a copy of what is saved of a version. */
export const copySaved = (which, name) => duplicate(which, newCopy(), { name, version: which });

/** Makes a copy of what GLPI has now, also when it is not saved. */
export async function copyCurrent(name) {
  const [[, database], ...others] = await current();
  const files = others.map(([file, content]) => [`/glpi/${file}`, content]);
  const to = newCopy();
  await transaction('readwrite', (store) => {
    store.put(database, `${to}/database`);
    store.put(files, `${to}/files`);
    store.put({ name, version, time: Date.now(), size: files.reduce((sum, [, content]) => sum + content.length, database.length) }, `${to}/info`);
  }).catch((error) => { throw explain(error); });
}

/** The copies: [{ id, name, version, time, size }], the last one first. */
export async function copies() {
  const [keys, values] = await transaction('readonly', (store) => {
    const range = IDBKeyRange.bound('copies/', 'copies/\uffff');
    return promise(store.getAllKeys(range)).then((all) => {
      const infos = all.filter((key) => key.endsWith('/info'));
      return Promise.all([infos, Promise.all(infos.map((key) => promise(store.get(key))))]);
    });
  });
  return keys.map((key, i) => ({ id: key.slice(0, -'/info'.length), ...values[i] })).sort((a, b) => b.time - a.time);
}

/** Replaces what is saved of a version: all of it or, if there is an error, nothing. */
export const replace = (which, database, files) => transaction('readwrite', (store) => {
  store.put(database, `${which}/database`);
  store.put(files.map(([name, content]) => [`/glpi/${name}`, content]), `${which}/files`);
  store.put({ time: Date.now(), size: files.reduce((sum, [, content]) => sum + content.length, database.length) }, `${which}/info`);
});

/** The same as one list, with the paths of the directory of GLPI. */
export async function saved(which) {
  const [database, files] = await read(which);
  return [[DATABASE, database], ...(files ?? [])].map(relative);
}

export async function restore() {
  const [database, files] = await read(version);
  if (!database || !files) return;
  for (const [file, content] of files) {
    php.mkdirTree(file.slice(0, file.lastIndexOf('/')));
    php.writeFile(file, content);
  }
  php.writeFile(DATABASE, database);
}

export const forget = (which = version) => transaction('readwrite', (store) => {
  store.delete(`${which}/database`);
  store.delete(`${which}/files`);
  store.delete(`${which}/info`);
});

/** Deletes every version and every copy. */
export const forgetAll = () => transaction('readwrite', (store) => {
  store.clear();
});

/** The GLPI versions with saved data: [{ version, time, size }], the last saved first. */
export async function list() {
  const [keys, infos] = await transaction('readonly', (store) => {
    const range = IDBKeyRange.bound('', '\uffff');
    return promise(store.getAllKeys(range)).then((names) =>
      Promise.all([names, Promise.all(names.map((name) => (name.endsWith('/info') ? promise(store.get(name)) : undefined)))]));
  });
  return keys.flatMap((key) => (key.endsWith('/database') && !key.startsWith('copies/') ? [{ version: key.split('/')[0], ...infos[keys.indexOf(key.replace('/database', '/info'))] }] : []))
    .sort((a, b) => (b.time ?? 0) - (a.time ?? 0));
}
