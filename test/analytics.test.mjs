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

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setupAnalytics } from '../src/web/analytics.js';

function visit({ storage = new Map(), url = 'https://example.com/demo/?user=glpi&plugin=test#private', hash = 'example', referrer = '', type = 'navigate' } = {}) {
  const banner = { hidden: true };
  const settings = { hidden: true, closest: () => null };
  const accept = {};
  const reject = {};
  const elements = { analytics: banner, 'analytics-accept': accept, 'analytics-reject': reject, 'analytics-title': { focus() {} } };
  const requests = [];
  const page = {
    location: new URL(url),
    document: { referrer, getElementById: (id) => elements[id], querySelectorAll: () => [settings] },
    performance: { getEntriesByType: () => [{ type }] },
    localStorage: { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) },
    addEventListener(name, callback) { this[name] = callback; },
    async fetch(address, options) { requests.push({ url: new URL(address), options }); },
  };
  setupAnalytics(hash, page);
  return { page, banner, settings, accept, reject, requests, storage };
}

test('no visit until acceptance, then only one with no deep link or referrer', () => {
  const { banner, settings, accept, requests, storage } = visit();
  assert.equal(banner.hidden, false);
  assert.equal(requests.length, 0);
  accept.onclick();
  assert.equal(banner.hidden, true);
  settings.onclick();
  assert.equal(banner.hidden, false);
  accept.onclick();
  assert.equal(requests.length, 1);
  const [{ url, options }] = requests;
  assert.equal(url.origin, 'https://tracker.metricool.com');
  assert.deepEqual(Object.fromEntries(url.searchParams), { hash: 'example', u: 'https://example.com/demo/' });
  assert.equal(options.referrerPolicy, 'no-referrer');
  assert.equal(options.credentials, 'omit');
  const returning = visit({ storage });
  assert.equal(returning.banner.hidden, true);
  assert.equal(returning.requests.length, 1);
});

test('rejecting or withdrawing consent stores nothing and asks again next visit', () => {
  const first = visit();
  first.reject.onclick();
  assert.equal(first.banner.hidden, true);
  assert.equal(first.storage.size, 0);
  assert.equal(first.requests.length, 0);
  const next = visit({ storage: first.storage });
  assert.equal(next.banner.hidden, false);
  assert.equal(next.requests.length, 0);
  next.accept.onclick();
  assert.equal(next.requests.length, 1);
  next.settings.onclick();
  next.reject.onclick();
  assert.equal(next.storage.size, 0);
  const returning = visit({ storage: first.storage });
  assert.equal(returning.banner.hidden, false);
  assert.equal(returning.requests.length, 0);
});

test('old refusals are removed and never count as permission', () => {
  const storage = new Map([['glpi-playground-analytics:/demo/', 'reject']]);
  const { banner, requests } = visit({ storage });
  assert.equal(storage.size, 0);
  assert.equal(banner.hidden, false);
  assert.equal(requests.length, 0);
});

test('switching GLPI versions does not prompt twice or grant permission', () => {
  const referrer = 'https://example.com/demo/';
  const url = referrer + '?glpi=latest';
  const switched = visit({ url, referrer });
  assert.equal(switched.banner.hidden, true);
  assert.equal(switched.requests.length, 0);
  assert.equal(switched.storage.size, 0);
  switched.settings.onclick();
  assert.equal(switched.banner.hidden, false);
  assert.equal(visit({ url, referrer, type: 'reload' }).banner.hidden, false);
  assert.equal(visit({ url }).banner.hidden, false);
  assert.equal(visit({ url, referrer: 'https://other.example.com/demo/' }).banner.hidden, false);
});

test('blocked storage, unknown choices and clearing storage all default to asking', () => {
  const blocked = () => { throw new Error('Storage disabled'); };
  for (const storage of [{ get: blocked, set: blocked, delete: blocked }, { get: () => 'unknown', delete() {} }]) {
    const { page, banner, reject, requests } = visit({ storage });
    assert.equal(banner.hidden, false);
    reject.onclick();
    assert.equal(banner.hidden, true);
    page.storage({ key: null, newValue: null });
    assert.equal(banner.hidden, false);
    assert.equal(requests.length, 0);
  }
});

test('no banner or counting without Metricool, on localhost or over HTTP', () => {
  for (const options of [{ hash: '' }, { url: 'https://localhost/' }, { url: 'http://example.com/' }]) {
    const { banner, settings, requests } = visit(options);
    assert.ok(banner.hidden && settings.hidden);
    assert.equal(requests.length, 0);
  }
});
