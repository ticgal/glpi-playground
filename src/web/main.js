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

import { copies, copySaved, duplicate, forget, forgetAll, list, readDownload, replace, saved as savedFiles } from './storage.js';
import { pluginsWindow, showBar } from './bar.js';
import { setupAnalytics } from './analytics.js';
import { LANGUAGES, language, onLanguage, showClock, showDay, showMoment, showSize, t, translate } from './texts.js';
import { fillVersions } from './version-list.js';
import { unzip, zip } from './zip.js';

const $ = (id) => document.getElementById(id);
const base = new URL('./', location.href.split(/[?#]/)[0]);
const params = new URLSearchParams(location.search);

/** ?glpi=latest, ?glpi=previous, ?glpi=beta, ?glpi=11 or ?glpi=11.0.14. Without it, the person chooses, and nothing starts before that. */
const versions = __VERSIONS__;
const major = (v) => v.version.split('.')[0];
/** The versions of the list. Those with `until`, their last day, are only for the browsers that have data in them. */
const offered = versions.filter(({ until, beta }) => !until && !beta);
const [saved = [], made = []] = await Promise.all([list(), copies()]).catch(() => []);
const withData = [...saved, ...made].map((one) => one.version);
const available = versions.filter((v) => !v.until || withData.includes(v.version));
const asked = params.get('glpi');
const { version, packSize, until, beta } = available.find((v) => v.version === asked)
  ?? (asked === 'previous' ? offered.find((v) => major(v) !== major(offered[0])) : undefined)
  ?? offered.find((v) => major(v) === asked)
  ?? versions.find((v) => v.beta && !v.until && (asked === 'beta' || major(v) === asked))
  // The links that show a plugin have chosen: the list is only in the newest version.
  ?? (asked === 'latest' || params.get('plugin') ? offered[0] : {});
/** The plugins of the list that have a release for this version. */
const plugins = __PLUGINS__.filter(({ files }) => files[version]);

let lastSaved;
function showLastSaved() {
  if (lastSaved) $('data').title = t('bar.dataSaved', { time: showClock(lastSaved) });
}

/** Worker calls as promises. */
const worker = version && new Worker(new URL('app/worker.js', base), { type: 'module' });
const pending = new Map();
let lastId = 0;
const call = (method, args) => new Promise((resolve, reject) => {
  pending.set(++lastId, { resolve, reject });
  worker.postMessage({ id: lastId, method, params: args });
});
if (worker) worker.onmessage = ({ data }) => {
  if (data.progress !== undefined) {
    $('bar').value = data.progress;
    $('step').textContent = `${translate(data.text)}…`;
    return;
  }
  if (data.saved) {
    showSaving(data.saved.error);
    if (data.saved.error) notify(data.saved.error, true);
    else {
      lastSaved = data.saved.time;
      showLastSaved();
    }
    return;
  }
  const { resolve, reject } = pending.get(data.id);
  pending.delete(data.id);
  if (data.error !== undefined) reject(new Error(data.error));
  else resolve(data.result);
};
if (worker) worker.onerror = (event) => fail(new Error(event.message || t('error.worker')));

function fail(error) {
  $('splash').hidden = false;
  $('bar').hidden = true;
  $('step').textContent = translate(error.message);
  $('retry').hidden = false;
}

function notify(text, isError = false) {
  $('notice').textContent = translate(text);
  $('notice').classList.toggle('error', isError);
  if (isError) showBar();
}

/**
 * Asks in a window of the playground. `yes` and `other` are the texts of the buttons. Resolves to 'yes', 'other', or ''
 * if the person cancels. With `name`, it asks for a name, and resolves to it.
 */
function ask(title, text, yes, { other, name } = {}) {
  const dialog = $('question');
  $('question-title').textContent = title;
  $('question-text').textContent = text;
  $('question-yes').textContent = yes;
  $('question-other').textContent = other ?? '';
  $('question-other').hidden = !other;
  $('question-field').hidden = name === undefined;
  $('question-name').required = name !== undefined;
  $('question-name').value = name ?? '';
  dialog.returnValue = '';
  const working = !$('saved-data-working').hidden;
  $('saved-data-working').hidden = true;
  dialog.showModal();
  if (name === undefined) $('question-cancel').focus();
  else $('question-name').select();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => {
      $('saved-data-working').hidden = !working;
      resolve(dialog.returnValue === 'yes' && name !== undefined ? $('question-name').value.trim() : dialog.returnValue);
    }, { once: true });
  });
}
$('question-cancel').onclick = () => $('question').close('');

