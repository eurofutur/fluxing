<p align="center">
  <img src="docs/logo.svg" alt="Fluxing" width="140">
</p>

<h1 align="center">Fluxing</h1>

<p align="center">
  <b>Unofficial extensions for the Fluxer desktop app</b><br>
  <a href="https://github.com/eurofutur/fluxing/releases"><img src="https://img.shields.io/github/v/release/eurofutur/fluxing?style=flat-square&label=Release" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/Linux-supported-2ea44f?style=flat-square" alt="Linux supported">
  <img src="https://img.shields.io/badge/Windows-experimental-f0b232?style=flat-square" alt="Windows experimental">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-yellow?style=flat-square" alt="AGPL-3.0"></a>
</p>

Fluxing adds an **Extensions** page to Fluxer's settings. From there you turn extensions on or off, open their settings, and update them. Extensions are plain JavaScript folders; each one can run code in the app's page and in its main process.

> [!NOTE]
> Not affiliated with Fluxer. Fluxer allows modified clients on fluxer.com ([help page](https://fluxer.com/help/third-party-clients)). Extensions run with the app's rights: read the code of what you install.

## Install

Fluxing alone, in one line (needs `git`). Then install the extensions from *Settings › Extensions* in Fluxer:

```sh
curl -fsSL https://raw.githubusercontent.com/eurofutur/fluxing/main/scripts/get.sh | bash
```

Or Fluxing with extensions, named after the command (their ids are in the table below):

```sh
curl -fsSL https://raw.githubusercontent.com/eurofutur/fluxing/main/scripts/get.sh | bash -s -- fluxer-message-click-action
```

The same line again updates. A repository works too (`bash -s -- owner/name`). Everything is cloned into `~/.local/share/fluxing/src/`.

From a clone:

```sh
git clone https://github.com/eurofutur/fluxing.git
cd fluxing
scripts/install.sh
```

Then quit Fluxer completely (tray icon › Quit) and start it again. Windows: quit Fluxer, then `powershell -ExecutionPolicy Bypass -File scripts\install.ps1` from a clone (experimental, no admin rights; the one-line install is Linux only).

## Extensions

| Extension | Id | |
| --- | --- | --- |
| [Multiguild](https://github.com/eurofutur/fluxer-multiguild) | `fluxer-multiguild` | All your signed-in accounts at once: guilds, direct messages, friends, and which account you are acting as. |
| [MessageClickAction](https://github.com/eurofutur/fluxer-message-click-action) | `fluxer-message-click-action` | Double click, triple click or Shift + click a message to edit, reply, delete, quote, copy, react, pin or open its thread. Each one configurable. |

The Extensions page is the store: every extension in [`loader/catalog.json`](loader/catalog.json) shows up there with an *Install* button, and its id is what the one-line install takes. The catalog ships with Fluxing; *Fetch extensions* on that page gets the current one from GitHub. Add yours in a pull request.

## Network use

Three requests to GitHub, nothing else: a release check at most once a day, a download **only when you click Update**, and the catalog **only when you click Fetch extensions**. [Details](docs/internals.md#privacy-and-safety).

## For developers

- [Making an extension](docs/extensions.md): the manifest, the API (`main.cjs`, `renderer.js`, settings pages), the template, and why not to do it by hand.
- [How Fluxing works](docs/internals.md): the shim, Fluxer updates, the page/main-process bridge, file locations.
- Layout: `loader/` (what runs in Fluxer), `shim/`, `scripts/` (install, uninstall, doctor, the one-line `get.sh`), `tools/`, `template/` (a new extension), `test/`.
- Tests: `node --test test/` (Node ≥ 22.5). No dependency, no build.
