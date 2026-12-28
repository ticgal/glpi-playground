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

/** Unpacks a plugin archive, then installs and enables the plugin. */

$answer = static function (array $data): never {
    while (ob_get_level() > 0) {
        ob_end_clean();
    }
    exit('PLAYGROUND:' . json_encode($data));
};
$fail = static fn(string $message) => $answer(['error' => $message]);

$name = $_SERVER['PLAYGROUND_ARCHIVE_NAME'] ?? '';
// In the same file system as the plugins, as a directory cannot be renamed to another one.
$target = '/glpi/plugins/.upload-' . bin2hex(random_bytes(4));
mkdir($target);
$remove = static function (string $directory): void {
    $iterator = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($directory, FilesystemIterator::SKIP_DOTS),
        RecursiveIteratorIterator::CHILD_FIRST
    );
    foreach ($iterator as $file) {
        $file->isDir() && !$file->isLink() ? rmdir($file->getPathname()) : unlink($file->getPathname());
    }
};
register_shutdown_function(static function () use ($target, $remove): void {
    if (is_dir($target)) {
        $remove($target);
        rmdir($target);
    }
});
if (str_ends_with(strtolower($name), '.zip')) {
    $zip = new ZipArchive();
    if ($zip->open('/tmp/plugin-archive') !== true || !$zip->extractTo($target)) {
        $fail('This ZIP file cannot be read');
    }
    $zip->close();
} else {
    $archive = '/tmp/plugin-' . bin2hex(random_bytes(4)) . (str_ends_with($name, '.tar') ? '.tar' : '.tar.gz');
    rename('/tmp/plugin-archive', $archive);
    try {
        (new PharData($archive))->extractTo($target);
    } catch (Throwable $e) {
        $fail('This archive cannot be read: ' . $e->getMessage());
    }
}
$setup = glob("$target/setup.php") ?: glob("$target/*/setup.php");
if (!$setup) {
    $fail('This archive has no GLPI plugin (setup.php is missing)');
}
// The function names carry the plugin key: archives from GitHub have another directory name.
if (!preg_match('/function\s+plugin_version_(\w+)\s*\(/i', file_get_contents($setup[0]), $match)) {
    $fail('setup.php has no plugin_version_… function');
}
$key = strtolower($match[1]);
$directory = "/glpi/plugins/$key";
if (is_link($directory) || in_array($key, explode(',', $_SERVER['PLAYGROUND_MOUNTED'] ?? ''), true)) {
    // Never replace the source code somebody is working on.
    $fail("The plugin $key already comes from a directory on this computer");
}
if (is_dir($directory)) {
    // Another build of the same plugin: replace its files, keep its data.
    $remove($directory);
    rmdir($directory);
    $remove('/glpi/files/_cache');
}
rename(dirname($setup[0]), $directory);
if (is_dir($target)) {
    // Before GLPI looks for plugins.
    $remove($target);
    rmdir($target);
}

require_once __DIR__ . '/boot.php';
// From here on, what GLPI and the plugin print is not for the toolbar.
ob_start();
// Plugins give their rights to the profile of the user who installs them.
$user = new User();
if ($user->getFromDBbyName('glpi')) {
    $auth = new Auth();
    $auth->auth_succeded = true;
    $auth->user = $user;
    // Temporary: GLPI 12 only records sessions that come from a web request.
    Session::init($auth, true);
}
$_SESSION['glpicronuserrunning'] = 'playground';
Session::loadLanguage('en_GB');

$plugin = new Plugin();
$plugin->checkPluginState($key);
if (!$plugin->getFromDBbyDir($key)) {
    $fail("GLPI does not recognize the plugin $key");
}
try {
    $plugin->install($plugin->getID());
    $plugin->getFromDB($plugin->getID());
    if ((int) $plugin->fields['state'] === Plugin::NOTACTIVATED) {
        $plugin->activate($plugin->getID());
        $plugin->getFromDB($plugin->getID());
    }
} catch (Throwable $e) {
    $fail("The plugin $key failed: " . strip_tags($e->getMessage()) . ' (' . basename($e->getFile()) . ':' . $e->getLine() . ')');
}
$output = (string) ob_get_contents();
$status = match ((int) $plugin->fields['state']) {
    Plugin::ACTIVATED      => 'is installed and enabled',
    Plugin::TOBECONFIGURED => 'is installed, but it has to be configured in Setup > Plugins before enabling it',
    default                => null,
};
if ($status === null) {
    $messages = array_merge(...array_values($_SESSION['MESSAGE_AFTER_REDIRECT'] ?? []) ?: [[]]);
    $text = html_entity_decode(strip_tags(implode(' ', $messages) . ' ' . $output), ENT_QUOTES | ENT_HTML5);
    $fail(trim(preg_replace('/\s+/u', ' ', $text)) ?: "The plugin $key could not be enabled");
}
$answer(['name' => $plugin->fields['name'], 'version' => $plugin->fields['version'], 'status' => $status, 'enabled' => (int) $plugin->fields['state'] === Plugin::ACTIVATED]);