/** Warns in the bar while changes are not saved, and says why. */
function showSaving(problem) {
  $('unsaved').hidden = !problem;
  $('unsaved').title = translate(problem ?? '');
  if (problem) showBar();
}

/** Holds a lock until the tab closes. Resolves to false when another tab has it. */
const claim = (name) => new Promise((resolve) => {
  navigator.locks.request(`glpi-playground-${name}`, { ifAvailable: true }, (lock) => {
    resolve(Boolean(lock));
    return lock ? new Promise(() => {}) : undefined;
  });
});

/** One number per open tab, so that several playgrounds can run side by side. */
async function claimInstance() {
  let number = 1;
  while (!(await claim(`${version}-${number}`))) number++;
  return `${version}-${number}`;
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) {
    throw new Error(t('error.serviceWorker'));
  }
  await navigator.serviceWorker.register(new URL('sw.js', base));
  await navigator.serviceWorker.ready;
}

async function busy(text, task) {
  notify(text);
  document.body.classList.add('busy');
  try {
    await task();
  } catch (error) {
    notify(error.message, true);
  } finally {
    document.body.classList.remove('busy');
  }
}

/** Whether this tab holds the saved data of its version. */
let owner = false;
/** Whether it is saving it. */
let kept = false;

/** Fills the user selector. The list does not change while it is the same, as it may be open. */
function fillUsers(users, selected) {
  const text = (user) => (user === 'glpi' ? t('bar.admin', { user }) : user);
  if (users.map(text).join('\n') === [...$('user').options].map((option) => option.text).join('\n')) return;
  $('user').replaceChildren(...users.map((user) => new Option(text(user), user)));
  $('user').value = selected;
}

async function installFile(name, data) {
  const plugin = await call('installPlugin', { name, data });
  return t(plugin.enabled ? 'notice.installed' : 'notice.configure', { name: plugin.name, version: plugin.version });
}

/** Installs a plugin of the list, which is in the site. */
async function installListed({ files }) {
  const response = await fetch(new URL(files[version], base));
  if (!response.ok) throw new Error(t('error.pluginDownload', { code: response.status }));
  return installFile(files[version].split('/').pop(), await response.arrayBuffer());
}

/** ?plugin=actualtime, for links that show a plugin at work. Only the ones of the list. Resolves to the plugin, if it has to be installed. */
async function wantedPlugin() {
  const key = params.get('plugin');
  if (!key) return undefined;
  // Once: if the person uninstalls it, a reload does not bring it back.
  params.delete('plugin');
  showAddress();
  const plugin = plugins.find((one) => one.key === key);
  if (!plugin) throw new Error(t('error.pluginUnknown', { name: key, version }));
  return (await call('plugins')).includes(key) ? undefined : plugin;
}

/** Puts `params` in the address, without loading the page again. */
const showAddress = () => history.replaceState(null, '', `${location.pathname}?${params}${location.hash}`);

/** Opens another GLPI. A new page, so that going back works too. */
function open(which) {
  params.set('glpi', which);
  location.search = params;
}

