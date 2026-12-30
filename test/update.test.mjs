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
import { knownResult } from '../src/check-plugins.mjs';
import { readRange, readTag } from '../src/plugins.mjs';
import { plan } from '../src/update.mjs';
import { compare, currentBeta, isSupported, recentVersions } from '../src/versions.mjs';

const today = '2027-01-10';
const site = { versions: ['12.0.3', '12.0.2', '12.0.1', '11.0.14', '10.0.28'], leaving: {} };

test('the first time everything is new', () => {
  assert.deepEqual(plan(null, ['12.0.3'], today), { versions: ['12.0.3'], leaving: {}, added: ['12.0.3'], changed: true });
});

test('nothing changes without a release', () => {
  assert.equal(plan(site, site.versions, today).changed, false);
});

test('the version that leaves the list stays 30 days', () => {
  const next = ['12.0.4', '12.0.3', '12.0.1', '11.0.14', '10.0.28'];
  const first = plan(site, next, today);
  assert.deepEqual(first, { versions: next, leaving: { '12.0.2': '2027-02-09' }, added: ['12.0.4'], changed: true });
  assert.equal(plan(first, next, '2027-02-09').changed, false);
  assert.deepEqual(plan(first, next, '2027-02-10'), { versions: next, leaving: {}, added: [], changed: true });
});

test('a version that is back is not leaving, and is not new', () => {
  const { leaving, added } = plan({ versions: ['12.0.3'], leaving: { '12.0.2': '2027-02-09' } }, ['12.0.3', '12.0.2'], today);
  assert.deepEqual([leaving, added], [{}, []]);
});

test('a version that is leaving keeps the last day that people have seen', () => {
  const published = { versions: ['12.0.3'], leaving: { '12.0.1': '2027-01-27', '11.0.13': '2027-01-27', '11.0.1': '2027-01-27' } };
  assert.deepEqual(plan(published, ['12.0.3'], '2027-01-27').leaving, published.leaving);
  assert.deepEqual(plan(published, ['12.0.3'], '2027-01-28').leaving, {});
});

test('an incomplete list of releases does not remove versions', () => {
  assert.throws(() => plan(site, ['11.0.14', '10.0.28'], today), /not complete/);
});

test('a new release of a plugin updates the site', () => {
  const published = { ...site, plugins: ['costs-5.0.0.tar.bz2'] };
  assert.equal(plan(published, site.versions, today, ['costs-5.0.0.tar.bz2']).changed, false);
  assert.equal(plan(published, site.versions, today, ['costs-5.0.1.tar.bz2']).changed, true);
  assert.equal(plan(published, site.versions, today, undefined).changed, false);
});

test('the GLPI versions that a plugin accepts', () => {
  assert.deepEqual(readRange("define('PLUGIN_COSTS_MIN_GLPI', '12.0.0');\ndefine('PLUGIN_COSTS_MAX_GLPI', '12.1.0');"), { min: '12.0.0', max: '12.1.0' });
  assert.deepEqual(readRange("'requirements' => ['glpi' => ['min' => '11.0.9', 'max' => '12.0.99'], 'php' => ['min' => '8.3']]"), { min: '11.0.9', max: '12.0.99' });
  assert.deepEqual(readRange("'PLUGIN_GLPI_INVENTORY_GLPI_MIN_VERSION' => '12.0.0', // Minimal\n'PLUGIN_GLPI_INVENTORY_GLPI_MAX_VERSION' => '12.0.99',"), { min: '12.0.0', max: '12.0.99' });
  assert.equal(readRange('<?php'), null);
});

test('the versions of the tags', () => {
  assert.deepEqual({ ...readTag('v1.2.3') }, { version: '1.2.3', build: undefined });
  assert.deepEqual({ ...readTag('1.0.2+glpi12') }, { version: '1.0.2', build: '+glpi12' });
  assert.equal(readTag('3.0.0-beta1'), undefined);
});

test('the tags with two numbers', () => {
  assert.deepEqual({ ...readTag('v1.0') }, { version: '1.0', build: undefined });
});

