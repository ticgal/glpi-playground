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

/* The copy to the public repository, with repositories in a temporary folder. Run with: node --test */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { committedFiles, problems, send } from '../src/public-copy.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'public-copy-test-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=Somebody', '-c', 'user.email=somebody@example.com', ...args], { cwd, encoding: 'utf8' }).trim();
const root = path.join(dir, 'private');
const open = path.join(dir, 'public.git');
fs.mkdirSync(root);
git(root, 'init', '-q', '-b', 'main');
git(dir, 'init', '-q', '--bare', '-b', 'main', open);
const commit = (files, message) => {
  for (const [name, text] of Object.entries(files)) {
    if (text === null) fs.rmSync(path.join(root, name));
    else fs.writeFileSync(path.join(root, name), text);
  }
  git(root, 'add', '--all');
  git(root, 'commit', '-q', '-m', message);
};
const release = (version) => ({ 'package.json': JSON.stringify({ version }) });

test('the files of the playground can be public', () => assert.deepEqual(problems(committedFiles()), []));

test('the docs folder and the Markdown that is not in the list stay here', () => {
  const other = path.join(dir, 'with-docs');
  fs.mkdirSync(path.join(other, 'docs'), { recursive: true });
  git(other, 'init', '-q');
  for (const name of ['docs/index.html', 'docs/README.md', 'NOTES.md', 'docs.MD', 'README.md']) fs.writeFileSync(path.join(other, name), 'text');
  git(other, 'add', '--all');
  git(other, 'commit', '-q', '-m', 'One');
  assert.deepEqual(committedFiles(other).map(([name]) => name), ['README.md']);
});

test('what cannot be public', () => {
  const stops = (name, text, forbidden) => assert.equal(problems([[name, Buffer.from(text)]], forbidden).length, 1, name);
  stops('key.md', `-----BEGIN ${'OPENSSH'} PRIVATE KEY-----`);
  stops('token.js', `const token = 'ghp_${'a'.repeat(36)}';`);
  stops('path.md', `See /home/${'somebody'}/project`);
  stops('mail.md', `Write to somebody@${'tic.gal'}`);
  stops('code.js', 'track("abc123")', { 'a code': 'abc123' });
  stops('files/playground.sqlite', 'SQLite format 3');
  stops('contract.pdf', '%PDF');
  stops('instances/config.php', '<?php');
  assert.deepEqual(problems([['ok.js', Buffer.from('import "@php-wasm/web"; fetch("https://tic.gal/glpi/")')]]), []);
});

test('each version is one commit, without the history', () => {
  commit({ ...release('1.0.0'), 'old.txt': 'Old' }, 'A private message');
  assert.match(send(open, { root }), /1\.0\.0 is in/);
  assert.match(send(open, { root }), /already has 1\.0\.0/);
  commit({ 'work.txt': 'Work' }, 'Not a new version');
  assert.match(send(open, { root }), /already has 1\.0\.0/);
  commit(release('1.1.0-beta.1'), 'A beta');
  assert.match(send(open, { root }), /1\.1\.0-beta\.1 is a pre-release/);
  assert.equal(git(open, 'tag'), 'v1.0.0');
  commit({ ...release('1.1.0'), 'old.txt': null }, 'Another private message');
  send(open, { root });
  assert.equal(git(open, 'log', '--format=%an %s', 'main'), 'TICGAL Version 1.1.0\nTICGAL Version 1.0.0');
  assert.equal(git(open, 'ls-tree', '-r', '--name-only', 'main'), 'package.json\nwork.txt');
  assert.equal(git(open, 'tag'), 'v1.0.0\nv1.1.0');
  assert.doesNotMatch(git(open, 'log', '--all', '--format=%ae %ce %B'), /example\.com|private/);
});

test('it stops, and copies nothing', () => {
  const before = git(open, 'rev-parse', 'main');
  commit({ ...release('1.2.0'), 'data.sqlite': 'x' }, 'With a database');
  assert.throws(() => send(open, { root }), /data\.sqlite/);
  commit({ ...release('1.0.5'), 'data.sqlite': null }, 'An older version');
  assert.throws(() => send(open, { root }), /newer than 1\.0\.5/);
  assert.equal(git(open, 'rev-parse', 'main'), before);
  // A change that somebody made in the public repository.
  const other = path.join(dir, 'other');
  git(dir, 'clone', '-q', open, other);
  fs.writeFileSync(path.join(other, 'fix.txt'), 'Fix');
  git(other, 'add', '--all');
  git(other, 'commit', '-q', '-m', 'A fix');
  git(other, 'push', '-q', 'origin', 'main');
  commit(release('1.3.0'), 'A new version');
  assert.throws(() => send(open, { root }), /changes made after v1\.1\.0/);
  assert.equal(git(open, 'log', '-1', '--format=%s', 'main'), 'A fix');
});
