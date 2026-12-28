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

/**
 * Opens the session of a user without the password, for the user selector of the browser version, where each visitor
 * has a GLPI of their own. The server of `npm start` must not use it: anybody on its network could enter as any user.
 */

$name = $_SERVER['PLAYGROUND_USER'] ?? null;
if ($name === null) {
    // Asked from an address.
    http_response_code(404);
    exit;
}

// GLPI 10 works out its address from this directory, and ends the session when the address changes.
chdir('/glpi');
require_once __DIR__ . '/boot.php';

if (session_status() !== PHP_SESSION_ACTIVE) {
    Session::setPath();
    Session::start();
}
$user = new User();
$auth = new Auth();
if ($name !== '' && $user->getFromDBbyName($name)) {
    $auth->auth_succeded = true;
    $auth->user = $user;
    Session::init($auth);
    // The code of the MFA plugin goes by e-mail, which the browser cannot send: nobody could enter. The login page still asks for it.
    $_SESSION['plugin_mfa'] = ['state' => 'not_required'];
}
// The language of the playground, only in this session: another one that the visitor has saved in GLPI goes first.
// English does not count as saved, because GLPI creates its example users with it.
$language = $_SERVER['PLAYGROUND_LANGUAGE'] ?? '';
$signed = new User();
if (
    isset($CFG_GLPI['languages'][$language]) && $CFG_GLPI['language'] === 'en_GB'
    && $signed->getFromDB((int) Session::getLoginUserID()) && in_array($signed->fields['language'], [null, '', 'en_GB'], true)
) {
    $_SESSION['glpilanguage'] = $language;
    $_SESSION['glpi_dropdowntranslations'] = DropdownTranslation::getAvailableTranslations($language);
    unset($_SESSION['glpimenu']);
}
// Session::init() refuses the users who are disabled or have no profile.
http_response_code($name === '' || $auth->auth_succeded ? 204 : 403);
