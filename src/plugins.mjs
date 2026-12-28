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
 * The free plugins for the last major version of GLPI, from GitHub. The ones that TICGAL and Teclib' publish: all with a public
 * release that accepts it. plugins.json has where to look, and the texts of the ones that need better ones than their own.
 * The ones of other vendors: only those that somebody at TICGAL has approved, in approved-plugins.json. Anybody can say on
 * GitHub that something is a GLPI plugin, and these files are served from the site. See new-plugins.mjs.
 */

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ROOT, cacheDir } from './config.mjs';
import { compare, offeredVersions } from './versions.mjs';

const { groups, exclude, details } = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/plugins.json'), 'utf8'));
/** { approved: [{ repository, key, vendor, name, file, texts }], rejected: { repository: reason } } */
export const others = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/approved-plugins.json'), 'utf8'));
const dir = path.join(cacheDir, 'plugins');
const run = promisify(execFile);
const major = (version) => version.split('.')[0];
/** x.y.z, as some plugins say only 11.0. */
const full = (version) => [...version.split('.'), '0', '0'].slice(0, 3).join('.');

/** The version of a tag: v1.2.3, 1.2, or 1.0.2+glpi12 for plugins with a build for each GLPI. */
export const readTag = (tag) => tag.match(/^v?(?<version>\d+\.\d+(?:\.\d+)?)(?<build>\+glpi\d+)?$/)?.groups;

/** The GLPI versions that a plugin accepts: from `min`, and before `max`. */
export function readRange(setup) {
  const find = (word) => setup.match(new RegExp(`(?:${word}_GLPI|GLPI_${word})\\w*['"]\\s*(?:,|=>)\\s*['"]([\\d.]+)`))?.[1]
    ?? setup.match(new RegExp(`['"]glpi['"]\\s*=>\\s*\\[[^\\]]*?['"]${word.toLowerCase()}['"]\\s*=>\\s*['"]([\\d.]+)`))?.[1];
  const [min, max] = [find('MIN'), find('MAX')];
  return min && max ? { min: full(min), max: full(max) } : null;
}

/** 'name' => 'Costs', or 'name' => __('Costs', 'costs') */
const readText = (setup, key) => setup.match(new RegExp(`['"]${key}['"]\\s*=>\\s*(?:_\\w*\\(\\s*)?(?:'((?:\\\\.|[^'\\\\])*)'|"((?:\\\\.|[^"\\\\])*)")`))
  ?.slice(1).find((text) => text !== undefined)?.replace(/\\(.)/g, '$1').replace(/<[^>]*>/g, '').trim();

async function get(url, options = {}) {
  const token = process.env.GITHUB_TOKEN;
  const response = await fetch(url, {
    headers: token && url.startsWith('https://api.github.com/') ? { authorization: `Bearer ${token}` } : {},
    signal: AbortSignal.timeout(60_000),
    ...options,
  });
  if (!response.ok && response.status !== 404) throw new Error(`${url}: HTTP ${response.status}`);
  return response.ok ? response : null;
}

/** Runs `task` for each item, eight at a time. */
async function each(items, task) {
  const results = [];
  const waiting = items.entries();
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (const [i, item] of waiting) results[i] = await task(item);
  }));
  return results;
}

/** The releases of a repository for a major version of GLPI: { key, …, releases: [{ range, url, file }] }, newest first. */
async function readRepository({ repository, group, key = repository.split('/')[1].toLowerCase().replaceAll('-', ''), file, ...approved }, last) {
  // Not the API: without a token, it answers 60 requests an hour.
  const { stdout } = await run('git', ['ls-remote', '--tags', '--refs', `https://github.com/${repository}.git`], { timeout: 30_000 });
  const tags = [...stdout.matchAll(/refs\/tags\/(.+)$/gm)].map(([, tag]) => ({ tag, ...readTag(tag) })).filter(({ version }) => version)
    .sort((a, b) => compare(full(b.version), full(a.version)) || (b.build ?? '').localeCompare(a.build ?? '', 'en', { numeric: true }));
  const plugin = { key, group, ...approved, releases: [] };
  // How the vendor names the files of its releases.
  const names = file ? [file] : ['tar.bz2', 'tgz'].map((extension) => `glpi-${key}-{version}.${extension}`);
  for (const { tag, version, build = '' } of tags) {
    const setup = await (await get(`https://raw.githubusercontent.com/${repository}/${encodeURIComponent(tag)}/setup.php`))?.text();
    const range = setup && readRange(setup);
    if (!range) break; // not a plugin, or from other times
    if (compare(range.max, `${last}.0.0`) <= 0) break; // the rest are for older GLPI
    if (Number(major(range.min)) > Number(last)) continue;
    // Tags without a public file are not releases.
    for (const name of names) {
      const url = `https://github.com/${repository}/releases/download/${encodeURIComponent(tag)}/${name.replace('{version}', `${version}${encodeURIComponent(build)}`)}`;
      if (!await get(url, { method: 'HEAD' })) continue;
      if (!plugin.releases.length) {
        plugin.name ??= readText(setup, 'name') ?? key;
        plugin.author = readText(setup, 'author') ?? '';
        plugin.page = `https://github.com/${repository}`;
      }
      plugin.releases.push({ range, url, file: `${key}-${version}${build.replace('+', '-')}.${name.match(/(tar\.)?\w+$/)[0]}` });
      break;
    }
    if (plugin.releases.some((release) => compare(release.range.min, `${last}.0.0`) <= 0)) break;
  }
  return plugin;
}

