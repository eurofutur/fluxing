# How Fluxing works, and what it touches

1. **Shim.** The installer moves the app archive `resources/app.asar` to `resources/fluxing/app.asar` and puts a very small archive in its place (`shim/`). The shim loads `loader/main.cjs`, then starts the original app. If the loader fails, the app starts as usual. An installation made by fluxer-multiguild 1.0 is taken over.
2. **Updates of Fluxer.** On Arch-based systems, a pacman hook puts the shim back after each Fluxer package update. On Windows, the shim is put back when Fluxer quits for an update, and at sign-in. On other distributions with systemd (deb and rpm packages), a path unit, `fluxing-shim.path`, watches the app archive and puts the shim back when the package manager replaces it; this path is tested on a simulated update only, not yet on a real Debian or Fedora machine. For a Fluxer in your own directory (tar.gz), run `scripts/install.sh` again after a Fluxer update. The AppImage and the Flatpak are not supported.
3. **Loader.** It reads `extensions/<id>/manifest.json`, checks each extension against the catalog (see [Which extensions run](#which-extensions-run)), starts the main-process part of those that pass, and injects their page part and style into the app page.
4. **Worlds.** The page part of an extension runs in the app's own world (`"world": "main"`) or in an isolated world of its own (`"world": "isolated"`): the same page, but none of the app's variables (`window.electron`, the module loader) and none of the other extensions'. Each extension gets its own copy of the `fluxing` API (`loader/page/api.js`). The Extensions page itself is in the app's world; an extension draws its settings into an element that the page hands over with a DOM event, since an element crosses worlds and a function does not.
5. **Page and main process.** The app page has no web storage and no IPC for plugins. The page sends its requests to the main process as console messages (`[fluxing:req] {…}`), and the main process answers by running JavaScript in the world of the extension that asked. Each request carries a key that the main process made at start for that extension alone: a request with a wrong key gets no answer, so an extension cannot ask in the name of another one, nor in the name of Fluxing (install, switch, restart).

## Which extensions run

At each start, before anything of an extension is loaded, all of this must hold:

1. its id is in the catalog (the bundled one or the fetched one; for the same id, the higher version stays);
2. its installed version is the one the catalog names;
3. the digest of its files on the disk is the one the catalog names (so a file changed after the install is seen too);
4. its manifest says `world`;
5. what it can reach, worked out from its manifest, is what the catalog says.

Otherwise the extension is blocked: no main-process part, no page part, no style. Its card says why. `FLUXING_DEV=<id>[,<id>]` in the environment of Fluxer skips all but the fourth, for an extension under development.

What this does and does not do:

- A release that nobody reviewed does not install and does not run, even from a repository that is in the catalog.
- The check runs in the loader, with the rights of the user. It does not stop someone who can already write in your home directory: they can change the loader too.
- An isolated world is not a wall: the extension reads what the app shows and can click, and hostile code can get into the app's world (a script element with the page's nonce). It keeps honest code, and lazy hostile code, away from the accounts.
- In the app's own world, an extension can still watch the console and read the key of another extension of that world. The keys of the isolated worlds stay out of its reach.

| What | Linux | Windows |
| --- | --- | --- |
| Loader and extensions | `~/.local/share/fluxing/` | `%LOCALAPPDATA%\fluxing\` |
| Logs (no account data) | `~/.local/state/fluxing/` | `%LOCALAPPDATA%\fluxing\logs\` |
| Settings, per Fluxer profile | `~/.config/fluxer*/fluxing.json` and `<extension id>.json` | `%APPDATA%\fluxer*\` |

## Privacy and safety

> [!IMPORTANT]
> Extensions run inside Fluxer with the same rights as Fluxer. Read the code of what you install.

- **Network.** Fluxing makes three kinds of request, all over HTTPS to GitHub, and nothing else:
  - **Update check.** About 15 seconds after Fluxer starts, and when you press *Check for updates* or *Fetch extensions and updates*. At most once a day unless you press a button, two requests: `GET https://api.github.com/repos/eurofutur/fluxing/releases/latest` for Fluxing, and the catalog (next line) for the extensions. The repositories of the extensions are not asked.
  - **Catalog.** With the update check, and when you click *Fetch extensions and updates*: `GET https://raw.githubusercontent.com/eurofutur/fluxing/main/loader/catalog-2.json`. The list is kept in `fluxing.json` and merged with the bundled one; each entry is checked like a manifest (id, name, repository, version, digest, permissions).
  - **Download.** Only after you click *Update* or *Install*: `GET https://codeload.github.com/<owner>/<name>/tar.gz/refs/tags/<tag>`.
- **Repositories.** For an extension, only the repository that the catalog names is contacted, and only for the version that the catalog names. A release cannot change the repository of future updates.
- **What a download can install.** From the archive, Fluxing keeps only the folder it expects (`extension/` or `loader/`) and only the files that the manifest lists. It checks the id and the version, and for an extension the digest and the permissions that the catalog names. It swaps the folder in one step, and keeps the previous version until the new one has started. Nothing new runs before you restart Fluxer.
- **Requests from the page** are accepted from the app's own frame only, never from the sites the app embeds, and only with the key of the extension that asks.
- **Accounts.** When an extension that runs in the app's world asks (`fluxing.accounts`), Fluxing opens the app's local cache (`account-engine-cache.sqlite3`) read-only and gives it the accounts with their guilds, direct message channels, friends and requests. That file holds no token. Nothing is read when no extension asks.
- No telemetry. No token is read, and no account data is sent anywhere by Fluxing.
- `FLUXING=0` in the environment turns Fluxing off for one launch.
