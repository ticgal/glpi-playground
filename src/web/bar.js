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

/* What the bar does in both versions of the playground: folding it, and the window to install plugins. */

import { fillLanguages, fillTexts, hasText, language, t } from './texts.js';

const $ = (id) => document.getElementById(id);
const FOLDED = 'glpi-playground-folded';

/** Folds the bar into a small tab, or shows it again. The browser remembers it. */
function fold(folded, remember = true) {
  document.body.classList.toggle('folded', folded);
  $('unfold').hidden = !folded;
  if (!remember) return;
  try {
    localStorage.setItem(FOLDED, folded ? '1' : '');
  } catch {
    // Blocked by the browser: it works until the page closes.
  }
}

/** Shows the bar for something that the person has to see. */
export const showBar = () => fold(false, false);

$('fold').onclick = () => {
  fold(true);
  $('unfold').focus();
};
$('unfold').onclick = () => {
  fold(false);
  $('fold').focus();
};
try {
  if (localStorage.getItem(FOLDED)) fold(true, false);
} catch {
  // Nothing remembered.
}

const create = (tag, properties, ...children) => {
  const element = Object.assign(document.createElement(tag), properties);
  element.append(...children);
  return element;
};

/** The address of another image, which is not the same in the two forms of the playground. */
const fileNextToLogo = (name) => $('logo').querySelector('img').src.replace('logo.svg', name);

/** The top of every window, with the logos, the name and the title, and its bottom, with the way to TICGAL's website and the buttons. */
export function brand(dialog) {
  const name = create('div', { className: 'name' }, create('strong', { textContent: 'GLPI Playground' }));
  // The icon goes to the project page, as the name in the bar.
  const mark = Object.assign(document.querySelector('h1 > a').cloneNode(), { className: 'mark' });
  mark.append(create('img', { src: fileNextToLogo('playground.svg'), alt: 'GLPI Playground' }));
  const top = create('div', { className: 'brand' }, mark, name);
  // On the first screen, the logo of TICGAL is only in the bar.
  if (dialog.matches('dialog')) {
    name.append(dialog.querySelector('h2'));
    top.append(Object.assign($('logo').cloneNode(true), { id: '' }));
  } else {
    name.append(dialog.querySelector('.tagline'));
  }
  dialog.prepend(top);
  const more = create('a', { href: 'https://tic.gal/glpi/', target: '_blank', rel: 'noopener' });
  Object.assign(more.dataset, { t: 'window.more', site: more.href });
  dialog.append(create('div', { className: 'more' }, more, ...dialog.querySelectorAll('form')));
}
for (const dialog of document.querySelectorAll('dialog, .window')) brand(dialog);

document.querySelector('#about .partner').src = fileNextToLogo('platinum-partner.png');
document.querySelector('#about .labs img').src = fileNextToLogo('labs.svg');
for (const button of document.querySelectorAll('button.about')) button.onclick = () => $('about').showModal();

/** Whether something happens on the dark area around an open window: its events go to the window itself. */
const isOutside = ({ target, clientX, clientY }) => {
  if (!target.matches?.('dialog[open]')) return false;
  const { left, right, top, bottom } = target.getBoundingClientRect();
  return clientX < left || clientX > right || clientY < top || clientY > bottom;
};
// A click outside closes the window, as Escape does: in a question, it cancels. Not when the press starts inside, as when selecting text.
let pressedOutside = false;
document.addEventListener('pointerdown', (event) => { pressedOutside = isOutside(event); });
document.addEventListener('click', (event) => {
  if (pressedOutside && isOutside(event)) event.target.close('');
});

fillTexts();
fillLanguages($('language'));

/** For the search: without capitals or accents. */
const plain = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * The window of "Install plugin". `plugins`: [{ key, name, author, note, page, group, vendor, texts }], or a promise of them.
 * `install` gets one of them, and `choose` asks for a file. `newest` is the only version with plugins in one click.
 */
