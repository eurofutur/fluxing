<p align="center">
  <img src="docs/logo.svg" alt="Fluxing" width="140">
</p>

<h1 align="center">Fluxing</h1>

<p align="center">
  <b>Unofficial curated extensions library for the Fluxer desktop app</b><br>
  <a href="https://github.com/eurofutur/fluxing/releases"><img src="https://img.shields.io/github/v/release/eurofutur/fluxing?style=flat-square&label=Release" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/Linux-supported-2ea44f?style=flat-square" alt="Linux supported">
  <img src="https://img.shields.io/badge/Windows-experimental-f0b232?style=flat-square" alt="Windows experimental">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-yellow?style=flat-square" alt="AGPL-3.0"></a>
</p>

Fluxing adds an **Extensions** page to Fluxer's settings. From there you turn extensions on or off, open their settings, and update them. Extensions are plain JavaScript folders; each one can run code in the app's page and in its main process.

> [!NOTE]
> Not affiliated with Fluxer. Fluxer allows modified clients on fluxer.com ([help page](https://fluxer.com/help/third-party-clients)). Extensions run with the app's rights: read the code of what you install.

> > [!WARNING] Honesty Statement
> Generative AI was used in the making of this project, with the Fable 5.1 and Opus 5.5 models. I used it reasonably and reviewed all the changes. I made several passes over the code to make it cleaner and more readable. A wider documentation work is in progress.

## Install

One line (needs `git`):

```sh
curl -fsSL https://raw.githubusercontent.com/eurofutur/fluxing/main/scripts/get.sh | bash
```

Then quit Fluxer completely (tray icon › Quit), start it again, and install extensions from *Settings › Extensions*. The same line again updates Fluxing.

Uninstall: choose the Fluxer installs (Stable, Canary) to remove Fluxing from; the original app is put back in each. When none keeps it, Fluxing, every extension and their settings go too.

```sh
curl -fsSL https://raw.githubusercontent.com/eurofutur/fluxing/main/scripts/get.sh | bash -s -- --uninstall
```

From a clone: `git clone https://github.com/eurofutur/fluxing.git && fluxing/scripts/install.sh`. Windows: quit Fluxer, then `powershell -ExecutionPolicy Bypass -File scripts\install.ps1` from a clone (experimental, no admin rights).

## Extensions

| | |
| --- | --- |
| [Multiguild](https://github.com/eurofutur/fluxer-multiguild) | All your signed-in accounts at once: guilds, direct messages, friends, and which account you are acting as. |
| [MessageClickAction](https://github.com/eurofutur/fluxer-message-click-action) | Double click, triple click or Shift + click a message to edit, reply, delete, quote, copy, react, pin or open its thread. Each one configurable. |

The Extensions page is the store: every extension in [`loader/catalog.json`](loader/catalog.json) shows up there with an *Install* button. Each extension's README has its own one-line install. The catalog ships with Fluxing; *Fetch extensions* on that page gets the current one from GitHub. Add yours in a pull request.

## Network use

Three requests to GitHub, nothing else: a release check at most once a day, a download **only when you click Update**, and the catalog **only when you click Fetch extensions**. [Details](docs/internals.md#privacy-and-safety).

## For developers

- [Making an extension](docs/extensions.md): the manifest, the API (`main.cjs`, `renderer.js`, settings pages), the template, and why not to do it by hand.
- [How Fluxing works](docs/internals.md): the shim, Fluxer updates, the page/main-process bridge, file locations.
- Layout: `loader/` (what runs in Fluxer: `main.cjs` at its root, `page/` for the Extensions page, `update/` for GitHub updates, `common/` for manifests and paths), `shim/`, `scripts/` (install, uninstall, doctor, the one-line `get.sh`), `tools/`, `template/` (a new extension), `test/`.
- Tests: `node --test test/` (Node ≥ 22.5). No dependency, no build.