/** The page before choosing a GLPI: a button for each version. The ones with data say so, and the last one used stands out. */
async function chooseVersion() {
  const [saved, made] = await Promise.all([list(), copies()]).catch(() => [[], []]);
  // Data of versions that have left the site: it cannot be opened, and it would go unnoticed.
  const gone = [...new Set([...saved, ...made].map((one) => one.version))].filter((which) => !versions.some((v) => v.version === which));
  $('start-gone').hidden = !gone.length;
  $('start-gone').querySelector('span').textContent = gone.length ? t('start.gone', { versions: gone.join(', ') }) : '';
  $('start-gone').querySelector('button').onclick = () => $('data').click();
  const last = saved.find((one) => available.some((v) => v.version === one.version))?.version ?? offered[0].version;
  $('start-versions').replaceChildren(...available.map(({ version: which, until: end, ended, beta: test }) => {
    const data = saved.find((one) => one.version === which);
    const notes = [
      data && (data.time ? t('start.dataSaved', { time: showMoment(data.time) }) : t('start.data')),
      which === offered[0].version && t('start.newest'),
      ended && t('start.ended'),
      test && t('start.beta'),
      end && t('start.until', { day: showDay(end) }),
    ].filter(Boolean);
    const button = Object.assign(document.createElement('button'), { className: which === last ? 'main' : '', onclick: () => open(which) });
    button.append(
      Object.assign(document.createElement('strong'), { textContent: `GLPI ${which}` }),
      ...notes.map((textContent) => Object.assign(document.createElement('small'), { textContent })),
    );
    return button;
  }));
  $('start').hidden = false;
}

async function start() {
  if (!asked) {
    // A reload stays in this GLPI.
    params.set('glpi', version);
    showAddress();
  }
  $('step').textContent = t('loading.wait');
  $('splash').hidden = false;
  const instance = await claimInstance();
  const url = new URL(`i/${instance}`, base).href;
  navigator.serviceWorker?.addEventListener('message', async ({ data, ports: [port] }) => {
    if (data.type !== 'request') return;
    if (data.instance !== instance) {
      port.postMessage(null);
      return;
    }
    try {
      port.postMessage(await call('request', data.request));
    } catch (error) {
      port.postMessage({ status: 500, headers: { 'content-type': ['text/plain'] }, body: new TextEncoder().encode(error.message) });
    }
  });
  navigator.serviceWorker?.startMessages();

  // Only one tab for each version can keep its data: two would overwrite each other.
  owner = await claim(`data-${version}`);
  const packUrl = new URL(`${version}/glpi.pack`, base).href;
  const [{ home, keep, users, user }] = await Promise.all([
    call('boot', { url, packUrl, packSize, version, keep: owner, user: params.get('user') ?? 'glpi', language: LANGUAGES[language].glpi }),
    registerServiceWorker(),
  ]);
  fillUsers(users, user);
  // In a new GLPI, before showing it. In one with data, the person decides.
  let wanted;
  let news;
  let problem;
  try {
    wanted = await wantedPlugin();
    if (wanted && !(owner && saved.some((one) => one.version === version))) {
      $('step').textContent = t('notice.installing', { name: wanted.name });
      const plugin = wanted;
      wanted = undefined;
      news = await installListed(plugin);
    }
  } catch (error) {
    problem = error;
  }
  // Created here because browsers restore the last page of an iframe on reload, before PHP is ready.
  const frame = Object.assign(document.createElement('iframe'), { id: 'glpi', title: 'GLPI' });
  document.querySelector('main').prepend(frame);
  const page = params.get('page')?.replace(/^\/+/, '');
  $('glpi').src = page ? `${url}/${page}` : home;
  $('glpi').addEventListener('load', () => { $('splash').hidden = true; }, { once: true });
  // After each page, as users may have been added, disabled or renamed in it.
  $('glpi').addEventListener('load', async () => fillUsers(await call('users'), $('user').value));
  for (const control of document.querySelectorAll('header button, header select, header input, #saved-data button')) control.disabled = false;

  kept = keep;
  const leaving = available.find((v) => v.until);
  if (!owner) {
    showSaving(t('notice.otherTabWhy', { version }));
    notify(t('notice.otherTab', { version }));
  } else if (until) notify(t('notice.leaving', { version, day: showDay(until) }));
  else if (beta) notify(t('notice.beta'));
  else if (leaving) notify(t('notice.leavingData', { version: leaving.version, day: showDay(leaving.until) }));

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') call('save');
  });
  $('reset').onclick = async () => {
    // Also when its saved data could not be read: this is the way out.
    if (!await ask(t('ask.reset', { version }), t(owner ? 'ask.resetText' : 'ask.resetTab'), t('data.reset'))) return;
    // PHP may be busy with a page: stop it instead of waiting.
    worker.terminate();
    if (owner) await forget(version);
    location.reload();
  };

  $('user').onchange = () => busy(t('notice.signing', { user: $('user').value }), async () => {
    $('glpi').src = await call('signIn', { user: $('user').value });
    notify('');
  });
  const installing = (name, task) => busy(t('notice.installing', { name }), async () => {
    notify(await task());
    $('glpi').contentWindow.location.reload();
  });
  $('plugin').onclick = pluginsWindow({
    plugins, version, newest: offered[0].version, enabled: () => call('plugins'), install: (plugin) => installing(plugin.name, () => installListed(plugin)), choose: () => $('file').click(),
  });
  $('file').onchange = () => {
    const [file] = $('file').files;
    if (!file) return;
    installing(file.name, async () => installFile(file.name, await file.arrayBuffer())).then(() => { $('file').value = ''; });
  };
  $('copy').onclick = () => inData(makeCopy);
  $('download').onclick = () => inData(async () => offer(zip(await call('current')), `glpi-playground-${version}.zip`));
  $('import').onclick = () => $('import-file').click();
  $('import-file').onchange = () => {
    const [file] = $('import-file').files;
    $('import-file').value = '';
    if (file) inData(() => importData(file));
  };

  if (problem) notify(problem.message, true);
  else if (news) notify(news);
  else if (wanted && await ask(t('ask.install', { name: wanted.name }), t('ask.installText', { name: wanted.name, version }), t('list.install'))) {
    installing(wanted.name, () => installListed(wanted));
  }
}

