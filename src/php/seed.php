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

/** Small demo data set, created through GLPI's own classes so that business rules and history apply. */

require_once __DIR__ . '/boot.php';

$auth = new Auth();
if (!$auth->login('glpi', 'glpi', true)) {
    exit('Cannot log in');
}

// Dashboards show this data, instead of GLPI's fake figures.
Config::setConfigurationValues('core', ['is_demo_dashboards' => 0]);

$add = static function (string $class, array $input): int {
    $id = (new $class())->add($input + ['entities_id' => 0]);
    if (!$id) {
        exit("Cannot create $class: " . json_encode($input) . json_encode($_SESSION['MESSAGE_AFTER_REDIRECT'] ?? []));
    }
    return (int) $id;
};

$location = $add('Location', ['name' => 'Headquarters']);
$state = $add('State', ['name' => 'In use', 'is_visible_computer' => 1, 'is_visible_monitor' => 1]);
$manufacturer = $add('Manufacturer', ['name' => 'Acme']);
$category = $add('ITILCategory', ['name' => 'Hardware', 'is_incident' => 1, 'is_request' => 1]);

$computers = [];
foreach (['LAPTOP-001', 'LAPTOP-002', 'DESKTOP-001', 'SRV-FILES', 'SRV-MAIL'] as $i => $name) {
    $computers[] = $add('Computer', [
        'name'             => $name,
        'serial'           => sprintf('SN%05d', 1000 + $i),
        'locations_id'     => $location,
        'states_id'        => $state,
        'manufacturers_id' => $manufacturer,
    ]);
}
foreach (['MON-001', 'MON-002'] as $name) {
    $add('Monitor', ['name' => $name, 'locations_id' => $location, 'states_id' => $state]);
}

$requester = User::getIdByName('post-only');
$technician = User::getIdByName('tech');
foreach (
    [
        ['The printer on the second floor is jammed', 'Paper gets stuck in tray 2.', 3],
        ['Cannot connect to the VPN', 'Error 809 since this morning.', 4],
        ['New laptop for a new colleague', 'Starting next Monday.', 2],
        ['File server is slow', 'Opening a document takes a minute.', 5],
    ] as $i => [$title, $content, $urgency]
) {
    $ticket = $add('Ticket', [
        'name'                => $title,
        'content'             => "<p>$content</p>",
        'urgency'             => $urgency,
        'impact'              => 3,
        'type'                => $i === 2 ? Ticket::DEMAND_TYPE : Ticket::INCIDENT_TYPE,
        'itilcategories_id'   => $category,
        '_users_id_requester' => $requester,
        '_users_id_assign'    => $i % 2 ? $technician : 0,
        'items_id'            => $i === 3 ? ['Computer' => [$computers[3]]] : [],
    ]);
    if ($i === 1) {
        $add('ITILFollowup', ['itemtype' => 'Ticket', 'items_id' => $ticket, 'content' => '<p>Looking into it.</p>']);
    }
}

$add('KnowbaseItem', [
    'name'   => 'How to connect to the VPN',
    'answer' => '<p>Open the VPN client, choose <strong>Office</strong> and sign in.</p>',
    'is_faq' => 1,
]);

echo 'SEEDED';
