<p align="center">
  <img src="docs/logo.svg" alt="Fluxing: a white ocean liner on blue, smoke rising from its funnels" width="160">
</p>

<h1 align="center">Fluxing</h1>

<p align="center">
  <b>Unofficial extensions for the Fluxer desktop app</b>
</p>

---

Fluxing loads extensions into the Fluxer desktop app. Fluxing is not affiliated with Fluxer.

You do not install Fluxing on its own. You install an extension, and the extension's installer puts Fluxing in place first if it is missing or older.

| Extension | What it does |
| --- | --- |
| [Multiguild](https://github.com/eurofutur/fluxer-multiguild) | All your signed-in accounts at once: their guilds in the guild column, their direct messages in one list, the active account in the title bar, and a choice of account for friend requests. |

## Why Fluxing

Fluxer has no plugin system. Without Fluxing, a change to the app means patching its code by hand, in a file that a Fluxer update replaces every few days. Fluxing does that one patch once, in a way that survives updates, and gives every extension the same small, documented API instead. What you get:

- **A place to run code in both halves of the app.** An extension has a main-process part (`main.cjs`, full Node.js: files, SQLite through `node:sqlite`, child processes, Electron) and a page part (`renderer.js`, the app's own window and DOM). The two talk through `fluxing.request()` / `ctx.handle()`, with no IPC of your own to write.
- **Stable hooks into the interface.** Fluxer marks its elements with `data-flx` attributes for themes; extensions use those, not class names that change with every build. For the few app functions an extension may need (Multiguild uses "switch to this account and open this page"), Fluxer ships a `module-map.json` that names every module by its source path, so an extension finds a function by name rather than by patching minified code.
- **Settings for free.** `ctx.settings` stores a JSON file per Fluxer profile; `fluxing.registerSettings()` draws the extension's page in *Settings › Extensions*, with widgets that look like the app's own (`ui.section`, `ui.switchRow`, `ui.button`, `ui.row`, `ui.note`).
- **Install, on/off, update, diagnose.** Each extension is a folder with a `manifest.json`; Fluxing lists it, lets the user turn it off, checks its GitHub releases, installs the update on a click, and runs its `diagnostics` from the doctor script and the settings page.
- **A safety net.** A step that could break the app start (loading app internals) is wrapped in `fluxing.risky()`: if the app dies there, the next start skips it. An extension that throws is left out, and the app starts as usual.
- **No build.** Plain JavaScript and CSS, read as they are. `git clone --recursive` and `./install.sh`.

Things you can build with it: anything that reads the app's local state (the account cache, the account engine the app exposes to its page as `window.electron.accountEngine`) and adds to or rearranges the interface; small quality-of-life tweaks (buttons, labels, shortcuts, hidden items); and settings pages for them.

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
| Terms of service | Client mods are against Discord's terms | Fluxer allows modified clients on fluxer.com ([help page](https://fluxer.com/help/third-party-clients)); other instances set their own rules |

Both run inside the app with the app's rights: read the code of what you install.

## The Extensions page

*Settings › App settings › Extensions* (marked *Unofficial*) shows one card per extension. Each card has:
- the extension's icon, name and version;
- a **gear** that opens the extension's own settings;
- a **switch** that turns it on or off. A card turned off is dimmed, and the change applies when Fluxer restarts.

A card's settings page shows the installed version and the latest one on GitHub, with **Update** when a newer release is out. After an update or a switch change, a **Restart** button applies it.

## Privacy and safety

- **Network.** Fluxing makes two kinds of request, both over HTTPS to GitHub, and nothing else:
  - **Update check.** About 15 seconds after Fluxer starts, and when you press *Check for updates*. At most once a day per repository, it sends `GET https://api.github.com/repos/<owner>/<name>/releases/latest` for Fluxing and for each installed extension that names a repository.
  - **Download.** Only after you click *Update* or *Install*, it sends `GET https://codeload.github.com/<owner>/<name>/tar.gz/refs/tags/<tag>`.
- **Repositories.** Only the repository written in the installed manifest is contacted (for a new extension, the one in the bundled `loader/catalog.json`).
- **What a download can install.** From the archive, Fluxing keeps only the folder it expects (`extension/` or `loader/`) and only the files that the manifest lists. It checks the id and the version, swaps the folder in one step, and keeps the previous version next to it (`<id>.old`). Nothing new runs before you restart Fluxer.
- No telemetry, no account data, no token is read or sent by Fluxing.
- **Rights.** Extensions run inside Fluxer with the same rights as Fluxer. Read their code before you install them.
- **Turning it off.** Start Fluxer with `FLUXING=0` to turn Fluxing off for one launch.

## Files

| What | Linux | Windows |
| --- | --- | --- |
| Loader and extensions | `~/.local/share/fluxing/` | `%LOCALAPPDATA%\fluxing\` |
| Logs (no account data) | `~/.local/state/fluxing/` | `%LOCALAPPDATA%\fluxing\logs\` |
| Settings, per Fluxer profile | `~/.config/fluxer*/fluxing.json` and `<extension id>.json` | `%APPDATA%\fluxer*\` |

<details>
<summary><b>How it works</b></summary>

1. **Shim.** The installer moves the app archive `resources/app.asar` to `resources/fluxing/app.asar` and puts a very small archive in its place (`shim/`). The shim loads `loader/main.cjs`, then starts the original app. If the loader fails, the app starts as usual. An install made by fluxer-multiguild 1.0 is taken over (`system/apply.sh` knows both shims).
2. **Updates of Fluxer.** On Arch-based systems, a pacman hook puts the shim back after each Fluxer package update. On Windows, the shim is put back when Fluxer quits for an update, and at sign-in.
3. **Loader.** It reads `extensions/<id>/manifest.json`, starts each extension's main-process part (`start(ctx)`), and injects its page part and style into the app page.
4. **Page and main process.** The app page has no web storage and no IPC for plugins. The page sends its requests to the main process as console messages (`[fluxing:req] {…}`), and the main process answers with `executeJavaScript`.

</details>

<details>
<summary><b>Make an extension</b></summary>

Copy `template/` into a new repository, add Fluxing as a submodule, and edit the manifest:

```sh
git init my-extension && cd my-extension
git submodule add https://github.com/eurofutur/fluxing.git fluxing
cp -r fluxing/template/. .
```

- `extension/manifest.json`: `id`, `name`, `version` (x.y.z), `repo` (GitHub `owner/name`, for updates), `files`, and optionally `main`, `renderer`, `style`, `icon`, `diagnostics`. `renderer` and `style` take one file or a list of files; the list runs in order in one scope, so a large page part can be split by topic. The icon can be SVG, PNG, GIF or WebP (up to 512 KiB), animated or not.
- `extension/main.cjs`: `start(ctx)` runs in the main process. It gets:
  - `ctx.settings.read()` / `write()` (`<profile>/<id>.json`);
  - `ctx.handle(name, fn)` to answer the page;
  - `ctx.onPage(fn)`, `ctx.push(webContents, js)`, `ctx.pages()`;
  - `ctx.log(text)`, `ctx.profileDir`, `ctx.skipRisky`.
- `extension/renderer.js`: runs in the page, inside a function that receives `fluxing`. It gets:
  - `fluxing.request(name, args)`, which returns a promise;
  - `fluxing.registerSettings((container, ui) => …)` for the extension's page in Settings › Extensions;
  - `fluxing.say(fr, en)`;
  - `fluxing.risky('start' | 'done')` around a step that could break the app start.
- `install.sh` / `install.ps1`: call `fluxing/install.sh --extension "$HERE/extension"`. Fluxing is installed only when missing or older.
- Release: tag `vX.Y.Z` with the same version as the manifest. Fluxing finds it through the GitHub releases.

</details>

<details>
<summary><b>Development</b></summary>

```sh
node --test test/          # unit tests (Node >= 22.5)
node tools/pack-shim.mjs   # rebuild shim/app.asar after a change in shim/
```

No dependency and no build step. `shim/app.asar` is committed so that the installer needs only `bash`; a test checks that it matches its sources.

</details>

## License

AGPL-3.0-or-later. See `LICENSE`.
