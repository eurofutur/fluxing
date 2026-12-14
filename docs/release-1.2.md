# Fluxing 1.2: what changed, and why

Three changes, released together on 2026-12-14. This page is the summary; the details are in [How Fluxing works](internals.md) and [Making an extension](extensions.md).

| | Before | Now |
| --- | --- | --- |
| A Fluxer update on Debian, Ubuntu, Fedora | The shim was lost; run the install script again | A systemd unit puts it back |
| Which release of an extension installs | The latest one of its repository | The one reviewed for the catalog, checked file by file |
| Which extensions run | Every installed one | Only the reviewed release, unchanged on the disk |
| Where the page part of an extension runs | In the app's own world, always | In a world of its own, unless it asks for the app's |
| Who can ask the main process | Any extension, in any name | Each extension in its own name, with its own key |

## If you use Fluxing

1. Update Fluxing from *Settings › Extensions*, then restart Fluxer.
2. Your extensions are now **blocked**: they were made before 1.2. Each card says so and has a button, *Install the reviewed version*. Click it, then restart.
3. Each card now says what the extension can reach: the whole computer, the accounts and the app's functions, or only what the app shows.

An extension that is not in the catalog no longer runs, even if you installed it yourself with `get.sh owner/name`.

## If you make an extension

1. Add `"world"` to `extension/manifest.json`: `"isolated"` when the extension only changes what is on screen, `"main"` when it calls the app's own functions. Without it the extension does not run.
2. Tag the release, run `node fluxing/tools/digest.cjs extension`, and open a pull request on [`loader/catalog.json`](../loader/catalog.json) with the version, the digest and the permissions it prints.
3. While you write it, start Fluxer with `FLUXING_DEV=<id>` in the environment.

The API (`fluxing.request`, `registerSettings`, `ui`, `ctx.*`) did not change.

## 1. Fluxer updates on deb and rpm systems

On Arch, a pacman hook already put the shim back. Elsewhere nothing did. Now, where there is systemd and no pacman, the installer writes `fluxing-shim.path`: it watches `resources/app.asar` and starts `apply.sh` when the package manager replaces the file.

- `apply.sh` writes only what differs, so that it does not start itself again, and waits for a complete file before it moves anything (`--settle`).
- Files: `system/units.sh`, `system/apply.sh`, `scripts/install.sh`, `scripts/uninstall.sh`, `tools/doctor.cjs`.
- Not supported: the AppImage, the Flatpak. A Fluxer in your own directory still needs the install script after an update.

For comparison, Vencord puts itself back only where Discord lives in a directory it can write to (Windows, and the newer Linux layout in the home directory). For a system package it tells users to run its installer again.

## 2. The catalog names a release, not a repository

Before, the review was of a repository, once. A release published later installed with one click on *Update*.

Each catalog entry now carries `version`, `sha256` and `permissions`. The digest covers `manifest.json` and every file the manifest lists.

- *Install* and *Update* download that tag, and refuse it when the digest differs.
- At each start, an extension runs only when it is in the catalog, at that version, with that digest on the disk, with those permissions, and with a `world`. Otherwise nothing of it is loaded.
- Updates of extensions come from the catalog, fetched with the daily check. The repositories of the extensions are no longer asked.
- Files: `loader/common/digest.cjs`, `loader/common/check.cjs`, `loader/update/update.cjs`, `loader/main.cjs`, `tools/digest.cjs`, `scripts/get.sh`.

## 3. Worlds and keys

`"world": "isolated"` runs the page part in an isolated world: the same page, without `window.electron`, without the app's module loader, without the other extensions' variables. Each extension gets its own copy of the API (`loader/page/api.js`).

Each request to the main process carries a key made at start for one extension. Before, an extension could ask Fluxing to install, switch off or restart, in Fluxing's name.

## What this does not do

- **It is not a sandbox.** An extension with `main.cjs` has the whole computer; one in the app's world has the accounts. Both current extensions, Multiguild and MessageClickAction, need both. For them the protection is the review of each release.
- **An isolated world is not a wall.** The extension still reads what the app shows and can click. Hostile code can reach the app's world (a script element with the page's nonce).
- **The check runs with your rights.** Someone who can already write in your home directory can change the loader itself.

## Tested, and not

- 34 unit tests (`node --test test/`).
- In a copy of Fluxer canary: the older extensions are blocked and nothing of them loads; *Install the reviewed version* downloads, checks and installs Multiguild 1.4.1; the new versions run with their settings pages; the template runs in an isolated world; a forged request is refused; one changed byte blocks an extension.
- The systemd unit: on a simulated update only (a replaced file, and a deleted then slowly rewritten one). Not yet on a real Debian or Fedora machine.
- Windows: not run.
