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

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import esbuild from 'esbuild';
import { ROOT, cacheDir, siteDir } from './config.mjs';
import { download, findPlugins, hashOf, releaseFiles } from './plugins.mjs';
import { readPage } from './serve.mjs';
import { isBeta, isSupported } from './versions.mjs';

/** What the browser does not need: about 80% of the files' size. */
const EXCLUDED = [
  /^(public|node_modules|\.ready)(\/|$)/,
  // Each browser creates its own keys: see keys.php.
  /^config\/(glpicrypt\.key|oauth\.(pem|pub))$/,
  // What people did in this instance: the site gets the clean database instead.
  /^(files|plugins|marketplace)\//,
  /^install\/mysql\/(?!glpi-empty\.sql)/,
  /^locales\/.*\.pot$/,
  /^vendor\/tecnickcom\/tc-lib-pdf-font\/target\/fonts\/(cid0|freefont|unifont|pdfa)\//,
  /^vendor\/[^/]+\/[^/]+\/(tests?|docs?|examples?|\.github)\//,
  /^(?!install).*\.(md|dist|neon|lock)$/i,
];

function* walk(root, dir = '') {
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const file = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(root, file);
    else if (entry.isFile()) yield file;
  }
}

/** Pack format: uint32 length of the index, JSON index [[path, size]…], then the contents. All gzipped. */
function pack(files, target) {
  const index = Buffer.from(JSON.stringify(files.map(([name, content]) => [name, content.length])));
  const length = Buffer.alloc(4);
  length.writeUInt32LE(index.length);
  const data = Buffer.concat([length, index, ...files.map(([, content]) => content)]);
  fs.writeFileSync(target, zlib.gzipSync(data, { level: 9 }));
  return data.length;
}

// Browsers do not send synchronous requests to service workers: they would reach the web server, not PHP.
const ASYNC_ONLY = '\n;window.jQuery && jQuery.ajaxPrefilter(function (options) { options.async = true; });\n';

/**
 * One GLPI version: <version>/glpi.pack, and its static assets, which the web server delivers.
 * They are stored once in static/, named after their content, as most do not change between releases.
 * <version>/assets.json says where each one is.
 */
function buildVersion(dir, target, languages, toPublish) {
  fs.mkdirSync(target, { recursive: true });

  // PHP only sees empty files instead of the assets, as GLPI checks that they exist.
  const publicDir = path.join(dir, 'public');
  const assets = {};
  const files = [];
  const store = (address, content) => {
    assets[address] = createHash('sha256').update(content).digest('hex').slice(0, 20) + path.extname(address);
    fs.writeFileSync(path.join(path.dirname(target), 'static', assets[address]), content);
  };
  // GLPI 10 has assets outside of public/ too, and public/ is part of their address.
  const old = !fs.existsSync(path.join(dir, 'src/Glpi/Kernel'));
  for (const file of walk(publicDir)) {
    const minified = file.replace(/\.(js|css)$/, '.min.$1');
    if (file.endsWith('.map')) continue;
    if (minified !== file && file.startsWith('lib/') && fs.existsSync(path.join(publicDir, minified))) {
      if (old) files.push([`public/${file}`, Buffer.alloc(0)]); // GLPI 10 checks this one, and then uses the minified one
      continue;
    }
    if (!file.endsWith('.php')) {
      let content = fs.readFileSync(path.join(publicDir, file));
      if (file === 'lib/base.min.js') content = Buffer.concat([content, Buffer.from(ASYNC_ONLY)]);
      store(old ? `public/${file}` : file, content);
    }
    files.push([`public/${file}`, /\.(php|json)$/.test(file) ? fs.readFileSync(path.join(publicDir, file)) : Buffer.alloc(0)]);
  }
  for (const file of walk(dir)) {
    if (EXCLUDED.some((pattern) => pattern.test(file))) continue;
    if (/^locales\/.*\.(mo|po)$/.test(file) && !languages.includes(path.parse(file).name)) continue;
    if (old && /^(css|css_compiled|js|lib|pics|sound)\/.*(?<!\.(php|scss|json|map))$/.test(file)) {
      store(file, fs.readFileSync(path.join(dir, file)));
      files.push([file, Buffer.alloc(0)]);
      continue;
    }
    files.push([file, fs.readFileSync(path.join(dir, file))]);
  }
  const keys = files.map(([name]) => name).filter((name) => /^config\/(glpicrypt\.key|oauth\.(pem|pub))$/.test(name));
  if (toPublish && keys.length) throw new Error(`This site cannot be published: everybody would have the same encryption keys (${keys.join(', ')})`);
  files.push(['files/playground.sqlite', fs.readFileSync(path.join(dir, 'files/pristine.sqlite'))]);
  if (!assets[old ? 'public/lib/base.min.js' : 'lib/base.min.js']) throw new Error('GLPI has changed: cannot find lib/base.min.js');
  fs.writeFileSync(path.join(target, 'assets.json'), JSON.stringify(assets));
  return pack(files, path.join(target, 'glpi.pack'));
}

