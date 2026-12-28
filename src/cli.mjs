#!/usr/bin/env node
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

import { parseArgs } from 'node:util';
import path from 'node:path';
import fs from 'node:fs';
import { siteDir } from './config.mjs';
import { planFor, readPublished } from './update.mjs';
import { compare, isBeta, missingVersions, offeredVersions, resolveVersion, siteVersions } from './versions.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    glpi: { type: 'string', multiple: true },
    published: { type: 'string' },
    archive: { type: 'string' },
    tested: { type: 'string' },
    'without-beta': { type: 'boolean', default: false },
    port: { type: 'string', default: '8080' },
    host: { type: 'string', default: '127.0.0.1' },
    plugin: { type: 'string', multiple: true, default: [] },
    lang: { type: 'string', multiple: true, default: ['en_GB', 'es_ES', 'fr_FR', 'gl_ES', 'pt_PT', 'pt_BR', 'de_DE', 'it_IT'] },
    reset: { type: 'boolean', default: false },
    force: { type: 'boolean', default: false },
    'no-toolbar': { type: 'boolean', default: false },
    'no-demo': { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

const HELP = `glpi-playground <command> [options]

  start     Run GLPI on http://localhost:8080 (builds it the first time)
  test      Build a clean instance and check that GLPI (and your plugin) works; exit code 1 on failure
  web       Build the static site that runs GLPI inside the browser, in dist/
  preview   Serve dist/ locally
  build     Only download and install GLPI
  changes   Say if the published site (--published) needs an update
  plugins   Install each plugin of the list in a test GLPI, or only the given ones: glpi-playground plugins stamp fields.
            It runs code of other people. --tested file.json writes the result of each one.
            With --published, the ones that the site already tested in this GLPI are not tested again
  new-plugins  Write a proposal with the plugins on GitHub that are not in the list
  console   Run a GLPI console command: glpi-playground console -- plugin:list

  --glpi latest        GLPI version: latest (default), previous (last release of the major before),
                       beta (the last one, if there is no stable release of its major yet), or a number.
                       Repeatable in build, test and web, which also take all: every release from 11.0.0, and the last GLPI 10.
                       web takes the last two releases of the newest major, the last release and x.0.0 of the one before, and the last release of the third
  --published URL      web, changes: address of the published site. The versions that leave its list stay 30 more days
                       for the browsers with data in them
  --tested file.json   plugins: where to write the results. web: only the plugins that passed enter
  --without-beta       web: leave out the beta, as it has failed its test
  --plugin ./myplugin  Mount, install and enable a plugin (repeatable)
  --archive file.tgz   Local GLPI archive  --reset              Start from a clean database
  --port 8080          HTTP port           --host 0.0.0.0       Listening address (default: this computer only)
  --lang gl_ES         Languages in the web build (repeatable)
  --force              Rebuild             --no-demo            No demo data
  --no-toolbar         start: GLPI alone, without the bar to change its version`;

const command = positionals[0];
if (values.help || !command) {
  console.log(HELP);
  process.exit(0);
}

try {
  const { build, buildAll, buildApart, installFacade } = await import('./build.mjs');
  const options = { force: values.force, demo: !values['no-demo'], archive: values.archive };
  const plugins = values.plugin.map((p) => path.resolve(p));
  for (const plugin of plugins) {
    if (!fs.existsSync(path.join(plugin, 'setup.php'))) throw new Error(`No GLPI plugin in ${plugin} (setup.php is missing)`);
  }

  if (values.published && values.glpi) throw new Error('Use --glpi or --published, not both');
  if (command === 'changes' && !values.published) throw new Error('changes needs --published and the address of the site');
  const update = values.published && ['web', 'changes'].includes(command) ? await planFor(values.published, { withoutBeta: values['without-beta'] }) : undefined;
  if (command === 'changes') {
    const { versions: list, leaving, added, beta, changed, glpiChanged } = update;
    console.log(`${changed ? 'The site needs an update' : 'The site is up to date'}: ${list.join(', ')}`);
    if (added.length) console.log(`New: ${added.join(', ')}`);
    for (const [one, last] of Object.entries(leaving)) console.log(`Leaving: ${one}, last day ${last}`);
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed}\nglpi=${glpiChanged}\nadded=${added.map((one) => `--glpi ${one}`).join(' ')}\nbeta=${beta ?? ''}\n`);
    process.exit(0);
  }

  const wanted = values.glpi ?? (update ? [...update.versions, ...Object.keys(update.leaving)] : command === 'web' ? siteVersions().filter((one) => !values['without-beta'] || !isBeta(one)) : ['latest']);
  if (wanted.includes('all') && !['build', 'test', 'web'].includes(command)) throw new Error(`--glpi all does not work with ${command}: choose one version`);
  const versions = [...new Set(wanted.flatMap((one) => (one === 'all' ? offeredVersions() : resolveVersion(one))))];
  const version = versions.at(-1);

  if (command === 'build') {
    for (const one of versions) await build(one, options);
  } else if (command === 'start') {
    const dir = await build(version, options);
    installFacade(dir);
    const { serve } = await import('./serve.mjs');
    await serve(dir, { version, port: Number(values.port), host: values.host, plugins, reset: values.reset, toolbar: !values['no-toolbar'], demo: options.demo });
  } else if (command === 'test') {
    const { test } = await import('./test.mjs');
    let passed = true;
    for (const one of versions) {
      const dir = await build(one, options);
      installFacade(dir);
      console.log(`\nGLPI ${one}`);
      passed = await test(dir, plugins) && passed;
    }
    process.exit(passed ? 0 : 1);
  } else if (command === 'plugins') {
    const dir = await build(version, options);
    installFacade(dir);
    const { checkPlugins } = await import('./check-plugins.mjs');
    const before = values.published ? (await readPublished(values.published))?.tested : null;
    const tested = await checkPlugins(dir, version, positionals.slice(1), before);
    if (values.tested) fs.writeFileSync(values.tested, JSON.stringify(tested, null, 2));
    const failures = Object.keys(tested.failed).length;
    console.log(`${failures} plugins fail`);
    process.exit(failures && !values.tested ? 1 : 0);
  } else if (command === 'new-plugins') {
    const { proposal } = await import('./new-plugins.mjs');
    process.stdout.write(await proposal());
  } else if (command === 'web') {
    if (versions.length > 1) await buildAll(versions.filter((one) => !isBeta(one)), options);
    const instances = [];
    let failedBeta = update?.failedBeta;
    for (const one of versions.sort(compare).reverse()) {
      if (update && isBeta(one)) {
        // A beta must not stop the rest.
        const problem = await buildApart(one, options, (step) => console.log(`${one}: ${step}`)).then(() => null, (error) => error);
        if (problem) {
          console.warn(`GLPI ${one} stays out: ${problem.message}`);
          delete update.leaving[one];
          if (one === update.beta) failedBeta = one;
          continue;
        }
      }
      const dir = await build(one, { ...options, force: options.force && versions.length === 1 });
      installFacade(dir);
      instances.push({ version: one, dir });
    }
    const { buildSite } = await import('./build-site.mjs');
    await buildSite(instances, { languages: values.lang, leaving: update?.leaving, failedBeta, metricool: process.env.METRICOOL, toPublish: Boolean(update), tested: values.tested ? JSON.parse(fs.readFileSync(values.tested, 'utf8')) : undefined });
    const missing = missingVersions(versions);
    if (missing) console.warn(missing);
  } else if (command === 'preview') {
    const { preview } = await import('./serve.mjs');
    preview(siteDir, Number(values.port), values.host);
  } else if (command === 'console') {
    const dir = await build(version, options);
    const { glpiConsole } = await import('./node-runtime.mjs');
    const { code } = await glpiConsole(dir, positionals.slice(1), plugins, (text) => process.stdout.write(text));
    process.exit(code);
  } else {
    throw new Error(`Unknown command: ${command}\n\n${HELP}`);
  }
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
if (!['start', 'preview'].includes(command)) process.exit(0);