/** Every plugin for a major version of GLPI. Asks GitHub once a day. `strict`: asks now, and fails if something cannot be read. */
async function catalogue(last, strict) {
  const cache = path.join(dir, `releases-${last}.json`);
  const age = Date.now() - (fs.statSync(cache, { throwIfNoEntry: false })?.mtimeMs ?? 0);
  const known = fs.existsSync(cache) ? JSON.parse(fs.readFileSync(cache, 'utf8')) : [];
  if (!strict && age < 86_400_000) return known;
  try {
    const repositories = (await Promise.all(groups.map(async ({ name: group, owner, also = [] }) => {
      const list = await (await get(`https://api.github.com/users/${owner}/repos?per_page=100`)).json();
      return list.filter(({ fork, archived }) => !fork && !archived).map(({ full_name: repository }) => ({ repository, group })).concat(also.map((one) => ({ ...one, group })));
    }))).flat().concat(others.approved);
    const found = await each(repositories, (repository) => readRepository(repository, last).catch(async (error) => {
      // Other vendors may remove a plugin: it must not stop the rest.
      const gone = !repository.group && await get(`https://github.com/${repository.repository}`, { method: 'HEAD' }).then((there) => !there, () => false);
      if (strict && !gone) throw error;
      console.warn(`${repository.repository}: ${error.message}`);
      return gone ? null : known.find(({ page }) => page.endsWith(`/${repository.repository}`));
    }));
    const list = found.filter((plugin) => plugin?.releases.length);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(cache, JSON.stringify(list));
    return list;
  } catch (error) {
    if (strict) throw error;
    console.warn(`Cannot ask GitHub for the plugins: ${error.message}`);
    return known;
  }
}

/**
 * [{ key, name, author, page, pages, note, service, group, vendor, texts, files: { '12.0.3': { url, file } } }]. Only the newest release of
 * GLPI has plugins: when there is a new one, the list is of those that support it.
 */
export async function findPlugins(versions, { strict = false } = {}) {
  const [newest] = offeredVersions();
  versions = versions.filter((version) => version === newest);
  if (!versions.length) return [];
  return (await catalogue(major(newest), strict)).filter(({ key }) => !exclude.includes(key)).map(({ releases, ...plugin }) => ({
    ...plugin,
    ...details[plugin.key],
    files: Object.fromEntries(versions.flatMap((version) => {
      const release = releases.find(({ range }) => compare(version, range.min) >= 0 && compare(version, range.max) < 0);
      return release ? [[version, { url: release.url, file: release.file }]] : [];
    })),
  })).filter(({ files }) => Object.keys(files).length)
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
}

/** What tells a file from another one with the same name. */
export const hashOf = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

/** Downloads a release, once. Resolves to its path. */
export async function download({ url, file }) {
  const target = path.join(dir, file);
  if (fs.existsSync(target)) return target;
  const response = await get(url);
  if (!response) throw new Error(`${file} is no longer available`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(`${target}.part`, Buffer.from(await response.arrayBuffer()));
  fs.renameSync(`${target}.part`, target);
  return target;
}

/** The names of the release files that these versions use, to know if the site has the last ones. */
export const releaseFiles = (plugins, versions) => [...new Set(plugins.flatMap(({ files }) => versions.flatMap((version) => files[version]?.file ?? [])))].sort();