const releases = ['12.0.3', '12.0.2', '12.0.1', '12.0.0', '11.0.14', '11.0.13', '11.0.12', '11.0.1', '11.0.0', '10.0.28', '10.0.27', '10.0.1'];

test('two releases of the newest major, the last release and x.0.0 of the one before, and the last release of the one before them', () => {
  assert.deepEqual(recentVersions(releases), ['12.0.3', '12.0.2', '12.0.0', '11.0.14', '11.0.0', '10.0.28']);
  assert.deepEqual(releases.filter((version) => !isSupported(version, releases)), ['10.0.28', '10.0.27', '10.0.1']);
});

test('the first release of a new major ends the support of another one, and the oldest leaves', () => {
  const later = ['13.0.0', ...releases];
  assert.deepEqual(recentVersions(later), ['13.0.0', '12.0.3', '12.0.0', '11.0.14']);
  assert.equal(isSupported('11.0.14', later), false);
  assert.equal(isSupported('12.0.3', later), true);
});

test('the order of the betas', () => {
  const sorted = ['12.0.3', '13.0.0-beta', '13.0.0-beta2', '13.0.0-beta10', '13.0.0-rc1', '13.0.0', '13.0.1'];
  assert.deepEqual([...sorted].reverse().sort(compare), sorted);
});

test('only the last beta, and only without a stable release of its major', () => {
  assert.equal(currentBeta(releases), undefined);
  assert.equal(currentBeta(['12.0.3', '12.0.0', '12.0.0-rc3', '11.0.14']), undefined);
  assert.equal(currentBeta(['13.0.0-beta2', '13.0.0-beta1', ...releases]), '13.0.0-beta2');
  assert.equal(currentBeta(['13.0.0', '13.0.0-rc1', '13.0.0-beta2', ...releases]), undefined);
  assert.equal(isSupported('13.0.0-beta2', releases), true);
  assert.equal(isSupported('11.0.14', releases), true);
});

test('a new beta replaces the one before, which stays 30 days for those with data', () => {
  const published = { ...site, versions: ['13.0.0-beta1', ...site.versions] };
  const next = plan(published, ['13.0.0-beta2', ...site.versions], today);
  assert.equal(next.beta, '13.0.0-beta2');
  assert.deepEqual(next.added, []);
  assert.ok(next.leaving['13.0.0-beta1']);
  assert.equal(next.changed, true);
  assert.equal(plan(published, published.versions, today).changed, false);
});

test('a beta that fails stays out, and it is not a change every day', () => {
  const versions = ['13.0.0-beta1', ...site.versions];
  const next = plan({ ...site, versions }, versions, today, [], '13.0.0-beta1');
  assert.deepEqual(next.versions, site.versions);
  assert.equal(next.leaving['13.0.0-beta1'], undefined);
  const published = { ...site, failedBeta: '13.0.0-beta1' };
  assert.equal(plan(published, versions, today).changed, false);
  assert.equal(plan(published, ['13.0.0-beta2', ...site.versions], today).changed, true);
});

test('a plugin is tested again only when its file, the GLPI or what runs it change', () => {
  const now = { glpi: '12.0.3', engine: 'e' };
  const before = { ...now, passed: { 'costs-5.0.0.tar.bz2': 'a' }, failed: { 'tag-1.0.0.tar.bz2': 'b' } };
  assert.equal(knownResult(before, now, 'costs-5.0.0.tar.bz2', 'a'), 'passed');
  assert.equal(knownResult(before, now, 'tag-1.0.0.tar.bz2', 'b'), 'failed');
  assert.equal(knownResult(before, now, 'costs-5.0.1.tar.bz2', 'c'), undefined);
  assert.equal(knownResult(before, now, 'costs-5.0.0.tar.bz2', 'other'), undefined);
  assert.equal(knownResult(before, { ...now, glpi: '12.0.4' }, 'costs-5.0.0.tar.bz2', 'a'), undefined);
  assert.equal(knownResult(before, { ...now, engine: 'other' }, 'costs-5.0.0.tar.bz2', 'a'), undefined);
  assert.equal(knownResult(undefined, now, 'costs-5.0.0.tar.bz2', 'a'), undefined);
});
