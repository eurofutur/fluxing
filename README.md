<p align="center">
  <img src="loader/logo.svg" alt="Fluxing" width="140">
</p>

<h1 align="center">Fluxing</h1>

<p align="center">
  <b>Unofficial curated extensions library for the Fluxer desktop app</b><br>
  <a href="https://github.com/eurofutur/fluxing/releases"><img src="https://img.shields.io/github/v/release/eurofutur/fluxing?style=flat-square&label=Release" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/Linux-supported-2ea44f?style=flat-square" alt="Linux supported">
  <img src="https://img.shields.io/badge/Windows-experimental-f0b232?style=flat-square" alt="Windows experimental">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-yellow?style=flat-square" alt="AGPL-3.0"></a>
</p>

Fluxing adds an **Extensions** page to Fluxer's settings. From there you can find new extensions and manage them. Extensions are plain JavaScript folders; each one can run code in the app's page and in its main process. **All extensions available in Fluxing are curated**: Fluxing installs and runs only the release that was reviewed for its catalog, checked file by file, and the icons on each card say what the extension can reach (hover them).

<p align="center">
  <img src="docs/screenshot.png" alt="The Extensions page that Fluxing adds to Fluxer's settings" width="800">
</p>

> [!NOTE]
> This project is not affiliated with Fluxer. Fluxer allows modified clients on fluxer.com ([help page](https://fluxer.com/help/third-party-clients)). Extensions run with the app's rights: read the code of what you install.

> [!IMPORTANT] 
> **Honesty statement of AI Disclosure** : Generative AI was used in the making of this project, with Fable 5.1, Opus 5.5 and Opus 5.6 LLMs. I used it reasonably and reviewed all the changes. I made several passes over the code to make it cleaner and more readable. A wider documentation work is in progress.

## Install

### Linux
One line (needs `git`):
```sh
curl -fsSL https://raw.githubusercontent.com/eurofutur/fluxing/main/scripts/get.sh | bash
```
Then restart Fluxer. In settings, click on "Extensions (unoficial)" and start installing extensions. The same line again updates Fluxing.

From a clone: 
```sh
git clone https://github.com/eurofutur/fluxing.git && fluxing/scripts/install.sh
```

Fluxing stays in place when Fluxer updates: a pacman hook on Arch-based systems, a systemd unit for the deb and rpm packages (experimental: tested on a simulated update only). The AppImage and the Flatpak are not supported.

### Windows
Quit Fluxer, clone and run :

```ps
git clone https://github.com/eurofutur/fluxing.git
powershell -ExecutionPolicy Bypass -File .\fluxing\scripts\install.ps1
```

## Uninstall
Choose the Fluxer installs (Stable, Canary) to remove Fluxing from.
```sh
curl -fsSL https://raw.githubusercontent.com/eurofutur/fluxing/main/scripts/get.sh | bash -s -- --uninstall
```
When you remove fluxing, everything goes with it (settings, mods, ...)



## Extensions

| | |
| --- | --- |
| [Multiguild](https://github.com/eurofutur/fluxer-multiguild) | All your signed-in accounts at once: guilds, direct messages, friends, and which account you are acting as. |
| [MessageClickAction](https://github.com/eurofutur/fluxer-message-click-action) | Double click, triple click or Shift + click a message to edit, reply, delete, quote, copy, react, pin or open its thread. Each one configurable. |

The Extensions page is the store: every extension in [`loader/catalog-2.json`](loader/catalog-2.json) shows up there with an *Install* button. Each extension's README has its own one-line install. The catalog ships with Fluxing; *Fetch extensions and updates* on that page gets the current one from GitHub, and looks for updates of Fluxing and of your extensions. Add yours in a pull request.

The catalog names one reviewed release of each extension, with a digest of its files. An extension that is not in the catalog, or whose files differ, does not run: its card says *Blocked* and why. Extensions made before Fluxing 1.2 are blocked until they are updated from the Extensions page. [Details](docs/internals.md#which-extensions-run).

## Network use

Three requests to GitHub, nothing else: at most once a day, or when you ask, a release check for Fluxing and the catalog for the extensions; a download **only when you click Install or Update**. [Details](docs/internals.md#privacy-and-safety).

## For developers

- [What changed in 1.3](docs/release-1.3.md): extensions without full access, icons, the notice at start.
- [What changed in 1.2](docs/release-1.2.md): the summary, for users and for extension authors.
- [Making an extension](docs/extensions.md): the manifest, the API (`main.cjs`, `renderer.js`, settings pages), what an extension can reach, developer mode, the catalog, the template, and why not to do it by hand.
- [How Fluxing works](docs/internals.md): the shim, Fluxer updates, worlds, the page/main-process bridge, which extensions run, file locations.
- Layout: `loader/` (what runs in Fluxer: `main.cjs` at its root, `page/` for the Extensions page and the API of the extensions, `accounts/` for the account cache it reads for extensions, `icons/` for the store, `update/` for GitHub updates, `common/` for manifests, digests, the check and paths), `shim/`, `scripts/` (install, uninstall, doctor, the one-line `get.sh`), `tools/`, `template/` (a new extension), `test/`.
- Tests: `node --test test/` (Node ≥ 22.5). No dependency, no build.
