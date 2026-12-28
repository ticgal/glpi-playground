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
/**
 * Plugins on GitHub that are not in the list yet. They never enter by themselves: this only writes a proposal, for somebody
 * at TICGAL to read their code and add them to approved-plugins.json, as approved or as rejected.
 */

import { compare, offeredVersions } from './versions.mjs';
import { others, readRange } from './plugins.mjs';

const FREE = /^(A?GPL|LGPL|MIT|BSD|0BSD|Apache|MPL|EUPL|ISC|Unlicense)/;
/** The ones of TICGAL and Teclib', which plugins.json already finds. */
const OURS = /^(ticgal|pluginsglpi|glpi-project)\//i;

async function api(address) {
  const token = process.env.GITHUB_TOKEN;
  const response = await fetch(`https://api.github.com/${address}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status} to ${address}`);
  return response.json();
}

/** [{ repository, version, licence, created }]: with a free licence and a public release for the newest GLPI. */
async function findNew() {
  const [newest] = offeredVersions();
  const known = new Set([...others.approved.map(({ repository }) => repository), ...Object.keys(others.rejected)].map((name) => name.toLowerCase()));
  const found = [];
  for (let page = 1; page <= 5; page++) {
    const { items } = await api(`search/repositories?q=${encodeURIComponent('topic:glpi-plugin archived:false')}&per_page=100&page=${page}`);
    found.push(...items);
    if (items.length < 100) break;
  }
  const result = [];
  for (const { full_name: repository, license, created_at: created } of found) {
    if (known.has(repository.toLowerCase()) || OURS.test(repository) || !FREE.test(license?.spdx_id ?? '')) continue;
    const release = (await api(`repos/${repository}/releases?per_page=5`))
      .find(({ draft, prerelease, assets }) => !draft && !prerelease && assets.some(({ name }) => /\.(tar\.bz2|tgz|tar\.gz|zip)$/.test(name)));
    if (!release) continue;
    const setup = await fetch(`https://raw.githubusercontent.com/${repository}/${encodeURIComponent(release.tag_name)}/setup.php`, { signal: AbortSignal.timeout(60_000) });
    const range = setup.ok && readRange(await setup.text());
    if (range && compare(newest, range.min) >= 0 && compare(newest, range.max) < 0) {
      result.push({ repository, version: release.tag_name, licence: license.spdx_id, created: created.slice(0, 10) });
    }
  }
  return result.sort((a, b) => a.repository.localeCompare(b.repository));
}

/** What others write cannot be more than a word in the text. */
const word = (text) => text.replace(/[^\w.+/-]/g, '').slice(0, 100);

/** The text of the proposal, or nothing when there are no new plugins. */
export async function proposal() {
  const found = await findNew();
  if (!found.length) return '';
  return `These plugins say that they work with the newest GLPI, and they are not in the list of the playground. They do not enter by themselves.

To accept one, read its code, and add it to \`approved\` in \`src/approved-plugins.json\`. To stop seeing it here, add it to \`rejected\`, with the reason.

| Plugin | Release | Licence | On GitHub since |
|---|---|---|---|
${found.map(({ repository, version, licence, created }) => `| https://github.com/${word(repository)} | ${word(version)} | ${word(licence)} | ${word(created)} |`).join('\n')}
`;
}
