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

import fs from 'node:fs';
import path from 'node:path';
import { bootNode, glpiConsole } from './node-runtime.mjs';
import { Client, handle, serialize, setUrlCode } from './http.mjs';
import { installPlugins, resetDatabase } from './serve.mjs';

const LOGS = ['php-errors.log'];
const PAGES = [
  'front/central.php', 'front/computer.php', 'front/computer.form.php?id=1', 'front/computer.form.php', 'front/monitor.php',
  'front/software.php', 'front/ticket.php', 'front/ticket.form.php', 'front/problem.php', 'front/change.php',
  'front/knowbaseitem.php', 'front/planning.php', 'front/stat.php', 'front/project.php', 'front/contract.php',
  'front/user.php', 'front/group.php', 'front/entity.php', 'front/rule.php', 'front/profile.php',
  'front/config.form.php', 'front/crontask.php', 'front/plugin.php', 'front/dashboard_assets.php',
];

/** Checks an instance through HTTP requests, on a temporary database: the one of `start` is not modified. */
export async function test(dir, plugins = []) {
  const files = path.join(dir, 'files');
  const kept = fs.mkdtempSync(path.join(files, '_tmp/test-'));
  const current = path.join(files, 'playground.sqlite');
  fs.copyFileSync(current, path.join(kept, 'playground.sqlite'));

  let failures = 0;
  const check = async (name, run) => {
    const offsets = LOGS.map((log) => fs.statSync(path.join(files, '_log', log), { throwIfNoEntry: false })?.size ?? 0);
    let problem;
    try {
      await run();
    } catch (error) {
      problem = error.message;
    }
    const logged = LOGS.map((log, i) => {
      const file = path.join(files, '_log', log);
      return fs.existsSync(file) ? fs.readFileSync(file).subarray(offsets[i]).toString()
        .replace(/^.*WARNING: +(\*\*\* )?Test logger *\n?/gm, '').trim() : ''; // the console of GLPI 10 and the first GLPI 11 writes it
    }).filter(Boolean).join('\n');
    if (logged) problem = `${problem ?? 'PHP errors'}\n${logged.split('\n').slice(0, 14).join('\n')}`;
    if (problem) failures++;
    console.log(`${problem ? 'FAIL' : 'ok  '} ${name}${problem ? `\n${problem.replace(/^/gm, '       ')}` : ''}`);
  };
  const assert = (condition, message) => {
    if (!condition) throw new Error(message);
  };

  try {
    resetDatabase(dir);
    for (const plugin of plugins) {
      await check(`install and enable ${path.basename(plugin)}`, () => installPlugins(dir, [plugin], plugins));
    }

    const url = 'http://localhost';
    const php = await bootNode(dir, plugins);
    await php.run({ code: setUrlCode(url) });
    const client = new Client(serialize((request) => handle(php, request)), url);

    await check('log in as glpi', async () => {
      await client.login('glpi');
      await client.unlock('glpi');
    });
    for (const page of PAGES) {
      await check(page, async () => {
        const { status, text, url: final } = await client.page('GET', page);
        assert(!final.includes('/ReAuth/'), 'GLPI asked for the password again');
        assert(status === 200, `HTTP ${status}`);
        assert(text.includes('</html>'), 'The page is cut');
        for (const tab of page.includes('.form.php?id=') ? new Set(text.match(/\/ajax\/common\.tabs\.php\?[^"'\s<]+/g)) : []) {
          if (tab.includes('_glpi_tab=-1')) continue;
          const answer = await client.request('GET', tab.replaceAll('&amp;', '&'), { headers: { 'x-requested-with': 'XMLHttpRequest' } });
          assert(answer.status === 200, `HTTP ${answer.status} on the tab ${tab}`);
        }
      });
    }

    await check('create a ticket, find it, solve it', async () => {
      const token = async (page) => (await client.page('GET', page)).text.match(/name="_glpi_csrf_token" value="([^"]+)"/)?.[1] ?? '';
      const title = `Playground test "quotes" & ñ ${Date.now()}`;
      const form = 'front/ticket.form.php';
      const created = await client.page('POST', form, {
        headers: { referer: `${url}/${form}` },
        body: new URLSearchParams({ add: '1', name: title, content: '<p>It\'s a \\ test</p>', entities_id: '0', type: '1', urgency: '3', _glpi_csrf_token: await token(form) }),
      });
      assert(created.status === 200, `HTTP ${created.status} on creation`);
      const list = await client.page('GET', `front/ticket.php?${new URLSearchParams({ 'criteria[0][field]': '1', 'criteria[0][searchtype]': 'contains', 'criteria[0][value]': title })}`);
      const id = list.text.match(/ticket\.form\.php\?id=(\d+)/)?.[1];
      assert(id, 'The new ticket is not in the search results');
      await client.page('POST', form, { body: new URLSearchParams({ update: '1', id, status: '5', _glpi_csrf_token: await token(`${form}?id=${id}`) }) });
      const { text } = await php.run({ code: `<?php echo json_encode((new PDO('sqlite:/glpi/files/playground.sqlite'))->query('SELECT name, status FROM glpi_tickets WHERE id = ${id}')->fetch(PDO::FETCH_NUM));` });
      // GLPI 10 saves some characters as HTML entities.
      assert(text && JSON.stringify(JSON.parse(text.replaceAll('&#38;', '&'))) === JSON.stringify([title, 5]), `Unexpected ticket in the database: ${text}`);
    });

    for (const user of ['tech', 'normal', 'post-only']) await check(`log in as ${user}`, () => client.login(user));
    php.exit();

    for (const plugin of plugins) {
      const key = path.basename(plugin);
      await check(`uninstall ${key}`, async () => {
        for (const command of ['plugin:deactivate', 'plugin:uninstall']) {
          const { code, output } = await glpiConsole(dir, [command, key], plugins);
          assert(code === 0, `${command} failed:\n${output}`);
        }
      });
    }
  } finally {
    resetDatabase(dir);
    fs.copyFileSync(path.join(kept, 'playground.sqlite'), current);
    fs.rmSync(kept, { recursive: true, force: true });
  }
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  return failures === 0;
}
