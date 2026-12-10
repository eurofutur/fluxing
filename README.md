<p align="center">
  <img src="docs/logo.svg" alt="Fluxing: a white ocean liner on blue, smoke rising from its funnels" width="160">
</p>

<h1 align="center">Fluxing</h1>

<p align="center">
  <b>Unofficial extensions for the Fluxer desktop app</b>
</p>

<p align="center">
  <a href="https://github.com/eurofutur/fluxing/releases"><img src="https://img.shields.io/github/v/release/eurofutur/fluxing?style=flat-square&label=Release" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/Linux-supported-2ea44f?style=flat-square&logo=linux&logoColor=white" alt="Linux supported">
  <img src="https://img.shields.io/badge/Windows-experimental-f0b232?style=flat-square&logo=windows&logoColor=white" alt="Windows experimental">
  <img src="https://img.shields.io/badge/dependencies-none-blue?style=flat-square" alt="No dependency">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-yellow?style=flat-square" alt="License AGPL-3.0"></a>
</p>

Fluxing loads extensions into the [Fluxer](https://fluxer.com) desktop app and gives them a small, stable API: code in the app's main process and in its page, settings pages drawn like the app's own, and updates from GitHub releases. It adds an **Extensions** page to *Settings › App settings*.

> [!NOTE]
> Fluxing is not affiliated with Fluxer. Fluxer allows modified clients on fluxer.com ([help page](https://fluxer.com/help/third-party-clients)); an instance run by someone else sets its own rules.

## Extensions

You do not install Fluxing on its own: install an extension, and its installer puts Fluxing in place first if it is missing or older.

| Extension | What it does |
| --- | --- |
| [Multiguild](https://github.com/eurofutur/fluxer-multiguild) | All your signed-in accounts at once: their guilds in the guild column, their direct messages in one list, their friends and requests in the friends view, the active account in the title bar, and a choice of account for friend requests. |

To list yours here, add it to [`loader/catalog.json`](loader/catalog.json) in a pull request. Extensions in the catalog appear as *Available* on the Extensions page, with an *Install* button.

## Features

- **Two halves of the app.** An extension has a main-process part (`main.cjs`: full Node.js, files, SQLite through `node:sqlite`, Electron) and a page part (the app's own window and DOM). They talk through `fluxing.request()` / `ctx.handle()`; there is no IPC to write.
- **Stable hooks.** Fluxer marks its elements with `data-flx` attributes for themes and ships a `module-map.json` that names every module by source path. Extensions use those, not class names or patched minified code.
- **Settings for free.** A JSON file per Fluxer profile, and a page in *Settings › Extensions* drawn with widgets that look like the app's (`ui.section`, `ui.switchRow`, `ui.button`, `ui.row`, `ui.note`).
- **Install, on/off, update, diagnose.** Each extension is a folder with a `manifest.json`. Fluxing lists it, lets the user turn it off, checks its GitHub releases, installs an update on a click, and runs its diagnostics.
- **A safety net.** A step that could break the app start is wrapped in `fluxing.risky()`: if the app dies there, the next start skips it. An extension that throws is left out, and the app starts as usual.
- **No build, no dependency.** Plain JavaScript and CSS, read as they are.

## Getting started

### Prerequisites

- The Fluxer desktop app, on Linux (Windows is experimental: written from the official package, not yet run on a real machine).
- `git` and `bash`. Node.js 22.5 or newer is used when present; otherwise the scripts use the Fluxer binary itself as a Node runtime.

### Install an extension

```sh
git clone --recursive https://github.com/eurofutur/fluxer-multiguild.git
cd fluxer-multiguild
./install.sh
```

The installer finds your Fluxer installs, lets you pick them, asks for `sudo` once when Fluxer is installed system-wide, and runs the doctor. Then quit Fluxer completely (tray icon › Quit) and start it again.

> [!TIP]
> `./install.sh --all --dry-run` shows what would be done and changes nothing. `./doctor.sh` checks an installation. `./uninstall.sh` removes the extension, and Fluxing with it when no extension is left.

On Windows, quit Fluxer, then in PowerShell: `powershell -ExecutionPolicy Bypass -File install.ps1`. No administrator rights are needed.

## The Extensions page

*Settings › App settings › Extensions* (marked *Unofficial*) shows one card per extension: its icon, name and version, a **gear** that opens its settings, and a **switch** that turns it on or off (a card turned off is dimmed; the change applies when Fluxer restarts). A card's page shows the installed version and the latest release on GitHub, with **Update** when a newer one is out, and a **Restart** button once something changed.

## Make an extension

Copy `template/` into a new repository, add Fluxing as a submodule, and edit the manifest:

```sh
git init my-extension && cd my-extension
git submodule add https://github.com/eurofutur/fluxing.git fluxing
cp -r fluxing/template/. .
```

- `extension/manifest.json`: `id`, `name`, `version` (x.y.z), `repo` (GitHub `owner/name`, for updates), `files`, and optionally `main`, `renderer`, `style`, `icon`, `diagnostics`. `renderer` and `style` take one file or a list of files, run in order in one scope. The icon can be SVG, PNG, GIF or WebP (up to 512 KiB), animated or not.
- `extension/main.cjs`: `start(ctx)` runs in the main process, with `ctx.settings.read()` / `write()`, `ctx.handle(name, fn)` to answer the page, `ctx.onPage(fn)`, `ctx.push(webContents, js)`, `ctx.pages()`, `ctx.log(text)`, `ctx.profileDir` and `ctx.skipRisky`.
- `extension/renderer.js`: runs in the page, inside a function that receives `fluxing`, with `fluxing.request(name, args)` (a promise), `fluxing.registerSettings((container, ui) => …)`, `fluxing.say(fr, en)` and `fluxing.risky('start' | 'done')`.
- `install.sh` / `install.ps1`: call `fluxing/install.sh --extension "$HERE/extension"`. Fluxing is installed only when missing or older.
- Release: tag `vX.Y.Z` with the same version as the manifest. Fluxing finds it through the GitHub releases.

The [Multiguild](https://github.com/eurofutur/fluxer-multiguild) source is the reference: it reads the app's cache in the main process, adds to the guild column, the direct message list and the friends view in the page, calls one app function found through the module map, and has a settings page with switches and a diagnostic.

## Why Fluxing

Fluxer has no plugin system. A change to the app made by hand means replacing its `app.asar`, which a Fluxer update puts back every few days, and that one file can only be replaced once: two hand-made changes cannot coexist. Fluxing does that one replacement, once, for everybody.

### What a developer gets

Ask for "an extension for Fluxer" from scratch, by hand or from an AI, and all of this has to be solved before the first useful line; with Fluxing it is done, tested and reviewed:

| Without Fluxing | With Fluxing |
| --- | --- |
| Find how to get code into the app: replace `resources/app.asar`, keep the original, forward the app's identity, start it. A mistake here and Fluxer does not start. | The shim does it; an error in an extension leaves the app untouched. |
| Survive Fluxer's updates: a pacman hook on Arch, a watcher on Windows, a reinstall elsewhere. | Done by the installers. |
| Get code into both the page and the main process at the right moment, and make them talk: the app page has no IPC, no preload and no web storage for plugins. | `main.cjs` and `renderer.js`, with `fluxing.request()` / `ctx.handle()` and `ctx.settings`. The bridge accepts the app's own frame only, not the sites the app embeds. |
| Coexist with other changes: a second hand-made change replaces the first. | Any number of extensions in one shim, each turned on or off by the user. |
| Not brick the app when a step fails at start. | `fluxing.risky()`: a step that killed the previous start is skipped on the next one. |
| Find where to hook: which attributes are stable, how to call an app function without patching minified code, where the app keeps its local state. | The `data-flx` attributes, `module-map.json` and the account cache, with Multiguild as a worked example. |
| Build a settings page that matches the app, and a place to store its values. | `fluxing.registerSettings()` with the app-styled `ui` widgets, and a JSON file per profile. |
| Ship updates: tell users to `git pull` and reinstall. | A GitHub release; the user clicks *Update* in the app. The download is checked (repository, id, version, listed files only) before anything is swapped. |
| Help users when something is wrong. | Logs, `doctor.sh`, and the extension's own diagnostics on its settings page. |
| Installers for Linux and Windows, uninstall that restores the app. | `template/`: six wrapper scripts, done. |

For a one-off tweak on your own machine, this is more than you need. For something other people will install, keep installed and update, it is the part you would rather not write twice.

### The extension store

The *Extensions* page is the store: every extension in [`loader/catalog.json`](loader/catalog.json) appears as a card with *Install*, and the installed ones update from their own GitHub releases. The catalog ships with Fluxing, so a new entry reaches users with the next Fluxing update; nothing is fetched to build the list.

### Fluxing and Vencord

If you know [Vencord](https://vencord.dev) for Discord, the idea is the same (a client mod that hosts plugins), the approach differs.

| | Vencord (Discord) | Fluxing (Fluxer) |
| --- | --- | --- |
| How it hooks in | Patches Discord's minified JavaScript at run time (find/replace on webpack modules) and exposes webpack internals to plugins | Patches nothing in the app's code: injects extensions in the page, which use the `data-flx` attributes and the `module-map.json` that Fluxer ships |
| When the app updates | Patches that no longer match must be rewritten; Vencord ships fixes | The attributes and the module map are part of the app's own contract for themes; extensions keep working across the daily builds (Multiguild has, so far) |
| Where a plugin lives | Compiled into Vencord's own build; a third-party plugin needs a custom build of Vencord | Its own repository, installed as plain files next to the others; updated from its own GitHub releases |
| Main-process code | Possible, through Vencord's native plugin files and IPC | Built in: every extension has `main.cjs` with full Node.js and a request bridge to its page |
| Settings | Plugin settings API and a settings tab | `ctx.settings` per profile and a settings page per extension, drawn with the app's look |
| Updates | Vencord updates itself | Fluxing and each extension check their GitHub releases; nothing is downloaded without a click |
| Build step | Yes (pnpm) | None |
| Terms of service | Client mods are against Discord's terms | Fluxer allows modified clients on fluxer.com; other instances set their own rules |

## Privacy and safety

> [!IMPORTANT]
> Extensions run inside Fluxer with the same rights as Fluxer. Read the code of what you install.

- **Network.** Fluxing makes two kinds of request, both over HTTPS to GitHub, and nothing else:
  - **Update check.** About 15 seconds after Fluxer starts, and when you press *Check for updates*. At most once a day per repository: `GET https://api.github.com/repos/<owner>/<name>/releases/latest` for Fluxing and for each installed extension that names a repository.
  - **Download.** Only after you click *Update* or *Install*: `GET https://codeload.github.com/<owner>/<name>/tar.gz/refs/tags/<tag>`.
- **Repositories.** Only the repository written in the installed manifest is contacted (for a new extension, the one in the bundled catalog). A release cannot change the repository of future updates.
- **What a download can install.** From the archive, Fluxing keeps only the folder it expects (`extension/` or `loader/`) and only the files that the manifest lists. It checks the id and the version, swaps the folder in one step, and keeps the previous version until the new one has started. Nothing new runs before you restart Fluxer.
- **Requests from the page** are accepted from the app's own frame only, never from the sites the app embeds.
- No telemetry, no account data, no token is read or sent by Fluxing.
- `FLUXING=0` in the environment turns Fluxing off for one launch.

## How it works

1. **Shim.** The installer moves the app archive `resources/app.asar` to `resources/fluxing/app.asar` and puts a very small archive in its place (`shim/`). The shim loads `loader/main.cjs`, then starts the original app. If the loader fails, the app starts as usual. An installation made by fluxer-multiguild 1.0 is taken over.
2. **Updates of Fluxer.** On Arch-based systems, a pacman hook puts the shim back after each Fluxer package update. On Windows, the shim is put back when Fluxer quits for an update, and at sign-in. Elsewhere, run the install script again after a Fluxer update.
3. **Loader.** It reads `extensions/<id>/manifest.json`, starts each extension's main-process part, and injects its page part and style into the app page.
4. **Page and main process.** The app page has no web storage and no IPC for plugins. The page sends its requests to the main process as console messages (`[fluxing:req] {…}`), and the main process answers with `executeJavaScript`.

| What | Linux | Windows |
| --- | --- | --- |
| Loader and extensions | `~/.local/share/fluxing/` | `%LOCALAPPDATA%\fluxing\` |
| Logs (no account data) | `~/.local/state/fluxing/` | `%LOCALAPPDATA%\fluxing\logs\` |
| Settings, per Fluxer profile | `~/.config/fluxer*/fluxing.json` and `<extension id>.json` | `%APPDATA%\fluxer*\` |

## Development

```sh
node --test test/          # unit tests (Node >= 22.5)
node tools/pack-shim.mjs   # rebuild shim/app.asar after a change in shim/
```

`shim/app.asar` is committed so that the installer needs only `bash`; a test checks that it matches its sources. Other tests cover the manifest rules, the tar reader, the update check and install, and the takeover of a 1.0 installation by `system/apply.sh`.
