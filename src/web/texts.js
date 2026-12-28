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

/* The texts of the playground in the language of the person. They are in locales/, a file for each language. */

/** The languages, with the name of their GLPI translation. */
export const LANGUAGES = {
  en: { name: 'English', glpi: 'en_GB' },
  gl: { name: 'Galego', glpi: 'gl_ES' },
  es: { name: 'Español', glpi: 'es_ES' },
  fr: { name: 'Français', glpi: 'fr_FR' },
  pt: { name: 'Português', glpi: navigator.languages.find((one) => one.startsWith('pt'))?.toLowerCase() === 'pt-br' ? 'pt_BR' : 'pt_PT' },
};
const CHOSEN = 'glpi-playground-language';

const read = async (name) => {
  try {
    const groups = await (await fetch(new URL(`locales/${name}.json`, import.meta.url))).json();
    return new Map(Object.entries(groups).flatMap(([group, texts]) => Object.entries(texts).map(([key, text]) => [`${group}.${key}`, text])));
  } catch (error) {
    console.error(error);
    return new Map();
  }
};

export let language;
/** For dates and numbers: with the country that the browser has, when it is of this language. */
let locale;
let texts;
const english = await read('en');

async function use(name) {
  texts = name === 'en' ? english : await read(name);
  language = name;
  locale = navigator.languages.find((one) => one.slice(0, 2) === name) ?? name;
  document.documentElement.lang = name;
}

/** Chromium has no month names in Galician, and writes "M12": then the dates have only numbers. */
const formatDate = (date, options, numbers) => {
  const known = !/^M\d/.test(new Date().toLocaleDateString(locale, { month: 'long' }));
  return new Date(date).toLocaleString(known ? locale : 'es', known ? options : numbers);
};
const NUMBERS = { day: '2-digit', month: '2-digit', year: 'numeric' };
const CLOCK = { hour: '2-digit', minute: '2-digit' };
export const showDay = (day) => formatDate(`${day}T12:00:00`, { day: 'numeric', month: 'long', year: 'numeric' }, NUMBERS);
export const showMoment = (time) => formatDate(time, { dateStyle: 'medium', timeStyle: 'short' }, { ...NUMBERS, ...CLOCK });
export const showClock = (time) => formatDate(time, CLOCK, CLOCK);
export const showSize = (size) => {
  const [number, unit] = size >= 1e9 ? [size / 1e9, 'gigabyte'] : [size / 1e6, 'megabyte'];
  return size ? number.toLocaleString(language === 'gl' ? 'es' : locale, { style: 'unit', unit, minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '';
};

const listeners = [];
/** Does something when the person changes the language. */
export const onLanguage = (listener) => listeners.push(listener);

const withValues = (text, values) => text.replace(/\{(\w+)\}/g, (whole, name) => values[name] ?? whole);

/** A text of locales/, with its {values}. */
export const t = (key, values = {}) => withValues(texts.get(key) ?? english.get(key) ?? key, values);

/** Whether there is such a text. */
export const hasText = (key) => english.has(key);

/** The messages of PHP, the server and the storage come in English: those that are in locales/ are translated, and the others stay. */
export function translate(message) {
  for (const [key, text] of english) {
    if (!/^(error|loading|notice)\./.test(key)) continue;
    const names = [...text.matchAll(/\{(\w+)\}/g)].map(([, name]) => name);
    const pattern = text.split(/\{\w+\}/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('([^]+)');
    const found = message.match(new RegExp(`^${pattern}$`));
    if (found) return t(key, Object.fromEntries(names.map((name, i) => [name, name === 'reason' ? translate(found[i + 1]) : found[i + 1]])));
  }
  return message;
}

/** TICGAL's website is also in Spanish and Galician. */
const site = (address) => (['es', 'gl'].includes(language) ? address.replace(/^https:\/\/tic\.gal\/?/, `https://tic.gal/${language}/`) : address);

/**
 * Writes the texts of a part of the page: `data-t` has the key of the text, `data-t-title` the one of the tooltip, and
 * `data-t-label` the one for screen readers. In a text, <a>…</a> is the link inside the element. `data-site` are links to TICGAL's website.
 */
export function fillTexts(root = document) {
  for (const element of root.querySelectorAll('[data-t]')) {
    const text = t(element.dataset.t, element.dataset);
    const [before, inside, after] = text.split(/<\/?a>/);
    if (inside === undefined) element.textContent = text;
    else {
      const link = element.querySelector('a');
      link.textContent = inside;
      element.replaceChildren(before, link, after);
    }
  }
  for (const element of root.querySelectorAll('[data-t-title]')) element.title = t(element.dataset.tTitle, element.dataset);
  for (const element of root.querySelectorAll('[data-t-title], [data-t-label]')) element.ariaLabel = t(element.dataset.tLabel ?? element.dataset.tTitle);
  for (const element of root.querySelectorAll('[data-t-placeholder]')) element.placeholder = t(element.dataset.tPlaceholder);
  for (const link of root.querySelectorAll('a[data-site]')) {
    link.dataset.site ||= link.href;
    // Some translated pages also have a different slug.
    link.href = link.dataset[language] ? new URL(link.dataset[language], 'https://tic.gal/') : site(link.dataset.site);
  }
}

/** Fills the language selector. */
export function fillLanguages(select) {
  select.replaceChildren(...Object.entries(LANGUAGES).map(([key, { name }]) => Object.assign(new Option(name, key, false, key === language), { lang: key })));
  select.onchange = async () => {
    await use(select.value);
    try {
      localStorage.setItem(CHOSEN, language);
    } catch {
      // Blocked by the browser: it works until the page closes.
    }
    fillTexts();
    for (const listener of listeners) listener();
  };
}

let chosen;
try {
  chosen = localStorage.getItem(CHOSEN);
} catch {
  // Nothing remembered.
}
await use(LANGUAGES[chosen] ? chosen : navigator.languages.map((one) => one.slice(0, 2).toLowerCase()).find((one) => LANGUAGES[one]) ?? 'en');