fillVersions($('version'), available.map(({ version: number }) => number), version);
/** The versions that are leaving have their last day in the list, in the language of the person. */
function showLastDays() {
  for (const option of $('version').options) {
    const end = available.find((v) => v.version === option.value)?.until;
    if (end) option.text = t('data.until', { version: option.value, day: showDay(end) });
  }
}
showLastDays();
$('version').onchange = async () => {
  if (version && !kept && !await ask(t('ask.change'), t('ask.changeText'), t('ask.changeYes'))) {
    $('version').value = version;
    return;
  }
  if (kept) await call('save');
  open($('version').value);
};

/** A row of a table of the Data window: `actions` are the buttons, [[text, description, what it does]…]. */
function addRow(table, texts, actions) {
  const row = $(table).querySelector('tbody').insertRow();
  for (const text of texts) row.insertCell().textContent = text;
  row.insertCell().append(...actions.flatMap(([text, description, action]) => {
    const button = Object.assign(document.createElement('button'), { textContent: text, ariaLabel: description });
    button.onclick = () => inData(action);
    return [button, ' '];
  }));
}
const showTime = (time) => (time ? showMoment(time) : '');

async function showSavedData() {
  const [saved, made] = await Promise.all([list(), copies()]);
  const note = (which) => {
    const found = versions.find((v) => v.version === which);
    if (!found) return t('data.gone', { version: which });
    const text = which === version ? t('data.openNow', { version: which }) : which;
    return found.until ? t('data.until', { version: text, day: showDay(found.until) }) : text;
  };
  for (const [table, rows] of [['saved-versions', saved], ['copies', made]]) {
    $(table).hidden = rows.length === 0;
    $(table).querySelector('tbody').replaceChildren();
  }
  $('saved-data-empty').hidden = saved.length > 0;
  $('copies-empty').hidden = made.length > 0;
  for (const { version: which, time, size } of saved) {
    addRow('saved-versions', [note(which), showTime(time), showSize(size)], [
      [t('data.download'), t('data.downloadOf', { version: which }), () => downloadSavedData(which)],
      [t('data.delete'), t('data.deleteOf', { version: which }), () => deleteSavedData(which)],
    ]);
  }
  for (const copy of made) {
    const found = versions.some((v) => v.version === copy.version);
    addRow('copies', [copy.name, found ? copy.version : t('data.gone', { version: copy.version }), showTime(copy.time), showSize(copy.size)], [
      ...(found ? [[t('data.open'), t('data.openCopy', { name: copy.name }), () => openCopy(copy)]] : []),
      [t('data.download'), t('data.downloadCopy', { name: copy.name }), async () => offer(zip(await savedFiles(copy.id)), `glpi-playground-${copy.version}-${copy.name.replace(/[^\p{L}\p{N}]+/gu, '-')}.zip`)],
      [t('data.delete'), t('data.deleteCopy', { name: copy.name }), async () => {
        if (!await ask(t('ask.deleteCopy', { name: copy.name }), t('ask.deleteCopyText'), t('data.delete'))) return;
        await forget(copy.id);
        await showSavedData();
      }],
    ]);
  }
  $('clear-all').hidden = !saved.length && !made.length;
  const { quota, usage } = await navigator.storage?.estimate?.() ?? {};
  const total = [...saved, ...made].reduce((sum, { size }) => sum + (size ?? 0), 0);
  $('space').textContent = total ? [t('data.space', { size: showSize(total) }), quota && t('data.room', { size: showSize(Math.max(quota - usage, 1)) })].filter(Boolean).join(' ') : '';
}