/** `leaving`: last day of the versions that are only for the browsers with data in them. `metricool`: code of the visits counter. `toPublish`: refuse what must not be public. */
export async function buildSite(instances, { languages, leaving = {}, metricool = '', toPublish = false, tested, failedBeta }) {
  // Apart, so that dist/ always has a whole site, also if this stops before the end.
  const target = path.join(cacheDir, 'site');
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(path.join(target, 'static'), { recursive: true });
  const listed = await findPlugins(instances.map(({ version }) => version));
  // The ones that failed their test are left out of the page, and not of versions.json: until there is a new release, nothing changes.
  const found = listed.filter(({ files }) => !Object.values(files).some(({ file }) => tested?.failed[file]));
  if (found.length) console.log(`Adding ${found.length} plugins…`);
  fs.mkdirSync(path.join(target, 'plugins'));
  const plugins = (await Promise.all(found.map(async (plugin) => {
    try {
      for (const release of Object.values(plugin.files)) {
        const file = await download(release);
        // It came out after the test: it enters the next time.
        if (tested && tested.passed[release.file] !== hashOf(file)) throw new Error(`${release.file} is not tested`);
        fs.copyFileSync(file, path.join(target, 'plugins', release.file));
      }
      return plugin;
    } catch (error) {
      console.warn(`${plugin.name} is not in the list of plugins: ${error.message}`);
      return null;
    }
  }))).filter(Boolean);
  const versions = instances.map(({ version, dir }, i) => {
    console.log(`Packing GLPI ${version} (${i + 1} of ${instances.length})…`);
    return {
      version,
      ...(leaving[version] && { until: leaving[version] }),
      ...(!isSupported(version) && { ended: true }),
      ...(isBeta(version) && { beta: true }),
      packSize: buildVersion(dir, path.join(target, version), languages, toPublish),
    };
  });

  // Only PHP 8.4 goes into the bundle.
  const onlyOnePhp = {
    name: 'only-one-php',
    setup(build) {
      build.onResolve({ filter: /^@php-wasm\/(web|node)-(5-2|7-4|8-[01235])$/ }, (args) => ({ path: args.path, namespace: 'empty' }));
      build.onLoad({ filter: /.*/, namespace: 'empty' }, () => ({ contents: 'export {};' }));
      // The loader finds its .wasm with a URL that esbuild does not follow: turn it into an import.
      build.onLoad({ filter: /web-8-4[\\/](jspi|asyncify)[\\/]php_8_4\.js$/ }, (args) => {
        const code = fs.readFileSync(args.path, 'utf8');
        const [expression, file] = code.match(/new URL\('(\.\/[^']+\.wasm)'/) ?? [];
        if (!expression) throw new Error('php-wasm has changed: cannot find its .wasm file');
        return { contents: `import wasmFile from '${file}';\n${code.replace(expression, 'new URL(wasmFile')}` };
      });
      build.onResolve({ filter: /\?url$/ }, (args) => ({ path: path.resolve(args.resolveDir, args.path.slice(0, -4)) }));
    },
  };
  await esbuild.build({
    entryPoints: { main: path.join(ROOT, 'src/web/main.js'), worker: path.join(ROOT, 'src/web/worker.js') },
    outdir: path.join(target, 'app'),
    bundle: true, splitting: true, format: 'esm', target: 'es2022', minify: true, logLevel: 'error',
    loader: { '.wasm': 'file', '.so': 'file', '.dat': 'file' },
    external: ['fs', 'path', 'url', 'crypto', 'module', 'worker_threads', 'ws', 'events', 'node:*'],
    define: { 'process.env.NODE_ENV': '"production"', __VERSIONS__: JSON.stringify(versions), __PLUGINS__: JSON.stringify(plugins.map(({ files, ...plugin }) => ({ ...plugin, files: Object.fromEntries(Object.entries(files).map(([version, { file }]) => [version, `plugins/${file}`])) }))), __METRICOOL__: JSON.stringify(metricool) },
    plugins: [onlyOnePhp],
  });
  const buildId = Date.now().toString(36);
  fs.writeFileSync(path.join(target, 'sw.js'),
    fs.readFileSync(path.join(ROOT, 'src/web/sw.js'), 'utf8').replace('__BUILD__', buildId));
  // The AGPL asks to offer the source to the visitors: the workflow gives the address of its repository.
  const { version: playground, repository = process.env.REPOSITORY } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  if (!repository) console.warn('No "repository" in package.json: the page will not link to its source code.');
  fs.writeFileSync(path.join(target, 'index.html'),
    readPage('index.html').replaceAll('<!-- source -->',
      repository ? ` <a href="${repository}" target="_blank" rel="noopener nofollow" data-t="about.source"></a>` : ''));
  for (const file of ['style.css', 'logo.svg', 'symbol.svg', 'playground.svg', 'labs.svg', 'icon.png', 'platinum-partner.png', 'urbanist.woff2', 'urbanist-licence.txt']) fs.copyFileSync(path.join(ROOT, 'src/web', file), path.join(target, 'app', file));
  fs.cpSync(path.join(ROOT, 'locales'), path.join(target, 'app/locales'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'LICENSE'), path.join(target, 'LICENSE'));
  // For the next update: see update.mjs.
  const offered = versions.filter(({ until }) => !until).map(({ version }) => version);
  fs.writeFileSync(path.join(target, 'versions.json'),
    JSON.stringify({ playground, versions: offered, leaving, failedBeta, tested, plugins: releaseFiles(listed.filter((plugin) => plugins.includes(plugin) || !found.includes(plugin)), offered) }));
  // GitHub Pages: publish files whose name starts with "_" too.
  fs.writeFileSync(path.join(target, '.nojekyll'), '');

  const total = [...walk(target)].reduce((sum, file) => sum + fs.statSync(path.join(target, file)).size, 0);
  fs.rmSync(siteDir, { recursive: true, force: true });
  fs.renameSync(target, siteDir);
  const mb = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`;
  console.log(`dist/ ready: GLPI ${versions.map(({ version }) => version).join(', ')}, ${mb(total)} to host. See it with npm run preview`);
}
