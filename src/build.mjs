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

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { ROOT, cacheDir, instanceDir, glpiUrl, driverDir } from './config.mjs';
import { bootNode, glpiConsole, phpCli } from './node-runtime.mjs';
import { handle } from './http.mjs';

const exists = fs.existsSync;

async function download(url, target) {
  if (exists(target)) return target;
  console.log(`Downloading ${url}`);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  // curl and tar ship with Linux, macOS and Windows 10+, and curl honours proxy settings.
  execFileSync('curl', ['-fsSL', '--retry', '3', '-o', `${target}.part`, url], { stdio: 'inherit' });
  fs.renameSync(`${target}.part`, target);
  return target;
}

function extract(archive, dir) {
  fs.mkdirSync(dir, { recursive: true });
  execFileSync('tar', ['xzf', archive, '-C', dir, '--strip-components=1']);
}

function patch(file, edit) {
  const before = fs.readFileSync(file, 'utf8');
  const after = edit(before);
  if (after === before) throw new Error(`Patch does not apply: ${file}`);
  fs.writeFileSync(file, after);
}

/** The mysqli class names point to the SQLite facade in every GLPI file that uses them in code. */
function patchGlpi(dir) {
  const files = fs.readdirSync(path.join(dir, 'src'), { recursive: true })
    .filter((f) => f.endsWith('.php'))
    .map((f) => path.join(dir, 'src', f))
    .filter((f) => /(?:new |[(|: ]|private |protected |\?)\\?mysqli(_result|_stmt)?\b(?= *[|($)]| *\{|;|$| &?\$)/m
      .test(fs.readFileSync(f, 'utf8').replace(/^\s*(\/?\*|\/\/).*$/gm, '')));
  const aliases = ['mysqli', 'mysqli_result', 'mysqli_stmt']
    .map((name) => `use Playground${name.split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join('')} as ${name};\n`)
    .join('');
  for (const file of files) {
    patch(file, (code) => code
      .replace(/^use mysqli(_result|_stmt)?;\n/gm, '')
      .replace(/\\(mysqli(?:_result|_stmt)?)\b/g, '$1')
      .replace(/^(use |(?:abstract |final )?class )/m, `${aliases}$1`));
  }
  console.log(`Patched ${files.length} files: ${files.map((f) => path.basename(f)).join(', ')}`);

  // In the browser each visitor has a GLPI of their own, with the default accounts to try it: no warning about their passwords.
  patch(path.join(dir, 'src/Central.php'), (code) =>
    code.replace('User::checkDefaultPasswords()', "(getenv('PLAYGROUND_BROWSER') ? [] : User::checkDefaultPasswords())"));

  // Load the facade before anything else, for web requests and for the console.
  patch(path.join(dir, 'vendor/autoload.php'), (code) =>
    code.replace('<?php', "<?php\nrequire_once dirname(__DIR__) . '/playground/mysqli-sqlite.php';"));
}

/** Adds GROUP_CONCAT(DISTINCT x SEPARATOR 'y'), used by every GLPI search with joins. */
function patchDriver(dir) {
  patch(path.join(dir, 'src/sqlite/class-wp-mysql-on-sqlite.php'), (code) => {
    const start = code.indexOf('private function translate_group_concat(');
    const body = code.slice(start)
      .replace(/throw \$this->new_not_supported_exception\(\s*'GROUP_CONCAT\(\) with DISTINCT and a SEPARATOR[^;]*;/,
        '$args = $value; $playground = true;')
      .replace("return sprintf( 'GROUP_CONCAT(%s)', $args );",
        "return sprintf( ( isset( $playground ) ? 'PLAYGROUND_' : '' ) . 'GROUP_CONCAT(%s)', $args );");
    if ((body.match(/\$playground/g) ?? []).length !== 2) throw new Error('Driver patch does not apply');
    return code.slice(0, start) + body;
  });
}

/** Copies the facade: also called on start, so that changes in src/php apply without a rebuild. */
export function installFacade(dir) {
  fs.cpSync(path.join(ROOT, 'src/php'), path.join(dir, 'playground'), { recursive: true });
}

export async function build(version, { force = false, demo = true, archive } = {}) {
  const dir = instanceDir(version);
  if (exists(path.join(dir, '.ready')) && !force) return dir;
  const started = Date.now();
  fs.rmSync(dir, { recursive: true, force: true });

  extract(archive ?? await download(glpiUrl(version), path.join(cacheDir, `glpi-${version}.tgz`)), dir);
  fs.cpSync(driverDir, path.join(dir, 'playground/mysql-on-sqlite'), { recursive: true });
  installFacade(dir);
  patchGlpi(dir);
  patchDriver(path.join(dir, 'playground/mysql-on-sqlite'));

  console.log('Installing GLPI (official installer, in WebAssembly)…');
  const install = await glpiConsole(dir, [
    'database:install', '--db-host=localhost', '--db-name=glpi', '--db-user=glpi', '--db-password=glpi',
    '--no-telemetry', '--reconfigure', '--force',
  ]);
  if (install.code !== 0) throw new Error(`GLPI installation failed:\n${install.output.slice(-3000)}`);
  fs.rmSync(path.join(dir, 'install/install.php'), { force: true });

  if (demo) {
    const seeded = await phpCli(dir, ['/glpi/playground/seed.php']);
    if (!seeded.output.includes('SEEDED')) throw new Error(`Demo data failed:\n${seeded.output}`);
  }
  const php = await bootNode(dir);
  // First request: builds the caches, so that instances start warm.
  const response = await handle(php, { method: 'GET', url: 'http://localhost/', headers: { host: 'localhost' } });
  if (response.status !== 200) throw new Error(`GLPI answered ${response.status}`);
  php.exit();

  // Pristine copy, for `start --reset` and for the tests.
  fs.copyFileSync(path.join(dir, 'files/playground.sqlite'), path.join(dir, 'files/pristine.sqlite'));
  fs.writeFileSync(path.join(dir, '.ready'), new Date().toISOString());
  console.log(`GLPI ${version} ready in ${Math.round((Date.now() - started) / 1000)}s`);
  return dir;
}

/** Downloads and installs a GLPI version in another process, as PHP would block this one. */
export function buildApart(version, { demo = true, force = false }, onStep) {
  return new Promise((resolve, reject) => {
    const args = [path.join(ROOT, 'src/cli.mjs'), 'build', '--glpi', version, ...(demo ? [] : ['--no-demo']), ...(force ? ['--force'] : [])];
    const child = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let errors = '';
    child.stdout.on('data', (data) => onStep(data.toString().trim().split('\n').at(-1)));
    child.stderr.on('data', (data) => { errors += data; });
    child.once('error', reject);
    child.once('close', (code) => (code === 0 ? resolve() : reject(new Error(errors.trim() || `The build ended with code ${code}`))));
  });
}

/** Builds several versions, three at a time: each one needs about 800 MB of memory. */
export async function buildAll(versions, options) {
  const waiting = [...versions];
  const next = async () => {
    for (let version = waiting.shift(); version; version = waiting.shift()) {
      const one = version;
      await buildApart(one, options, (step) => console.log(`${one}: ${step}`));
    }
  };
  await Promise.all(Array.from({ length: 3 }, next));
}
