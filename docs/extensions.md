# Making an extension

Copy `template/` into a new repository, add Fluxing as a submodule, and edit the manifest:

```sh
git init my-extension && cd my-extension
git submodule add https://github.com/eurofutur/fluxing.git fluxing
cp -r fluxing/template/. .
```

The layout every extension repository follows, so that users and the one-line install find the same things in the same places:

| | |
| --- | --- |
| `extension/` | The extension itself: `manifest.json` and the files it lists. The only folder a release ships. |
| `scripts/` | `install`, `uninstall` and `doctor`, as `.sh` and `.ps1`: six one-line wrappers that call Fluxing's own scripts in `fluxing/scripts/`. All scripts live here; the root of the repository has none. |
| `fluxing/` | The Fluxing submodule. |
| `README.md`, `LICENSE`, and `test/` when there are tests | At the root, and nothing else. |

- `extension/manifest.json`: `id`, `name`, `version` (x.y.z), `repo` (GitHub `owner/name`, for updates), `files`, and optionally `main`, `renderer`, `style`, `icon`, `diagnostics`. `renderer` and `style` take one file or a list of files, run in order in one scope. The icon can be SVG, PNG, GIF or WebP (up to 512 KiB), animated or not.
- `extension/main.cjs`: `start(ctx)` runs in the main process, with `ctx.settings.read()` / `write()`, `ctx.handle(name, fn)` to answer the page, `ctx.onPage(fn)`, `ctx.push(webContents, js)`, `ctx.pages()`, `ctx.log(text)`, `ctx.profileDir` and `ctx.skipRisky`.
- `extension/renderer.js`: runs in the page, inside a function that receives `fluxing`, with `fluxing.request(name, args)` (a promise), `fluxing.registerSettings((container, ui) => …)`, `fluxing.say(fr, en)` and `fluxing.risky('start' | 'done')`.
- `scripts/install.sh` / `scripts/install.ps1`: call `fluxing/scripts/install.sh --extension "$ROOT/extension"`. Fluxing is installed only when missing or older. Users install with one line, `curl -fsSL https://raw.githubusercontent.com/eurofutur/fluxing/main/scripts/get.sh | bash -s -- <id>` (or `owner/name` before the extension is in the catalog): put that line first in the README, and `scripts/install.sh` from a clone after it.
- Release: tag `vX.Y.Z` with the same version as the manifest. Fluxing finds it through the GitHub releases.

The [Multiguild](https://github.com/eurofutur/fluxer-multiguild) source is the reference: it reads the app's cache in the main process, adds to the guild column, the direct message list and the friends view in the page, calls one app function found through the module map, and has a settings page with switches and a diagnostic.

## Why not do it by hand

Fluxer has no plugin system. A change to the app made by hand means replacing its `app.asar`, which a Fluxer update puts back every few days, and that one file can only be replaced once: two hand-made changes cannot coexist. Fluxing does that one replacement, once, for everybody.

## What a developer gets

Ask for "an extension for Fluxer" from scratch, by hand or from an AI, and all of this has to be solved before the first useful line; with Fluxing it is done, tested and reviewed:

| Without Fluxing | With Fluxing |
| --- | --- |
| Find how to get code into the app: replace `resources/app.asar`, keep the original, forward the app's identity, start it. A mistake here and Fluxer does not start. | The shim does it; an error in an extension leaves the app untouched. |
| Survive Fluxer's updates: a pacman hook on Arch, a systemd unit for deb and rpm packages, a watcher on Windows. | Done by the installers. |
| Get code into both the page and the main process at the right moment, and make them talk: the app page has no IPC, no preload and no web storage for plugins. | `main.cjs` and `renderer.js`, with `fluxing.request()` / `ctx.handle()` and `ctx.settings`. The bridge accepts the app's own frame only, not the sites the app embeds. |
| Coexist with other changes: a second hand-made change replaces the first. | Any number of extensions in one shim, each turned on or off by the user. |
| Not brick the app when a step fails at start. | `fluxing.risky()`: a step that killed the previous start is skipped on the next one. |
| Find where to hook: which attributes are stable, how to call an app function without patching minified code, where the app keeps its local state. | The `data-flx` attributes, `module-map.json` and the account cache, with Multiguild as a worked example. |
| Build a settings page that matches the app, and a place to store its values. | `fluxing.registerSettings()` with the app-styled `ui` widgets, and a JSON file per profile. |
| Ship updates: tell users to `git pull` and reinstall. | A GitHub release; the user clicks *Update* in the app. The download is checked (repository, id, version, listed files only) before anything is swapped. |
| Help users when something is wrong. | Logs, `scripts/doctor.sh`, and the extension's own diagnostics on its settings page. |
| Installers for Linux and Windows, uninstall that restores the app, a one-line install. | `template/scripts/`: six wrapper scripts, done; `scripts/get.sh` installs any extension of the catalog in one line. |

For a one-off tweak on your own machine, this is more than you need. For something other people will install, keep installed and update, it is the part you would rather not write twice.

## The extension store

The *Extensions* page is the store: every extension in [`loader/catalog.json`](loader/catalog.json) appears as a card with *Install*, and the installed ones update from their own GitHub releases. The catalog ships with Fluxing, so a new entry reaches users with the next Fluxing update, or right away when they click *Fetch extensions* on that page (one request to GitHub, on their click). The one-line install reads the same catalog (from GitHub) to turn an id into a repository. To add an extension: a pull request with its entry in the catalog and a row in the README table.

## Fluxing and Vencord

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
