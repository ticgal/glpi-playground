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

import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const PHP_VERSION = '8.4';
// Every release is offered from this one, and only the last GLPI 10. GLPI 10 runs here from 10.0.19, the first one for this PHP.
export const OLDEST_GLPI = '11.0.0';
// Used when GitHub cannot be reached.
export const KNOWN_GLPI = ['12.0.3', '11.0.14', '10.0.28'];

export const glpiUrl = (v) => `https://github.com/glpi-project/glpi/releases/download/${v}/glpi-${v}.tgz`;
export const driverDir = path.join(ROOT, 'third-party/mysql-on-sqlite');

export const cacheDir = path.join(ROOT, '.cache');
export const instanceDir = (v) => path.join(ROOT, 'instances', v);
export const siteDir = path.join(ROOT, 'dist');
