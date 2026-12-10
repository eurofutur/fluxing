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
