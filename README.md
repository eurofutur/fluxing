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

You do not install Fluxing on its own. Install an extension, and it brings Fluxing with it:

```sh
git clone --recursive https://github.com/eurofutur/fluxer-multiguild.git
cd fluxer-multiguild
./install.sh
```

Then quit Fluxer completely (tray icon › Quit) and start it again. Windows: quit Fluxer, then `powershell -ExecutionPolicy Bypass -File install.ps1` (experimental, no admin rights).

## Extensions

| | |
| --- | --- |
| [Multiguild](https://github.com/eurofutur/fluxer-multiguild) | All your signed-in accounts at once: guilds, direct messages, friends, and which account you are acting as. |
| [MessageClickAction](https://github.com/eurofutur/fluxer-message-click-action) | Double click, triple click or Shift + click a message to edit, reply, delete, quote, copy, react, pin or open its thread. Each one configurable. |

The Extensions page is the store: every extension in [`loader/catalog.json`](loader/catalog.json) shows up there with an *Install* button. Add yours in a pull request.

## Network use

Two requests to GitHub, nothing else: a release check at most once a day, and a download **only when you click Update**. [Details](docs/internals.md#privacy-and-safety).

## For developers

- [Making an extension](docs/extensions.md): the manifest, the API (`main.cjs`, `renderer.js`, settings pages), the template, and why not to do it by hand.
- [How Fluxing works](docs/internals.md): the shim, Fluxer updates, the page/main-process bridge, file locations.
- Tests: `node --test test/` (Node ≥ 22.5). No dependency, no build.
