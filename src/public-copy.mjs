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
 * Copies a version to the public repository: only its files, as one commit with its tag. The history, the pull requests and the
 * people behind them stay here.
 *   node src/public-copy.mjs check                    whether the files can be public
 *   node src/public-copy.mjs send <address or path>   copies this version, if the other repository does not have it
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from './config.mjs';

/** The only kinds of files that are sent. A new kind has to be added here, after thinking whether it can be public. */
const KNOWN = /(^|\/)(LICENSE|\.gitignore|\.gitattributes)$|\.(mjs|js|cjs|php|json|css|html|svg|md|yml|txt|cnf|dist)$/;
const IMAGES = /^src\/web\/[\w.-]+\.(png|woff2)$/;
const PRIVATE_PATHS = /^(instances|dist|docs|\.cache|node_modules)\/|(^|\/)\.env/;

/** The only Markdown files that are sent. A new one stays here until it is added to this list. */
const PUBLIC_MARKDOWN = new Set(['README.md', 'CHANGELOG.md', 'third-party/mysql-on-sqlite/README.md']);

/** What is in this repository and stays here, the copy goes without it: docs/ and the Markdown that is not in the list. */
const onlyHere = (name) => /^docs\//.test(name) || (/\.(md|mdx|markdown)$/i.test(name) && !PUBLIC_MARKDOWN.has(name));

const SECRETS = [
  ['a private key', /-----BEGIN [A-Z ]*PRIVATE KEY/],
  ['a GitHub token', /\b(gh[pousr]_\w{30,}|github_pat_\w{30,})/],
  ['a key of a cloud or a service', /\b(AKIA[A-Z0-9]{16}|AIza[\w-]{35}|xox[abposr]-[\w-]{10,}|sk-[\w-]{20,}|glpat-[\w-]{20,})/],
  ['a password in an address', /\w:\/\/[^\s/:@'"`${}]+:[^\s/@'"`${}]+@/],
  ['a path of somebody\'s computer', /\/(home|Users)\/(?!runner\b)[a-z][\w.-]*\/|[A-Z]:\\+Users\\+\w/],
  ['an e-mail address', /\b(?!git@github\.com)[\w.+-]+@(?!users\.noreply\.github\.com|example\.com)[a-z0-9-]+(\.[a-z0-9-]+)*\.(com|org|net|gal|es|io|eu|fr|pt)\b/i],
];

/** What prevents these files from being public. `files`: [[name, Buffer]]. `forbidden`: texts that must not be in them, such as { name: value }. */
export function problems(files, forbidden = {}) {
  const found = [];
  for (const [name, content] of files) {
    if (PRIVATE_PATHS.test(name)) found.push(`${name}: this folder is not for the public`);
    if (IMAGES.test(name)) continue;
    if (!KNOWN.test(name)) {
      found.push(`${name}: this kind of file is not in the list of src/public-copy.mjs`);
      continue;
    }
    if (content.includes(0)) found.push(`${name}: it is not a text`);
    const text = content.toString('utf8');
    // The lines, and not what they say: the log may be read by others.
    const lineOf = (index) => text.slice(0, index).split('\n').length;
    for (const [what, pattern] of SECRETS) {
      const match = pattern.exec(text);
      if (match) found.push(`${name}:${lineOf(match.index)}: ${what}`);
    }
    for (const [what, value] of Object.entries(forbidden)) {
      if (value && text.includes(value)) found.push(`${name}:${lineOf(text.indexOf(value))}: ${what}`);
    }
  }
  return found;
}

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1e9, stdio: ['ignore', 'pipe', 'inherit'] }).trim();

/** The files of the last commit that can be sent: not what is not in Git, nor what stays here. */
export function committedFiles(root = ROOT) {
  return git(root, 'ls-tree', '-r', '-z', 'HEAD').split('\0').filter(Boolean).map((line) => {
    const [, mode, type, hash, name] = line.match(/^(\d+) (\w+) (\w+)\t([^]+)$/);
    if (type !== 'blob' || mode === '120000') throw new Error(`${name} is not a normal file`);
    return [name, hash];
  }).filter(([name]) => !onlyHere(name)).map(([name, hash]) => [name, execFileSync('git', ['cat-file', 'blob', hash], { cwd: root, maxBuffer: 1e9 })]);
}

function check(root, forbidden) {
  const files = committedFiles(root);
  const found = problems(files, forbidden);
  if (found.length) throw new Error(`Nothing has been copied. These files cannot be public:\n${found.map((one) => `- ${one}`).join('\n')}`);
  return files;
}

/** Copies the version of `root` to the repository `remote`. Resolves to what it has done. */
export function send(remote, { root = ROOT, forbidden } = {}) {
  const files = check(root, forbidden);
  const { version } = JSON.parse(files.find(([name]) => name === 'package.json')[1]);
  if (/^\d+\.\d+\.\d+-[\w.-]+$/.test(version)) return `${version} is a pre-release: it is not copied`;
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`The version of package.json is not like 1.2.3: ${version}`);
  const tag = `v${version}`;
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'public-copy-'));
  try {
    git(copy, 'init', '-q', '-b', 'main');
    git(copy, 'config', 'core.autocrlf', 'false');
    git(copy, 'remote', 'add', 'origin', remote);
    git(copy, 'fetch', '-q', '--tags', 'origin');
    const tags = git(copy, 'tag', '--list', 'v*', '--sort=-v:refname').split('\n').filter(Boolean);
    if (tags.includes(tag)) return `The public repository already has ${version}`;
    const branches = git(copy, 'for-each-ref', '--format=%(refname:short)', 'refs/remotes/origin').split('\n').filter(Boolean);
    if (tags.length) {
      const [last] = tags;
      if (last.localeCompare(tag, 'en', { numeric: true }) > 0) throw new Error(`The public repository has ${last}, which is newer than ${version}`);
      // Somebody may have changed something there: the copy would delete it.
      if (git(copy, 'rev-parse', 'origin/main^{tree}') !== git(copy, 'rev-parse', `${last}^{tree}`)) {
        throw new Error(`The main branch of the public repository has changes made after ${last}. Bring them to this repository, and undo them there, before copying ${version}`);
      }
      git(copy, 'reset', '-q', '--soft', 'origin/main');
    } else if (branches.length) throw new Error('The public repository has files that do not come from here. It has to be empty the first time');
    git(copy, 'read-tree', '--empty');
    for (const [name, content] of files) {
      fs.mkdirSync(path.dirname(path.join(copy, name)), { recursive: true });
      fs.writeFileSync(path.join(copy, name), content);
    }
    // Also the ones that .gitignore names: they are in this repository.
    git(copy, 'add', '--all', '--force');
    const author = ['-c', 'user.name=TICGAL', '-c', 'user.email=ticgal@users.noreply.github.com'];
    git(copy, ...author, 'commit', '-q', '--allow-empty', '-m', `Version ${version}`);
    git(copy, ...author, 'tag', '-a', tag, '-m', `Version ${version}`);
    // Both or none, and never over what others have done.
    git(copy, 'push', '-q', '--atomic', 'origin', 'main', tag);
    return `Version ${version} is in the public repository: ${files.length} files`;
  } finally {
    fs.rmSync(copy, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [action, remote] = process.argv.slice(2);
  const forbidden = { 'the code of Metricool': process.env.METRICOOL };
  try {
    if (action === 'check') console.log(`${check(ROOT, forbidden).length} files can be public`);
    else if (action === 'send' && remote) console.log(send(remote, { forbidden }));
    else throw new Error('Use: node src/public-copy.mjs check, or send <address of the repository>');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
