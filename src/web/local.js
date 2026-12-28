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

/* The toolbar of `npm start`: GLPI runs in Node.js, and the server changes its version. */
import { pluginsWindow, showBar } from './bar.js';
import { t, translate } from './texts.js';
import { fillVersions } from './version-list.js';

const $ = (id) => document.getElementById(id);
const getState = async () => (await fetch('/_playground/state')).json();

function notify(text, isError = false) {
  $('notice').textContent = translate(text);
  $('notice').classList.toggle('error', isError);
  if (isError) showBar();
}

/** Shows how the change goes. The GLPI in use keeps working until the new one is ready. */
async function follow(version) {
  $('version').disabled = true;
  $('version').value = version;
  for (;;) {
    const state = await getState();
    if (!state.switching) {
      if (state.version !== current) {
        location.reload();
        return;
      }
      $('version').value = current;
      $('version').disabled = false;
      notify(state.error ?? '', Boolean(state.error));
      return;
    }
    notify(`GLPI ${state.switching.version}: ${state.switching.step}`);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

const lost = () => notify(t('notice.lost'), true);

const { version: current, versions, switching } = await getState();
document.title = `GLPI ${current} - GLPI Playground`;
fillVersions($('version'), versions, current);
$('version').disabled = false;
$('plugin').disabled = false;
document.querySelector('main').append(Object.assign(document.createElement('iframe'), { id: 'glpi', title: 'GLPI', src: '/' }));

$('version').onchange = async () => {
  const version = $('version').value;
  try {
    const response = await fetch('/_playground/version', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ version }),
    });
    if (!response.ok) throw new Error(await response.text());
  } catch (error) {
    $('version').value = current;
    if (error instanceof TypeError) lost();
    else notify(error.message, true);
    return;
  }
  follow(version).catch(lost);
};
/** `getFile` resolves to the release file, or to nothing. */
async function install(name, getFile) {
  $('plugin').disabled = true;
  notify(t('notice.installing', { name }));
  document.body.classList.add('busy');
  try {
    const file = await getFile();
    const response = await fetch(`/_playground/plugin?${new URLSearchParams({ name: file.name })}`, {
      method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file,
    });
    if (!response.ok) throw new Error(await response.text());
    const { name, version, enabled } = await response.json();
    notify(t(enabled ? 'notice.installed' : 'notice.configure', { name, version }));
    $('glpi').contentWindow.location.reload();
  } catch (error) {
    if (error instanceof TypeError) lost();
    else notify(error.message, true);
  } finally {
    document.body.classList.remove('busy');
    $('plugin').disabled = false;
  }
}
$('file').onchange = () => {
  const [file] = $('file').files;
  $('file').value = '';
  if (file) install(file.name, async () => file);
};
// The first time, the server asks GitHub: the bar does not wait for it.
const ours = fetch('/_playground/plugins').then((response) => (response.ok ? response.json() : [])).catch(() => []);
$('plugin').onclick = pluginsWindow({
  plugins: ours,
  version: current,
  newest: versions.find((version) => !version.includes('-')),
  install: ({ key, name }) => install(name, async () => {
    const response = await fetch(`/_playground/plugin-file?${new URLSearchParams({ key })}`);
    if (!response.ok) throw new Error(await response.text());
    return new File([await response.blob()], response.headers.get('x-file-name'));
  }),
  choose: () => $('file').click(),
});
// Another tab may have changed the version.
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || $('version').disabled) return;
  const state = await getState().catch(() => null);
  if (state && state.version !== current) location.reload();
});
if (switching) follow(switching.version).catch(lost);