export function pluginsWindow({ plugins, version, newest, enabled = async () => [], install, choose }) {
  const dialog = create('dialog', { id: 'plugins' });
  dialog.setAttribute('aria-labelledby', 'plugins-title');
  document.body.append(dialog);
  const button = (text, label, action) => create('button', { textContent: text, ariaLabel: label, onclick: () => { dialog.close(); action(); } });
  const list = create('div', { className: 'list', textContent: t('list.looking') });
  const search = create('input', { type: 'search', oninput: () => filter() });
  Object.assign(search.dataset, { tPlaceholder: 'list.search', tLabel: 'list.search' });
  /** An element with a text of locales/. */
  const say = (element, key) => {
    element.dataset.t = key;
    return element;
  };
  // Which plugins are in view: the ones of a vendor, or all of them.
  let vendor = null;
  const vendors = create('div', { className: 'vendors', role: 'group' });
  vendors.dataset.tLabel = 'list.vendor';
  const tools = create('div', { className: 'tools', hidden: true }, search, vendors);
  dialog.append(
    say(create('h2', { id: 'plugins-title' }), 'list.title'),
    create('p', { className: 'file' }, say(create('span'), 'list.file'), say(button('', null, choose), 'list.choose')),
    tools,
    list,
    create('form', { method: 'dialog' }, say(create('button'), 'window.close')),
  );
  brand(dialog);
  fillTexts(dialog);
  /** What it does, and what it cannot do in the browser. */
  const describe = ({ key, note, service, texts }) => [hasText(`plugin.${key}`) ? t(`plugin.${key}`) : texts?.[language] ?? texts?.en, note && t(`note.${note}`, { name: service })].filter(Boolean).join('. ');
  const row = (plugin, installed) => create('tr', {},
    create('td', {},
      // Search engines should follow only the links to TICGAL's website.
      create('a', { href: plugin.pages?.[language] ?? plugin.page, target: '_blank', rel: new URL(plugin.page).hostname === 'tic.gal' ? 'noopener' : 'noopener nofollow', textContent: plugin.name }),
      create('small', { textContent: describe(plugin) })),
    create('td', { className: 'vendor', textContent: plugin.vendor ?? plugin.group }),
    create('td', {}, installed ? t('list.installed') : button(t('list.install'), t('list.installName', { name: plugin.name }), () => install(plugin))));
  const instead = (text) => list.replaceChildren(create('p', { className: 'elsewhere', textContent: text }));
  let all = [];
  let present = [];
  /** A button for TICGAL and one for Teclib', and one for all. */
  function fillVendors() {
    vendors.replaceChildren(...[null, ...['TICGAL', 'Teclib\''].filter((name) => all.some(({ group }) => group === name))].map((name) => {
      const one = create('button', { type: 'button', textContent: name ?? t('list.all'), ariaPressed: String(name === vendor) });
      one.onclick = () => {
        vendor = name;
        for (const other of vendors.children) other.ariaPressed = String(other === one);
        filter();
      };
      return one;
    }));
  }
  /** Shows the plugins of the vendor that have every word of the search. */
  function filter() {
    const words = plain(search.value).split(/\s+/).filter(Boolean);
    const found = all.filter((plugin) => (!vendor || plugin.group === vendor) && words.every((word) => plain(`${plugin.name} ${describe(plugin)} ${plugin.author ?? ''} ${plugin.vendor ?? plugin.group}`).includes(word)));
    if (!found.length) {
      instead(t(vendor ? 'list.noneBy' : 'list.none', { search: search.value.trim(), name: vendor }));
      return;
    }
    const note = found.some(({ group }) => !group) ? [create('p', { className: 'others', textContent: t('list.others') })] : [];
    list.replaceChildren(...note, create('table', {},
      create('thead', {}, create('tr', {}, create('th', { textContent: 'Plugin' }), create('th', { textContent: t('list.vendor') }), create('th'))),
      create('tbody', {}, ...found.map((plugin) => row(plugin, present.includes(plugin.key))))));
  }
  return async () => {
    dialog.classList.toggle('full', version === newest);
    dialog.showModal();
    if (version !== newest) {
      instead(t('list.newest', { version: newest }));
      return;
    }
    [all, present] = await Promise.all([plugins, enabled().catch(() => [])]);
    if (!all.length) {
      instead(t('list.unavailable'));
      return;
    }
    search.value = '';
    vendor = null;
    fillVendors();
    filter();
    tools.hidden = false;
    // On a phone, it would open the keyboard.
    if (matchMedia('(pointer: fine)').matches) search.focus();
  };
}
