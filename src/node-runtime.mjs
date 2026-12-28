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
import { loadNodeRuntime, createNodeFsMountHandler } from '@php-wasm/node';
import { PHP, setPhpIniEntries } from '@php-wasm/universal';
import { PHP_VERSION } from './config.mjs';
import { ENV, PHP_INI } from './http.mjs';

let pid = 1;
const createRuntime = () =>
  loadNodeRuntime(PHP_VERSION, { extensions: ['intl'], followSymlinks: true, emscriptenOptions: { processId: pid++, ENV } });

/** PHP with the instance directory mounted on /glpi, and each plugin on /glpi/plugins/<key>. */
export async function bootNode(dir, plugins = []) {
  const php = new PHP(await createRuntime());
  php.enableRuntimeRotation({ recreateRuntime: createRuntime, maxRequests: 400 });
  await setPhpIniEntries(php, PHP_INI);
  php.mkdir('/glpi');
  await php.mount('/glpi', createNodeFsMountHandler(dir));
  for (const plugin of plugins) {
    const key = path.basename(path.resolve(plugin));
    fs.mkdirSync(path.join(dir, 'plugins', key), { recursive: true });
    await php.mount(`/glpi/plugins/${key}`, createNodeFsMountHandler(path.resolve(plugin)));
  }
  return php;
}

/** Runs a GLPI console command. */
export const glpiConsole = (dir, args, plugins, onOutput) =>
  phpCli(dir, ['/glpi/bin/console', ...args, '--no-interaction'], plugins, onOutput);

/** Runs a PHP script as `php script.php`. Needs its own runtime: a CLI run ends the PHP process. */
export async function phpCli(dir, args, plugins = [], onOutput = () => {}) {
  const php = await bootNode(dir, plugins);
  const result = await php.cli(['php', '-d', 'memory_limit=1G', ...args]);
  const decoder = new TextDecoder();
  let output = '';
  const read = async (stream) => {
    for await (const chunk of stream) {
      const text = decoder.decode(chunk, { stream: true });
      output += text;
      onOutput(text);
    }
  };
  await Promise.all([read(result.stdout), read(result.stderr)]);
  const code = await result.exitCode;
  php.exit();
  return { code, output };
}
