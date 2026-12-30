# GLPI Playground

**Your own GLPI, right in your browser.**

<img src="src/web/readme-logo.svg" alt="GLPI Playground logo" height="150" width="150">

[![License](https://img.shields.io/badge/License-GNU%20AGPLv3-blue.svg?style=flat-square)](LICENSE)
[![Twitter](https://img.shields.io/badge/Twitter-TICGAL-blue.svg?style=flat-square)](https://twitter.com/ticgalcom)
[![Web](https://img.shields.io/badge/Web-TICGAL-blue.svg?style=flat-square)](https://tic.gal/)
[![Web](https://img.shields.io/badge/Web-GLPI%20Playground-blue.svg?style=flat-square)](https://tic.gal/labs/glpi-playground/)

<p align="center">
  <a href="https://glpiplayground.tic.gal/"><img src="src/web/try-live.svg" alt="Try GLPI Playground live" width="360" height="80"></a>
</p>

GLPI without PHP, MySQL or Docker. PHP runs as WebAssembly and the database is SQLite. It runs in two ways:

- **On your computer**, with Node.js: `npm start`
- **Inside the browser**, as a static website: `npm run web`

**For demos, development and testing only.** GLPI Playground is provided “as is”, without warranty to the extent permitted by law.
Use sample data. Never use it in production or enter real passwords, personal data or confidential information.

Made by [TICGAL](https://tic.gal). This is not an official GLPI project.

## Start

Needs Node.js 22 or later, `git`, `curl` and `tar`.

```bash
npm install
npm start                 # http://localhost:8080, user glpi, password glpi
```

The first start downloads GLPI and runs its official installer (about one minute). After that it takes a few seconds.
Data is kept in `instances/<version>`.

The toolbar on top changes the GLPI version. The list has the same versions as the browser version, and any other that has your data.
Start with `--glpi 11.0.5` to use one that is not in the list. A version you have not used yet is downloaded and installed first (about one minute, 0.6 GB of disk), and you can keep working meanwhile. Your plugins are installed in it too.
`npm start -- --no-toolbar` shows GLPI alone. Other addresses, like `/front/ticket.php`, never have the toolbar.

| Command | What it does |
| --- | --- |
| `npm start -- --reset` | Start from a clean database |
| `npm start -- --glpi previous` | Use the last release of the previous major version. Also takes `latest` (default), `beta` (when there is one) or a number, like `11.0.14` |
| `npm start -- --plugin ../myplugin` | Mount, install and enable a plugin. Your changes to its files apply on the next page load |
| `npm test -- --plugin ../myplugin` | Check GLPI and the plugin on a clean database. Exit code 1 on failure |
| `npm test -- --plugin ../myplugin --glpi latest --glpi previous` | The same on both versions |
| `npm run web` | Build the browser version in `dist/`, with the last two releases of the newest major, the last release and x.0.0 of the one before, and the last release of the third. Wait until it says `dist/ ready`: about one minute, or more the first time. Up to 0.6 GB of disk for each one |
| `npm run web -- --glpi latest` | The same with one version, the fastest |
| `npm run web -- --glpi all` | The same with every release from 11.0.0 and the last GLPI 10. The first time takes several minutes and 12 GB of disk |
| `npm run preview` | Open the browser version on http://localhost:8080, after `npm run web` |
| `node src/cli.mjs console -- plugin:list` | Run a GLPI console command |

`latest` and `previous` are looked up on GitHub once a day. `node src/cli.mjs --help` lists every option.

## Install a plugin

**With the toolbar**, on your computer or in the browser, choose *Install plugin*. In every version of GLPI you can pick the release file of a plugin
(`.tar.bz2`, `.tgz` or `.zip`). It is installed in the GLPI version you are using. Pick a newer build of the same plugin to replace its files and
keep its data.

In the newest version of GLPI, the window also lists the free plugins for it, in alphabetical order, to install them in one click, with the vendor of each one, a search and a quick filter for
TICGAL's and Teclib's. The list makes itself: once a day, the playground looks on GitHub for the ones that have a public release for that version. When there is a newer GLPI, the list
moves to it. `src/plugins.json` has where to look (the accounts, and repositories that are elsewhere), better names for some plugins, their pages, a note
for the ones that need an outside service, and the ones to leave out: Escalade only migrates old data, SCCM needs a PHP extension that is not here,
and Carbon takes minutes to install.

The plugins of other vendors are in `src/approved-plugins.json`: only free ones, that somebody at TICGAL has accepted. Their new releases enter by
themselves. A plugin that is not there never does: the daily job proposes the ones that it finds on GitHub, in an issue. Add them to `approved` or, with
the reason, to `rejected`. In `file`, `{version}` is the version in the name of their release file. `node src/cli.mjs plugins` installs each plugin of the
list in a test GLPI: it runs code of other people, so leave it to GitHub, which does it when a pull request changes the list. The catalogue of GLPI
is not used: it asks for a key.

If the installation fails, the toolbar says why. GLPI's own log, in `instances/<version>/files/_log/php-errors.log`, has the details.

**To develop it**, on your computer, point to its directory:

```bash
npm start -- --plugin ../myplugin
```

- The directory must be named after the plugin's key, as in GLPI, and be ready to use: run `composer install` and
  `npm run build` in it first if it needs them.
- It is mounted, not copied: edit the code and reload the page. Repeat `--plugin` for more than one.
- Pass `--plugin` on every start. Without it, GLPI does not find the plugin's files and disables it.

## Keep your data

| | Where it is kept | How to start again |
| --- | --- | --- |
| On your computer | In `instances/<version>` | `npm start -- --reset` |
| In the browser | In the browser's own storage (IndexedDB) | *Data > Reset current GLPI* |

The playground saves changes automatically when storage is available.
Each GLPI version has its own data, and a new release starts empty: data is not migrated from one to another.
Only one browser tab per GLPI version saves changes automatically. If the bar shows *Not saving*, closing the tab discards unsaved changes.
Clearing site data deletes all versions and saved copies from the browser. Use *Data > Download* to keep a backup outside the browser.
*Data* shows what each version keeps in the browser. You can download or delete each one, or choose *Delete all data* to remove every version and copy.
*Data > Save a copy* keeps your GLPI as it is now, with its data, documents, settings and plugins, and a name. Open a copy to come back to it: the
playground offers to save what you have first, and the copy does not change. Each one takes at most the space of the GLPI it comes from, about 16 MB when it is new.
To open a download on your computer, for example of GLPI 12.0.2, run `npm start -- --glpi 12.0.2` once, stop it, and unzip the file in `instances/12.0.2`.
It replaces the data you have there.
*Data > Import* opens a download in the same GLPI version, with its documents and plugins, and replaces the data you have there. It asks first.
Only import files from people you trust: they can contain code, which can read all the data saved in the playground.

## Browser version

`dist/` is a static website: any HTTPS server can host it, in a subdirectory too. The workflow in `.github/workflows`
tests every change and publishes it on GitHub Pages. To publish, choose *Settings > Pages > Source: GitHub Actions* and add the variable
`PLAYGROUND_PUBLISH` with the value `true` in *Settings > Secrets and variables > Actions > Variables*.

Work goes to the branch `develop`, with a pull request for each change. To make a release, raise the version in `package.json` in `develop`, and merge
`develop` into `main` with another pull request. Nothing is copied or published from `develop`, also when the workflow is run by hand there.

The playground can be developed in a private repository and published from a public one. When a new version gets to `main` and its tests pass, the
workflow copies it to the public repository, where the same workflow tests it again, builds the site and publishes it. The copy is one commit for each
version, with its tag: only the files, without the history, the people or the `docs` folder. `src/public-copy.mjs` sends nothing if it finds keys, e-mail addresses, paths of
a computer, or a kind of file that is not in its list, nor if somebody has changed the public repository by hand. To set it up:

1. Create the public repository, empty: without README, licence or `.gitignore`. Add the variable `METRICOOL` if you count the visits.
2. Create a key only for this, with `ssh-keygen -t ed25519 -N "" -C playground-copy -f playground-copy`. In the public repository, add the content of
   `playground-copy.pub` in *Settings > Deploy keys*, with *Allow write access*. The organization has to allow them, in *Settings > Member privileges > Deploy keys*.
3. In the private repository, add the content of `playground-copy` as the secret `PUBLIC_REPOSITORY_KEY`, and delete the two files.
4. In the private repository, add the variable `PUBLIC_REPOSITORY` with the name of the public one, such as `TICGAL/glpi-playground`. The next version is
   copied by itself. To copy the one there is now, run the workflow by hand in *Actions > Playground > Run workflow*.
5. In the public repository, choose *Settings > Pages > Source: GitHub Actions*, add the variable `PLAYGROUND_PUBLISH` with the value `true`, and run its workflow
   by hand. From then on, each copy is published by itself. Do not add that variable to the private one.
6. Add your own domain when the site already works: while GitHub cannot open it, the workflow stops, because it reads there what is published.

- It includes the last two releases of the newest major, the last release and the x.0.0 of the one before, and the last release of the third, with a selector: 12.0.3, 12.0.2, 12.0.0, 11.0.14,
  11.0.0 and 10.0.28 in December 2026. Of GLPI 10 it only has the last release. Visitors only download the version they choose. Run it again when a new GLPI comes out.
- The published site updates itself: every day the workflow looks for new releases of GLPI and of the plugins of the list. If something changes, it tests the new versions and
  publishes the site. It only tests the plugins that are new, unless the newest GLPI changes, or the code that runs them: then, all of them. Running the workflow by hand also tests all of them. A plugin that fails its test is left out until its next release. If something else fails, the site stays as it is and GitHub sends an email.
- The list has the last two releases of the newest major supported by GLPI, the last release and the x.0.0 of the one before, and the last release of the major before them, marked *End of support*.
  The first stable release of a new major moves the list by itself.
- While a new major has only betas or release candidates, the list also has the last one, marked *Beta*. It is never the default one, nor the one of `latest`.
  The next one replaces it, and the stable release too. If it fails its test, the site is published without it.
- A version that leaves the list stays 30 more days, only for the browsers that have data in it, with a notice to download it.
- To offer optional visit counting, set the `METRICOOL` variable to its code (`hash`). This is off by default. On HTTPS outside localhost,
  visitors can accept or reject analytics. Ignoring the banner or rejecting analytics leaves every feature available and sends no visit.
  The playground remembers acceptance in local storage when available. Rejecting clears any previous acceptance and saves no refusal,
  so the banner appears on the next visit. Change your choice in *About > Analytics settings*.
- After acceptance, the playground sends Metricool the site code and page URL without query parameters, fragment or referrer.
  Metricool uses the IP address to [estimate the visitor’s country and region](https://metricool.com/legal-terms/).
  Rejecting analytics later stops future visits from being counted.
- The start screen, loading screen and *About* dialog link to TICGAL’s [legal notice](https://tic.gal/legal-notice/),
  [privacy policy](https://tic.gal/privacy/) and [cookie policy](https://tic.gal/cookies-policy/). If you host your own site, review
  `src/web/legal.html` and the notices in `locales/` for your deployment.
- Repeat `--glpi` to choose others: `npm run web -- --glpi latest --glpi 11.0.5`. The site then has only those versions. Run `npm run web`
  to have all of them again.
- It has a clean database. The data and encryption keys of your instances are neither published nor changed: each browser creates its own keys.
- These 7 releases take 470 MB, and the plugins 115 MB. With every release (`--glpi all`) it is close to the 1 GB that GitHub Pages allows.
- It opens a page to choose the GLPI version, and downloads nothing before that. The versions with data in the browser say so. The links
  with `?glpi=` or `?plugin=`, and reloading the page, go straight to GLPI. With `npm start`, it opens the version of the command.
- **Links to try a plugin:** `?plugin=actualtime` opens the last GLPI with that plugin installed. It takes the plugins of the list, by the name of
  their directory in GLPI. If the browser already has data in that GLPI, it asks before installing.
- `?glpi=latest`, `?glpi=previous`, `?glpi=beta` or `?glpi=11`, `?page=front/ticket.php` and `?user=tech` choose the version, the first page and the user
  (`glpi`, `tech`, `normal`, `post-only`).
- *User* lists the active users who have a profile, also the ones you add, and signs in as any of them without the password. Only the browser
  version has it, because each visitor has a GLPI of their own. `npm start` is a server that others may reach, so there you sign in with the password.
- If GLPI asks for a password: `glpi`, `tech` and `normal` use their own name, and `post-only` uses `postonly`.

The first GLPI downloads about 50 MB when the server compresses `.wasm`, `.so` and `.dat` files, and 80 MB when it does not.

## How it works

1. `src/build.mjs` downloads GLPI and points the `mysqli` class names of about nine GLPI files to `src/php/mysqli-sqlite.php`.
   The rest of GLPI, and the plugins, are not modified.
2. That file offers the part of `mysqli` GLPI uses, on top of WordPress'
   [MySQL on SQLite](https://github.com/WordPress/sqlite-database-integration) driver, which parses MySQL and
   translates it. It also adds the MySQL functions and syntax the driver lacks.
3. In the browser, a service worker (`src/web/sw.js`) sends GLPI's requests to PHP in a web worker.

If a query fails, set `PLAYGROUND_SQL_LOG=/path/to/file` with a native PHP to log the failed SQL. Missing functions go in
`PlaygroundFunctions::register()`, and syntax differences in `PlaygroundFunctions::rewrite()`.

## Limits

- One request at a time: PHP has a single process.
- No LDAP or IMAP. In the browser, PHP cannot send email, use the marketplace or make web requests.
  The browser still downloads GLPI and plugins, and plugin scripts can contact external services.
- Automatic actions do not run by themselves in the browser. Start them from *Setup > Automatic actions*.
- In the browser, synchronous requests (`async: false`) become asynchronous. GLPI's saved dashboard filters are not
  restored because of this, and plugins that wait for the answer of such a request will not get it.
- Dates are in UTC.
- Adding months to the last days of a month goes past its end: January 31 plus one month is March 3, not February 28.
- A GLPI Agent can send its inventory to `http://localhost:8080` (enable it in *Administration > Inventory*). One computer takes up to a
  minute, and GLPI does not answer anything else meanwhile.
- Searching `NULL` in a numeric column does not return the zeros, as it does with MySQL (`0 = ''`).
- Plugins that create their own `mysqli` connection, or use SQL that the driver does not know, will fail.
  A plugin that passes here still needs a test on MariaDB or MySQL before its release.

## License

Copyright (C) 2026 by the TICGAL Team. AGPL-3.0-or-later, see [LICENSE](LICENSE).

`third-party/mysql-on-sqlite` belongs to its authors (WordPress contributors) and keeps its GPL-2.0-or-later license.
The typeface, [Urbanist](https://github.com/coreyhu/Urbanist), keeps its [SIL Open Font License](src/web/urbanist-licence.txt).
GLPI is downloaded during the build and is GPL-3.0-or-later.

The toolbar can be folded into a small tab, and the browser remembers it. It shows the playground's `version`, its name links to the project page, `homepage`, and *Help* opens `helpPage` in a new tab. They are in `package.json`.
The toolbar, the windows and the start page are in English, Galician, Spanish, French and Portuguese. They follow the language of the browser,
until somebody chooses another one in the bar. The texts are in `locales/`, a file for each language, also what each plugin does. `en.json` is the
source: the others have the same keys, and a text that is missing shows in English. Keep the `{names}` and `<a>` as they are: `node --test` checks them.
In the browser version, GLPI opens in the same language too. This is only for the session: a language saved in GLPI, other than English, goes first.
With `npm start`, GLPI has its own language selector in the login page.

*About* has the image of TICGAL's GLPI Network certificate, `src/web/platinum-partner.png`, without its last day. Replace it if the certificate changes, and remove it if it is not renewed.

The published site links to its source code, which the AGPL asks you to offer to visitors: the workflow uses the address of its own repository, and
`repository` in `package.json` can have another one.
