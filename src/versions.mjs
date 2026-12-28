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
import { execFileSync } from 'node:child_process';
import { KNOWN_GLPI, OLDEST_GLPI, cacheDir } from './config.mjs';

export const compare = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split('-')[0].split('.').map(Number));
  // 13.0.0-beta2, 13.0.0-rc1, and then 13.0.0.
  const [before, after] = [a, b].map((v) => v.split('-')[1] ?? 'stable');
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || before.localeCompare(after, 'en', { numeric: true });
};

/** Betas and release candidates: 13.0.0-beta2, 13.0.0-rc1. */
export const isBeta = (version) => version.includes('-');

/** GLPI releases, with the betas and release candidates, newest first. Asks GitHub once a day. `strict`: asks now, and fails if there is no answer. */
function releases(strict = false) {
  const cache = path.join(cacheDir, 'releases.json');
  const age = Date.now() - (fs.statSync(cache, { throwIfNoEntry: false })?.mtimeMs ?? 0);
  if (!strict && age < 86_400_000) return JSON.parse(fs.readFileSync(cache, 'utf8'));
  try {
    const tags = execFileSync('git', ['ls-remote', '--tags', '--refs', 'https://github.com/glpi-project/glpi.git'], {
      encoding: 'utf8', timeout: 20_000, stdio: ['ignore', 'pipe', 'ignore'],
    });
    const list = [...tags.matchAll(/refs\/tags\/(\d+\.\d+\.\d+(?:-(?:beta|rc)\d*)?)$/gm)].map(([, tag]) => tag).sort(compare).reverse();
    if (list.length === 0) throw new Error('No releases found');
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(cache, JSON.stringify(list));
    return list;
  } catch (error) {
    if (strict) throw new Error(`Cannot ask GitHub for the GLPI releases: ${error.message}`);
    console.warn('Cannot ask GitHub for the GLPI releases: using the last ones known.');
    return fs.existsSync(cache) ? JSON.parse(fs.readFileSync(cache, 'utf8')) : KNOWN_GLPI;
  }
}

/** Every stable release the playground offers, newest first: all of them from GLPI 11, and the last GLPI 10. */
export function offeredVersions({ strict = false } = {}) {
  const list = releases(strict).filter((version) => !isBeta(version));
  const last10 = list.find((version) => version.startsWith('10.'));
  return list.filter((version) => compare(version, OLDEST_GLPI) >= 0 || version === last10);
}

const major = (version) => version.split('.')[0];

/** GLPI supports the last two majors. The rest have reached the end of their support, which happens with the first stable release of another one. */
export const isSupported = (version, offered = offeredVersions()) => isBeta(version) || [...new Set(offered.map(major))].slice(0, 2).includes(major(version));

/**
 * What the browser version includes by default, newest first: the last two releases of the newest major, the last release and x.0.0
 * of the one before it, and only the last release of the one before them.
 */
export function recentVersions(offered = offeredVersions()) {
  const majors = Map.groupBy(offered, major);
  return [...majors.values()].slice(0, 3).flatMap((versions, age) => versions.filter((version, i) => i === 0 || (age === 0 && i === 1) || (age < 2 && version.endsWith('.0.0'))));
}

/** The last beta or release candidate of a major without a stable release, if there is one. */
export function currentBeta(list = releases()) {
  const newest = list.find((version) => !isBeta(version));
  return list.find((version) => isBeta(version) && Number(major(version)) > Number(major(newest)));
}

/** What a site has, newest first: the last beta, and the recent versions. */
export function siteVersions({ strict = false } = {}) {
  const recent = recentVersions(offeredVersions({ strict }));
  const beta = currentBeta();
  return beta ? [beta, ...recent] : recent;
}

/** What to say when a site does not have every version that it should, or nothing. */
export function missingVersions(versions) {
  const all = recentVersions();
  const missing = all.filter((version) => !versions.includes(version));
  return missing.length ? `This site does not have GLPI ${missing.join(', ')}. For the ${all.length} versions, run "npm run web" without --glpi.` : undefined;
}

/** `latest` is the last stable release, `previous` the last one of the major version before it, and `beta` the last beta. */
export function resolveVersion(name) {
  if (/^\d+\.\d+\.\d+/.test(name)) return name;
  const list = offeredVersions();
  if (name === 'latest') return list[0];
  if (name === 'previous') return list.find((version) => Number(major(version)) < Number(major(list[0])));
  if (name === 'beta') {
    const beta = currentBeta();
    if (!beta) throw new Error('GLPI has no beta now');
    return beta;
  }
  throw new Error(`Unknown GLPI version: ${name}. Use latest, previous, beta, or a number like ${list[0]}`);
}