async function makeCopy() {
  const now = showMoment(Date.now());
  const name = await ask(t('data.copy'), t('ask.saveText', { version }), t('ask.save'), { name: now });
  if (!name) return;
  navigator.storage?.persist?.(); // asks the browser not to clear it when space runs low
  await call('copy', { name });
  await showSavedData();
}

/** Puts a copy in the place of the data of its version, and opens it. The copy does not change. */
async function openCopy({ id, name, version: which }) {
  const here = which === version;
  if (here && !owner) throw new Error(t('error.closeReload', { version }));
  const replaces = here || (await list()).some((saved) => saved.version === which);
  let answer = 'yes';
  if (replaces) {
    answer = await ask(t('ask.open', { name }), t('ask.openText', { version: which }), t('ask.openSave'), { other: t('ask.openOnly') });
    if (!answer) return;
  }
  if (version && !here && !kept && !await ask(t('ask.change'), t('ask.changeText'), t('ask.changeYes'))) return;
  const before = replaces && answer === 'yes' ? t('data.before', { name }) : undefined;
  if (here) {
    if (before) await call('copy', { name: before });
    // It must not save over the copy that opens.
    worker.terminate();
    try {
      await duplicate(id, which);
    } catch (error) {
      $('saved-data').close();
      fail(new Error(t('error.openCopy', { reason: translate(error.message) })));
      return;
    }
  } else if (!await navigator.locks.request(`glpi-playground-data-${which}`, { ifAvailable: true }, async (lock) => {
    if (lock) {
      if (before) await copySaved(which, before);
      if (kept) await call('save');
      await duplicate(id, which);
    }
    return Boolean(lock);
  })) throw new Error(t('error.closeOther', { version: which }));
  open(which);
}

