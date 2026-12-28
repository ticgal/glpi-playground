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

/** Only an explicit opt-in survives a visit. */
export function setupAnalytics(hash, page = window) {
  const { location, document } = page;
  if (!hash || location.protocol !== 'https:' || location.hostname === 'localhost') return;

  const key = `glpi-playground-analytics:${location.pathname}`;
  const banner = document.getElementById('analytics');
  const accept = document.getElementById('analytics-accept');
  const reject = document.getElementById('analytics-reject');
  let counted = false;

  function display(choice) {
    banner.hidden = choice === 'accept' || choice === 'reject';
    accept.ariaPressed = String(choice === 'accept');
    reject.ariaPressed = String(choice === 'reject');
  }

  function countVisit() {
    if (counted) return;
    counted = true;
    // Exclude deep-link parameters, fragments and the referring page.
    const visit = new URLSearchParams({ hash, u: location.origin + location.pathname });
    page.fetch(`https://tracker.metricool.com/c3po.jpg?${visit}`, {
      mode: 'no-cors', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', keepalive: true,
    }).catch(() => {}); // A blocked tracker must never interrupt GLPI.
  }

  function choose(choice) {
    try {
      if (choice === 'accept') page.localStorage.setItem(key, choice);
      else page.localStorage.removeItem(key);
    } catch {
      // Storage is unavailable. The choice lasts for this page only.
    }
    display(choice);
    if (choice === 'accept') countVisit();
  }

  accept.onclick = () => choose('accept');
  reject.onclick = () => choose('reject');
  for (const button of document.querySelectorAll('.analytics-settings')) {
    button.hidden = false;
    button.onclick = () => {
      button.closest('dialog')?.close();
      banner.hidden = false;
      document.getElementById('analytics-title').focus();
    };
  }
  page.addEventListener('storage', (event) => {
    if (event.key === key) display(event.newValue === 'accept' ? 'accept' : 'reject');
    if (event.key === null) display(null);
  });

  let saved;
  try {
    saved = page.localStorage.getItem(key);
    // Older builds also stored refusals.
    if (saved === 'reject') page.localStorage.removeItem(key);
  } catch {
    // Ask before counting even if the browser blocks storage.
  }
  if (saved === 'accept') {
    display('accept');
    countVisit();
    return;
  }

  // Choosing a version loads a new document within the same visit. Avoid asking
  // twice without writing a refusal to storage or adding it to the URL.
  const from = document.referrer && new URL(document.referrer);
  const switching = from && from.origin === location.origin && from.pathname === location.pathname
    && new URLSearchParams(location.search).has('glpi')
    && page.performance.getEntriesByType('navigation')[0]?.type === 'navigate';
  display(null);
  banner.hidden = Boolean(switching);
}
