<?php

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

/** Creates the keys that GLPI makes when it is installed. The browser version comes without them, as everybody would have the same. */

$config = dirname(__DIR__) . '/config';

if (!file_exists("$config/glpicrypt.key")) {
    file_put_contents("$config/glpicrypt.key", random_bytes(32));
}

// GLPI 10 has no OAuth server.
if (is_file(dirname(__DIR__) . '/src/Glpi/OAuth/Server.php') && !file_exists("$config/oauth.pem")) {
    $key = openssl_pkey_new(['digest_alg' => 'sha512', 'private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);
    openssl_pkey_export_to_file($key, "$config/oauth.pem");
    file_put_contents("$config/oauth.pub", openssl_pkey_get_details($key)['key']);
    // GLPI refuses keys that other users of the server can read.
    chmod("$config/oauth.pem", 0660);
    chmod("$config/oauth.pub", 0660);
}
