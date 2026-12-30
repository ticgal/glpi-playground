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

/** Which versions the published site should have now. The site says what it has in versions.json. */

import { findPlugins, releaseFiles } from './plugins.mjs';
import { compare, isBeta, siteVersions } from './versions.mjs';

/** A version that leaves the list stays this long, for the browsers that have data in it. */
const DAYS = 30;
const addDays = (day, days) => new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);

/**
 * `published` and the result: { versions: ['12.0.3', …], leaving: { '12.0.2': 'last day' } }. `published` is null the first time.
 * `plugins`: the plugin files that the site should have, if they are known.
 * `failedBeta`: the beta that has failed its test, which leaves at once.
 * The result also has `added`, the stable versions that are new in the site, `beta`, and `changed`.
 */
export function plan(published, versions, today, plugins = published?.plugins ?? [], failedBeta = undefined) {
  versions = versions.filter((version) => version !== failedBeta);
  const beta = versions.find(isBeta);
  const stable = versions.filter((version) => !isBeta(version));
  if (!published) return { versions, leaving: {}, added: stable, ...(beta && { beta }), ...(failedBeta && { failedBeta }), changed: true };
  const newest = published.versions.find((version) => !isBeta(version));
  if (compare(stable[0], newest) < 0) throw new Error(`The site has GLPI ${newest}, and the last release found is ${stable[0]}: the list of releases is not complete`);
  const leaving = {};
  const gone = (version) => !versions.includes(version) && version !== failedBeta;
  for (const [version, last] of Object.entries(published.leaving)) {
    if (gone(version) && last >= today) leaving[version] = last;
  }
  for (const version of published.versions) {
    if (gone(version)) leaving[version] = addDays(today, DAYS);
  }
  const present = [...published.versions, ...Object.keys(published.leaving)];
  const same = (a, b) => [...a].sort().join() === [...b].sort().join();
  // A beta that failed is not a change every day: it gets another chance with the next change.
  const expected = versions.filter((version) => version !== published.failedBeta);
  return {
    versions,
    leaving,
    ...(beta && { beta }),
    ...(failedBeta && { failedBeta }),
    added: stable.filter((version) => !present.includes(version)),
    changed: !same(expected, published.versions) || !same(Object.keys(leaving), Object.keys(published.leaving))
      || !same(plugins, published.plugins ?? []),
  };
}

/** The versions.json of the site at this address, or null if there is no site yet. */
export async function readPublished(address) {
  const url = new URL('versions.json', address.endsWith('/') ? address : `${address}/`);
  const response = await fetch(url, { cache: 'no-store' }).catch((error) => {
    throw new Error(`Cannot read ${url}: ${error.cause?.message || error.message}`);
  });
  if (!response.ok && response.status !== 404) throw new Error(`Cannot read ${url} (HTTP ${response.status})`);
  return response.ok ? response.json() : null;
}

/**
 * The plan for the site at this address. Fails when its list or the releases cannot be read: guessing would remove versions.
 * `glpiChanged`: something changes in the versions of GLPI, and not only in the plugins.
 */
export async function planFor(address, { withoutBeta = false } = {}) {
  const published = await readPublished(address);
  const versions = siteVersions({ strict: true });
  const plugins = await findPlugins(versions, { strict: true }).then((found) => releaseFiles(found, versions)).catch((error) => {
    console.warn(`The plugins are not compared this time. ${error.message}`);
  });
  const planWith = (files) => plan(published, versions, new Date().toISOString().slice(0, 10), files, withoutBeta ? versions.find(isBeta) : undefined);
  return { ...planWith(plugins), glpiChanged: planWith(undefined).changed };
}
