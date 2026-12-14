# How Fluxing works, and what it touches

1. **Shim.** The installer moves the app archive `resources/app.asar` to `resources/fluxing/app.asar` and puts a very small archive in its place (`shim/`). The shim loads `loader/main.cjs`, then starts the original app. If the loader fails, the app starts as usual. An installation made by fluxer-multiguild 1.0 is taken over.
2. **Updates of Fluxer.** On Arch-based systems, a pacman hook puts the shim back after each Fluxer package update. On Windows, the shim is put back when Fluxer quits for an update, and at sign-in. On other distributions with systemd (deb and rpm packages), a path unit, `fluxing-shim.path`, watches the app archive and puts the shim back when the package manager replaces it; this path is tested on a simulated update only, not yet on a real Debian or Fedora machine. For a Fluxer in your own directory (tar.gz), run `scripts/install.sh` again after a Fluxer update. The AppImage and the Flatpak are not supported.
3. **Loader.** It reads `extensions/<id>/manifest.json`, starts each extension's main-process part, and injects its page part and style into the app page.
4. **Page and main process.** The app page has no web storage and no IPC for plugins. The page sends its requests to the main process as console messages (`[fluxing:req] {…}`), and the main process answers with `executeJavaScript`.

| What | Linux | Windows |
| --- | --- | --- |
| Loader and extensions | `~/.local/share/fluxing/` | `%LOCALAPPDATA%\fluxing\` |
| Logs (no account data) | `~/.local/state/fluxing/` | `%LOCALAPPDATA%\fluxing\logs\` |
| Settings, per Fluxer profile | `~/.config/fluxer*/fluxing.json` and `<extension id>.json` | `%APPDATA%\fluxer*\` |

## Privacy and safety

> [!IMPORTANT]
> Extensions run inside Fluxer with the same rights as Fluxer. Read the code of what you install.

- **Network.** Fluxing makes three kinds of request, all over HTTPS to GitHub, and nothing else:
  - **Update check.** About 15 seconds after Fluxer starts, and when you press *Check for updates*. At most once a day per repository: `GET https://api.github.com/repos/<owner>/<name>/releases/latest` for Fluxing and for each installed extension that names a repository.
  - **Download.** Only after you click *Update* or *Install*: `GET https://codeload.github.com/<owner>/<name>/tar.gz/refs/tags/<tag>`.
  - **Catalog.** Only after you click *Fetch extensions*: `GET https://raw.githubusercontent.com/eurofutur/fluxing/main/loader/catalog.json`. The list is kept in `fluxing.json` and shown with the bundled one; each entry is checked like a manifest (id, name, repository).
- **Repositories.** Only the repository written in the installed manifest is contacted (for a new extension, the one in the bundled catalog). A release cannot change the repository of future updates.
- **What a download can install.** From the archive, Fluxing keeps only the folder it expects (`extension/` or `loader/`) and only the files that the manifest lists. It checks the id and the version, swaps the folder in one step, and keeps the previous version until the new one has started. Nothing new runs before you restart Fluxer.
- **Requests from the page** are accepted from the app's own frame only, never from the sites the app embeds.
- No telemetry, no account data, no token is read or sent by Fluxing.
- `FLUXING=0` in the environment turns Fluxing off for one launch.