/** Offers a file to the person. */
function offer(blob, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

/** Does something in the Data window, which shows that it is working, and the error if there is one. */
async function inData(task) {
  const buttons = $('saved-data').querySelectorAll('button:enabled');
  $('saved-data-error').textContent = '';
  $('saved-data-working').hidden = false;
  for (const button of buttons) button.disabled = true;
  try {
    await task();
  } catch (error) {
    $('saved-data-error').textContent = translate(error.message);
  } finally {
    $('saved-data-working').hidden = true;
    for (const button of buttons) button.disabled = false;
  }
}

/** Replaces the data of this version with a file made with Download. */
async function importData(file) {
  if (!owner) throw new Error(t('error.closeReload', { version }));
  const [database, files] = readDownload(await unzip(file));
  const from = await call('versionOf', { database });
  if (!from) throw new Error(t('error.notOurs'));
  if (from !== version) throw new Error(t('error.otherVersion', { from, version }));
  const what = `${t('ask.importText', { name: file.name })}\n\n${t('ask.importTrust')}`;
  if (!await ask(t('ask.import', { version }), what, t('data.import'))) return;
  // It must not save over the new data.
  worker.terminate();
  try {
    await replace(version, database, files);
  } catch (error) {
    $('saved-data').close();
    fail(new Error(t('error.import', { reason: error.name === 'QuotaExceededError' ? t('error.full') : translate(error.message) })));
    return;
  }
  location.reload();
}

/** The database and the files, with the paths they have in GLPI. Does not need PHP, so it works without the version. */
async function downloadSavedData(which) {
  $('saved-data-error').textContent = '';
  if (which === version && kept) await call('save');
  offer(zip(await savedFiles(which)), `glpi-playground-${which}.zip`);
}

async function deleteSavedData(which) {
  $('saved-data-error').textContent = '';
  if (which === version && kept) {
    if (!await ask(t('ask.delete', { version: which }), t('ask.deleteOpen'), t('data.delete'))) return;
    worker.terminate();
    await forget(which);
    location.reload();
    return;
  }
  if (!await ask(t('ask.delete', { version: which }), t('ask.deleteText'), t('data.delete'))) return;
  // The tab that uses it would save it again. This one may already hold the lock.
  const deleted = which === version && owner ? await forget(which).then(() => true) : await navigator.locks.request(`glpi-playground-data-${which}`, { ifAvailable: true }, async (lock) => {
    if (lock) await forget(which);
    return Boolean(lock);
  });
  if (!deleted) throw new Error(t('error.closeOther', { version: which }));
  await showSavedData();
}

/** Leaves the browser without saved data: every version and every copy. */
async function deleteAll() {
  $('saved-data-error').textContent = '';
  // Another tab would save its version again.
  const open = async () => {
    const mine = owner && `glpi-playground-data-${version}`;
    const { held } = await navigator.locks.query();
    const other = held.find(({ name }) => name.startsWith('glpi-playground-data-') && name !== mine);
    if (other) throw new Error(t('error.closeOther', { version: other.name.slice('glpi-playground-data-'.length) }));
  };
  await open();
  if (!await ask(t('ask.deleteAll'), t('ask.deleteAllText'), t('data.deleteAll'))) return;
  await open();
  // It must not save again.
  worker?.terminate();
  await forgetAll();
  // To the start page: the GLPI in use would save a new one.
  if (version) location.assign(base);
  else await showSavedData();
}
$('clear-all').querySelector('button').onclick = () => inData(deleteAll);

$('data').onclick = () => {
  $('saved-data-error').textContent = '';
  $('saved-data').showModal();
  showSavedData().catch((error) => { $('saved-data-error').textContent = translate(error.message); });
};
onLanguage(async () => {
  showLastSaved();
  showLastDays();
  if (!$('start').hidden) await chooseVersion();
  if (!$('glpi')) return;
  fillUsers([...$('user').options].map((option) => option.value), $('user').value);
  // GLPI too, in this session. Nothing changes in its data.
  await busy('', () => call('language', { language: LANGUAGES[language].glpi }));
  $('glpi').contentWindow.location.reload();
});
$('retry').onclick = () => location.reload();
setupAnalytics(__METRICOOL__);
if (version) start().catch(fail);
else {
  $('this-glpi').hidden = true;
  $('saved-data').addEventListener('close', chooseVersion);
  if (asked) notify(t('start.unknown', { version: asked }), true);
  await chooseVersion();
}
