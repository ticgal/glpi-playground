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

import bz2 from 'bz2';

/**
 * Installs and enables a plugin from its release file. Shared by Node.js and the browser.
 * `mounted`: keys of the plugins that come from a directory of the user, which must not be replaced.
 */
export async function installArchive(php, name, archive, mounted = []) {
  if (String.fromCharCode(...archive.subarray(0, 3)) === 'BZh') {
    // The usual format of GLPI plugins. This PHP has no bz2 extension.
    archive = bz2.decompress(archive);
    name = 'plugin.tar';
  }
  php.writeFile('/tmp/plugin-archive', archive);
  const result = await php.run({
    scriptPath: '/glpi/playground/install-plugin.php',
    $_SERVER: { PLAYGROUND_ARCHIVE_NAME: name, PLAYGROUND_MOUNTED: mounted.join(',') },
  }).catch((error) => {
    // PHP ended with an error code: its answer has the reason.
    if (error.response) return error.response;
    throw error;
  });
  const answer = result.text.match(/^PLAYGROUND:(\{.*\})$/m)?.[1];
  if (!answer) {
    // A whole error page of GLPI, or nothing: for the console, not for the toolbar.
    console.error(result.errors, result.text);
    throw new Error('GLPI stopped with an error while installing the plugin. The details are in the console.');
  }
  const plugin = JSON.parse(answer);
  if (plugin.error) throw new Error(plugin.error.length > 300 ? `${plugin.error.slice(0, 300)}…` : plugin.error);
  return plugin;
}
