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
/**
 * Installs each plugin of the list in a test GLPI, and opens the main pages with it. The ones that fail are left out of the site:
 * their files are the result. It runs code of other people: only in a job without permissions, or where that does not matter.
 * Each one has its own process, so that a plugin that breaks PHP or never ends does not stop the rest.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createSpawnHandler } from '@php-wasm/util';
import { Client, handle, serialize, setUrlCode } from './http.mjs';
import { installArchive } from './install-archive.mjs';
import { bootNode } from './node-runtime.mjs';
import { download, findPlugins } from './plugins.mjs';
import { resetDatabase } from './serve.mjs';

const PAGES = ['front/central.php', 'front/ticket.php', 'front/ticket.form.php', 'front/computer.php', 'front/computer.form.php?id=1', 'front/plugin.php'];
const FILE = fileURLToPath(import.meta.url);

/** In its own process. Resolves to why the plugin cannot be in the list, or to null. */
async function tryPlugin(dir, key, archive) {
  try {
    const php = await bootNode(dir);
    // There are no other programs, as in the browser.
    await php.setSpawnHandler(createSpawnHandler(async (command, program) => {
      await new Promise((resolve) => { setTimeout(resolve, 1); });
      program.exit(127);
    }));
    await php.run({ code: setUrlCode('http://localhost') });
    await installArchive(php, path.basename(archive), new Uint8Array(fs.readFileSync(archive)));
    if (!fs.existsSync(path.join(dir, 'plugins', key))) return `it does not have the plugin ${key}`;
    const client = new Client(serialize((request) => handle(php, request)), 'http://localhost');
    await client.login('glpi');
    await client.unlock('glpi');
    for (const page of PAGES) {
      const { status, text } = await client.page('GET', page);
      if (status !== 200) return `HTTP ${status} on ${page}`;
      if (!text.includes('</html>')) return `${page} is cut`;
    }
    return null;
  } catch (error) {
    return error.message;
  }
}

/** Resolves to why it cannot be in the list, or to null. */
async function problemOf(dir, key, release) {
  const directory = path.join(dir, 'plugins');
  const before = fs.readdirSync(directory);
  if (before.includes(key)) throw new Error(`${key} is already in ${directory}: use an instance without plugins`);
  const archive = await download(release);
  resetDatabase(dir);
  try {
    return await new Promise((resolve, reject) => {
      const child = fork(FILE, [dir, key, archive], { env: { PATH: process.env.PATH }, silent: true });
      const late = setTimeout(() => { resolve('it takes more than three minutes'); child.kill('SIGKILL'); }, 180_000);
      let output = '';
      for (const stream of [child.stdout, child.stderr]) stream.on('data', (text) => { output = (output + text).slice(-20_000); });
      child.on('message', ({ problem }) => resolve(problem));
      child.on('error', reject);
      child.on('close', () => {
        clearTimeout(late);
        resolve(`its process ended: ${output.match(/^\w*Error: .*$/m)?.[0] ?? 'without an error'}`);
      });
    });
  } finally {
    for (const name of fs.readdirSync(directory)) if (!before.includes(name)) fs.rmSync(path.join(directory, name), { recursive: true, force: true });
  }
}

/** Resolves to the files that fail: { 'costs-1.0.0.tar.bz2': 'reason' }. `only`: keys of plugins. */
export async function checkPlugins(dir, version, only = []) {
  const failed = {};
  for (const { key, files } of (await findPlugins([version])).filter((plugin) => !only.length || only.includes(plugin.key))) {
    const release = files[version];
    const problem = await problemOf(dir, key, release);
    if (problem) failed[release.file] = problem.split('\n')[0].slice(0, 300);
    console.log(`${problem ? 'FAIL' : 'ok  '} ${release.file}${problem ? `: ${failed[release.file]}` : ''}`);
  }
  resetDatabase(dir);
  return failed;
}

if (process.argv[1] === FILE) {
  const problem = await tryPlugin(...process.argv.slice(2));
  process.send({ problem }, () => process.exit(0));
}
