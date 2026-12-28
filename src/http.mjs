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
 * Runs one HTTP request through GLPI's front controller. Shared by Node.js and the browser.
 * `signInAs`: opens the session of this user instead, without the password. If it is empty, only the language of the session changes.
 * `language`: such as gl_ES, for the users who have not chosen one.
 */
export async function handle(php, { method, url, headers, body, signInAs, language }, base = '') {
  const { host, protocol, pathname, search } = new URL(url);
  const response = await php.run({
    scriptPath: signInAs === undefined ? '/glpi/public/index.php' : '/glpi/playground/sign-in.php',
    relativeUri: pathname + search,
    protocol: protocol.replace(':', ''),
    method,
    headers,
    body,
    $_SERVER: {
      DOCUMENT_ROOT: '/glpi/public',
      SCRIPT_FILENAME: '/glpi/public/index.php',
      SCRIPT_NAME: `${base}/index.php`,
      PHP_SELF: `${base}/index.php`,
      REQUEST_URI: pathname + search,
      REMOTE_ADDR: '127.0.0.1',
      SERVER_NAME: host.split(':')[0],
      SERVER_PORT: host.split(':')[1] ?? (protocol === 'https:' ? '443' : '80'),
      HTTPS: protocol === 'https:' ? 'on' : '',
      ...(signInAs !== undefined && { PLAYGROUND_USER: signInAs, PLAYGROUND_LANGUAGE: language ?? '' }),
    },
  });
  return { status: response.httpStatusCode, headers: response.headers, body: response.bytes, errors: response.errors };
}

/** PHP handles one request at a time: queue the rest. */
export function serialize(fn) {
  let last = Promise.resolve();
  return (...args) => {
    const next = last.then(() => fn(...args));
    last = next.catch(() => {});
    return next;
  };
}

// Without a configuration file, OpenSSL cannot create the key pair GLPI needs.
export const ENV = { OPENSSL_CONF: '/glpi/playground/openssl.cnf' };

export const PHP_INI = {
  memory_limit: '512M',
  max_execution_time: '0',
  upload_max_filesize: '64M',
  post_max_size: '64M',
  // Same as SQLite, so that NOW() and PHP agree.
  'date.timezone': 'UTC',
  // It only accepts the statements of the real mysqli: mysqli-sqlite.php replaces it.
  disable_functions: 'mysqli_stmt_close',
  // GLPI needs about 2,500 files, the php-wasm default is 1,000.
  'opcache.max_accelerated_files': '10000',
};

/** Tells GLPI the address it is served from. */
export const setUrlCode = (url) => `<?php
$db = new PDO('sqlite:/glpi/files/playground.sqlite');
$statement = $db->prepare("UPDATE glpi_configs SET value = ? WHERE context = 'core' AND name = ?");
$statement->execute([${JSON.stringify(url)}, 'url_base']);
$statement->execute([${JSON.stringify(url + '/api.php')}, 'url_base_api']);`;

/** Names of the users who can sign in: GLPI's default accounts first. Without starting GLPI, as it runs after each page. */
export async function listUsers(php) {
  const { text } = await php.run({
    code: `<?php
$db = new PDO('sqlite:/glpi/files/playground.sqlite');
echo json_encode($db->query("SELECT name FROM glpi_users u
  WHERE is_active = 1 AND is_deleted = 0 AND name <> ''
    AND (begin_date IS NULL OR begin_date < datetime('now')) AND (end_date IS NULL OR end_date > datetime('now'))
    AND EXISTS (SELECT 1 FROM glpi_profiles_users WHERE users_id = u.id)
  ORDER BY CASE name WHEN 'glpi' THEN 1 WHEN 'tech' THEN 2 WHEN 'normal' THEN 3 WHEN 'post-only' THEN 4 ELSE 5 END, name")
  ->fetchAll(PDO::FETCH_COLUMN));`,
  });
  return JSON.parse(text);
}

/** A browser session: keeps the cookies, and logs in. */
export class Client {
  cookies = new Map();
  /** The one of GLPI, such as gl_ES. Without it, GLPI chooses. */
  language;

  constructor(run, url, base = '') {
    Object.assign(this, { run, url, base });
  }

  async request(method, path, { headers = {}, body, signInAs } = {}) {
    const url = new URL(path, `${this.url}/`).href;
    if (body instanceof URLSearchParams) {
      body = new TextEncoder().encode(body.toString());
      headers = { ...headers, 'content-type': 'application/x-www-form-urlencoded' };
    }
    const cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    const response = await this.run(
      { method, url, body, signInAs, language: this.language, headers: { ...headers, ...(this.language && { 'accept-language': this.language.replace('_', '-') }), host: new URL(url).host, ...(cookie && { cookie }) } },
      this.base,
    );
    for (const header of response.headers['set-cookie'] ?? []) {
      const [pair, ...attributes] = header.split(';');
      const [name, ...value] = pair.split('=');
      const expires = attributes.find((a) => /^\s*expires=/i.test(a))?.split('=')[1];
      if (expires && Date.parse(expires) < Date.now()) this.cookies.delete(name.trim());
      else this.cookies.set(name.trim(), value.join('='));
    }
    return response;
  }

  /** Like request(), but follows redirects and returns the text of the page. */
  async page(method, path, options) {
    let response = await this.request(method, path, options);
    let url = new URL(path, `${this.url}/`).href;
    for (let i = 0; i < 5 && response.headers.location; i++) {
      url = new URL(response.headers.location[0], url).href;
      response = await this.request('GET', url);
    }
    return { status: response.status, url, text: new TextDecoder().decode(response.body) };
  }

  async login(user, password = user.replace('-', '')) { // GLPI's default accounts: the password of post-only is postonly
    this.cookies.clear();
    const { text } = await this.page('GET', `${this.url}/`);
    const token = text.match(/name="_glpi_csrf_token" value="([^"]+)"/)?.[1] ?? '';
    // GLPI 10 gives these fields another name in each session.
    const field = (id) => text.match(new RegExp(`id="${id}" name="(\\w+)"`))?.[1] ?? id;
    const response = await this.page('POST', `${this.url}/front/login.php`, {
      body: new URLSearchParams({ [field('login_name')]: user, [field('login_password')]: password, _glpi_csrf_token: token, noAUTO: '', redirect: '' }),
    });
    if (!/\/(front\/(central|helpdesk\.public)\.php|Helpdesk)/.test(response.url)) {
      throw new Error(`Cannot log in as ${user} (${response.status} ${response.url})`);
    }
    return response.url;
  }

  /** Opens the session of any user, without the password. */
  async signIn(user) {
    this.cookies.clear();
    const { status } = await this.request('GET', '', { signInAs: user });
    if (status !== 204) throw new Error(`GLPI does not let ${user} sign in`);
    const { url } = await this.page('GET', `${this.url}/`);
    return url;
  }

  /** Changes the language of the session that is open. */
  async speak(language) {
    this.language = language;
    await this.request('GET', '', { signInAs: '' });
  }

  /** GLPI 12 asks for the password again before opening sensitive pages. */
  async unlock(password) {
    const { url } = await this.page('GET', 'front/user.php');
    if (url.endsWith('/ReAuth/Prompt')) {
      await this.page('POST', 'ReAuth/Verify', { body: new URLSearchParams({ user_input: password }) });
    }
  }
}
