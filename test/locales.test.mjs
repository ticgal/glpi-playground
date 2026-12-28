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

/* The texts of locales/: every language has all of them, and the code uses the ones that exist. Run with: node --test */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { readPage } from '../src/serve.mjs';

const root = path.join(import.meta.dirname, '..');
const flat = (name) => Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(path.join(root, 'locales', name), 'utf8')))
  .flatMap(([group, texts]) => Object.entries(texts).map(([key, text]) => [`${group}.${key}`, text])));
const english = flat('en.json');
const web = fs.readdirSync(path.join(root, 'src/web')).filter((name) => /\.(js|html)$/.test(name)).map((name) => fs.readFileSync(path.join(root, 'src/web', name), 'utf8')).join('\n');
const code = [web, ...['http.mjs', 'install-archive.mjs', 'php/install-plugin.php'].map((name) => fs.readFileSync(path.join(root, 'src', name), 'utf8'))].join('\n');
const { details } = JSON.parse(fs.readFileSync(path.join(root, 'src/plugins.json'), 'utf8'));

test('the chooser, loading screen and both About dialogs include the disclaimer and TICGAL policies', () => {
  for (const page of ['index.html', 'local.html']) {
    const html = readPage(page);
    assert.doesNotMatch(html, /{{(about|legal)}}/);
    for (const id of page === 'index.html' ? ['start', 'splash', 'about'] : ['about']) {
      const section = html.split(`id="${id}"`)[1].split(/<\/section>|<\/main>|<\/dialog>/)[0];
      assert.match(section, /data-t="about.disclaimer"/);
      assert.match(section, /data-t="analytics.settings" hidden/);
      for (const slug of ['legal-notice', 'privacy', 'cookies-policy']) {
        assert.ok(section.includes(`href="https://tic.gal/${slug}/"`), `${page} #${id} is missing ${slug}`);
      }
    }
  }
});

for (const name of fs.readdirSync(path.join(root, 'locales'))) {
  test(`${name} has every text, with the same values and links`, () => {
    const texts = flat(name);
    assert.deepEqual(Object.keys(texts), Object.keys(english));
    const marks = (text) => (text.match(/\{\w+\}|<\/?a>/g) ?? []).sort();
    for (const [key, text] of Object.entries(texts)) {
      assert.ok(text.trim(), key);
      assert.deepEqual(marks(text), marks(english[key]), key);
    }
  });
}

test('the texts that the code asks for exist, and there are no others', () => {
  const asked = new Set([...code.matchAll(/'((?:bar|window|start|loading|about|analytics|data|ask|notice|list|error)\.\w+)'|data-t[\w-]*="([\w.]+)"/g)].map(([, one, other]) => one ?? other));
  // Written in the page by build-site.mjs.
  asked.add('about.source');
  for (const { note } of Object.values(details)) if (note) asked.add(`note.${note}`);
  for (const key of asked) assert.ok(english[key], `${key} is not in locales/en.json`);
  for (const [key, text] of Object.entries(english)) {
    if (key.startsWith('plugin.') || asked.has(key)) continue;
    // The messages that come in English from PHP, the worker or the storage.
    for (const part of text.split(/\{\w+\}/)) assert.ok(code.includes(part.trim()), `Nothing uses ${key}: ${part}`);
  }
});
