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

- `extension/manifest.json`: `id`, `name`, `version` (x.y.z), `repo` (GitHub `owner/name`), `world`, `files`, and optionally `main`, `renderer`, `style`, `icon`, `diagnostics`. `world` says where the page part runs, `"isolated"` or `"main"` (see [below](#what-an-extension-can-reach)); an extension without it does not run. `renderer` and `style` take one file or a list of files, run in order in one scope. The icon can be SVG, PNG, GIF or WebP (up to 512 KiB), animated or not.
- `extension/main.cjs`: `start(ctx)` runs in the main process, with `ctx.settings.read()` / `write()`, `ctx.handle(name, fn)` to answer the page, `ctx.onPage(fn)`, `ctx.push(webContents, js)`, `ctx.pages()`, `ctx.log(text)`, `ctx.profileDir` and `ctx.skipRisky`.
- `extension/renderer.js`: runs in the page, inside a function that receives `fluxing`, with `fluxing.request(name, args)` (a promise), `fluxing.registerSettings((container, ui) => …)`, `fluxing.refreshSettings()`, `fluxing.say(fr, en)` and `fluxing.risky('start' | 'done')`.
- `scripts/install.sh` / `scripts/install.ps1`: call `fluxing/scripts/install.sh --extension "$ROOT/extension"`. Fluxing is installed only when missing or older. Users install with one line, `curl -fsSL https://raw.githubusercontent.com/eurofutur/fluxing/main/scripts/get.sh | bash -s -- <id>` (or `owner/name` before the extension is in the catalog): put that line first in the README, and `scripts/install.sh` from a clone after it.
- Release: tag `vX.Y.Z` with the same version as the manifest, then open a pull request on Fluxing's catalog with that version and its digest (see [the extension store](#the-extension-store)). Until it is merged, users keep the version that was reviewed before.

## What an extension can reach

Fluxing works this out from the manifest and shows it on the card, before *Install*, as one icon each with this text on hover:

| In the manifest | The icon says | What it means |
| --- | --- | --- |
| `main`, or `diagnostics` (run by the doctor script) | Full access to the computer | `main.cjs` runs in the main process with Node.js: files, network, programs. |
| `"world": "main"` | Access to the accounts and to the app's internal functions | The page part runs in the app's own world: `window.electron`, the app's module loader, everything the app's own code sees. |
| `"world": "isolated"` | Reads and changes what the app shows | The page part runs in a world of its own: the same page (the DOM, `data-flx`), none of the app's variables, and none of the other extensions'. |

Ask for the least: `"world": "isolated"` when the extension only changes what is on screen, and no `main.cjs` unless nothing below does the job. Fluxing does these for an extension without a main-process part:

| In the page | |
| --- | --- |
| `fluxing.settings.read()` / `write(value)` | Its own JSON file in the Fluxer profile (256 KiB at most). |
| `fluxing.log(text)` | One line in the Fluxing log. |
| `fluxing.accounts.read()` / `onChange(fn)` | The signed-in accounts with their guilds, direct messages and friends, `{accounts, error}`, from the app's local cache. Only with `"world": "main"`. |

An isolated world is not a wall. The extension still reads everything the app shows and can click for the user, and code that wants out can get out (a script element with the page's nonce runs in the app's world). What it does keep away is direct access to the accounts, and accidents between extensions. The protection that counts is the review: see [the extension store](#the-extension-store).

## While you write it: developer mode

Fluxing runs only what is in the catalog. To run an extension you are writing, start Fluxer with its id in `FLUXING_DEV`:

```sh
scripts/install.sh            # copies extension/ into Fluxing
FLUXING_DEV=my-extension fluxer
```

Several ids are separated by commas. The card of such an extension says "Developer mode". It is an environment variable so that nothing in the page can turn it on. The manifest must still say `world`.

The [Multiguild](https://github.com/eurofutur/fluxer-multiguild) source is the reference: it gets the accounts from Fluxing, adds to the guild column, the direct message list and the friends view in the page, calls one app function found through the module map, and has a settings page with switches and a diagnostic.

## Why not do it by hand

Fluxer has no plugin system. A change to the app made by hand means replacing its `app.asar`, which a Fluxer update puts back every few days, and that one file can only be replaced once: two hand-made changes cannot coexist. Fluxing does that one replacement, once, for everybody.

## What a developer gets

Ask for "an extension for Fluxer" from scratch, by hand or from an AI, and all of this has to be solved before the first useful line; with Fluxing it is done, tested and reviewed:

| Without Fluxing | With Fluxing |
| --- | --- |
| Find how to get code into the app: replace `resources/app.asar`, keep the original, forward the app's identity, start it. A mistake here and Fluxer does not start. | The shim does it; an error in an extension leaves the app untouched. |
| Survive Fluxer's updates: a pacman hook on Arch, a systemd unit for deb and rpm packages, a watcher on Windows. | Done by the installers. |
| Get code into both the page and the main process at the right moment, and make them talk: the app page has no IPC, no preload and no web storage for plugins. | `main.cjs` and `renderer.js`, with `fluxing.request()` / `ctx.handle()` and `ctx.settings`. The bridge accepts the app's own frame only, not the sites the app embeds, and each extension has its own key: one cannot ask in the name of another. |
| Keep your code away from the app's variables and from other extensions when it does not need them. | `"world": "isolated"`: a world of its own, with the same API. |
| Coexist with other changes: a second hand-made change replaces the first. | Any number of extensions in one shim, each turned on or off by the user. |
| Not brick the app when a step fails at start. | `fluxing.risky()`: a step that killed the previous start is skipped on the next one. |
| Find where to hook: which attributes are stable, how to call an app function without patching minified code, where the app keeps its local state. | The `data-flx` attributes, `module-map.json` and the account cache, with Multiguild as a worked example. |
| Build a settings page that matches the app, and a place to store its values. | `fluxing.registerSettings()` with the app-styled `ui` widgets, and a JSON file per profile. |
| Ship updates: tell users to `git pull` and reinstall. | A GitHub release and a line in the catalog; the user clicks *Update* in the app. The download is checked (repository, id, version, digest, listed files only) before anything is swapped. |
| Help users when something is wrong. | Logs, `scripts/doctor.sh`, and the extension's own diagnostics on its settings page. |
| Installers for Linux and Windows, uninstall that restores the app, a one-line install. | `template/scripts/`: six wrapper scripts, done; `scripts/get.sh` installs any extension of the catalog in one line. |

For a one-off tweak on your own machine, this is more than you need. For something other people will install, keep installed and update, it is the part you would rather not write twice.

## The extension store

The *Extensions* page is the store: every extension in [`loader/catalog-2.json`](../loader/catalog-2.json) appears as a card with *Install*. The catalog ships with Fluxing and is fetched again with the daily update check, or right away when users click *Fetch extensions and updates*. The one-line install reads the same catalog (from GitHub).

An entry names one reviewed release, not a repository:

```json
{
	"id": "my-extension",
	"name": "My extension",
	"description": "What it does, in one sentence.",
	"repo": "your-name/my-extension",
	"version": "1.0.0",
	"sha256": "…",
	"permissions": ["display"]
}
```

`node fluxing/tools/digest.cjs extension` prints the version, the digest and the permissions of your extension. The digest covers `manifest.json` and every file it lists.

What follows from it:

- **Only the reviewed version installs.** *Install* and *Update* download the tag of that version from that repository, and refuse it when the files do not have that digest. A release that the catalog does not name reaches nobody.
- **Only the reviewed version runs.** At each start, Fluxing checks every installed extension against the catalog: in the catalog, same version, same digest on the disk, same permissions, and a `world` in the manifest. Otherwise nothing of it is loaded, and its card says *Blocked* and why, with a button to install the reviewed version when there is one.
- **A new version of yours** is a pull request that changes `version` and `sha256`. Once users have the new catalog, the older version is blocked until they click *Update*.
- **To add an extension**: a pull request with its entry in the catalog, its icon as `loader/icons/<id>.svg` (also listed in `loader/manifest.json`), and a row in the README table.
- `loader/catalog.json` is the catalog of Fluxing 1.2. It stays on the last releases that run on 1.2: do not change it.

## Fluxing and Vencord

If you know [Vencord](https://vencord.dev) for Discord, the idea is the same (a client mod that hosts plugins), the approach differs.

| | Vencord (Discord) | Fluxing (Fluxer) |
| --- | --- | --- |
| How it hooks in | Patches Discord's minified JavaScript at run time (find/replace on webpack modules) and exposes webpack internals to plugins | Patches nothing in the app's code: injects extensions in the page, which use the `data-flx` attributes and the `module-map.json` that Fluxer ships |
| When the app updates | Patches that no longer match must be rewritten; Vencord ships fixes | The attributes and the module map are part of the app's own contract for themes; extensions keep working across the daily builds (Multiguild has, so far) |
| Where a plugin lives | Compiled into Vencord's own build; a third-party plugin needs a custom build of Vencord | Its own repository, installed as plain files next to the others; updated from its own GitHub releases |
| Main-process code | Possible, through Vencord's native plugin files and IPC | Built in: every extension has `main.cjs` with full Node.js and a request bridge to its page |
| Settings | Plugin settings API and a settings tab | `ctx.settings` per profile and a settings page per extension, drawn with the app's look |
| Updates | Vencord updates itself | Fluxing checks its GitHub releases and its catalog, which names the reviewed version of each extension; nothing is downloaded without a click |
| Build step | Yes (pnpm) | None |
| Terms of service | Client mods are against Discord's terms | Fluxer allows modified clients on fluxer.com; other instances set their own rules |
