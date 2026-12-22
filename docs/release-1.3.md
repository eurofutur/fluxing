# Fluxing 1.3: what changed, and why

- **The two extensions no longer have full access to the computer.** Multiguild 1.5.0 and MessageClickAction 1.1.0 have no main-process part. Fluxing does the little they needed: it keeps their settings, writes their log lines, and reads the app's account cache (read-only). They still run in the app's world, because they call the app's own functions (switch account, reply, delete…), so they still reach the accounts.
- **Icons instead of warnings.** What an extension can reach is one icon each on its card; the text shows on hover or keyboard focus. Full access to the computer stays amber.
- **Icons in the store.** An extension that is not installed yet shows its own icon.
- **A notice at start.** "Fluxing is on" shows at the top for a few seconds, once per start, with the number of extensions that run, and of those to check.
- **A second catalog file.** 1.3 reads `loader/catalog-2.json`. `loader/catalog.json` stays as it was, so that Fluxing 1.2 keeps running the releases it knows.

After the update, the installed extensions are blocked until you click *Install the reviewed version* on their cards, then restart. Settings are kept.

## Order of release

1. Merge Fluxing 1.3.0 and push its tag, without a GitHub release yet: nobody is offered the update.
2. In Multiguild and MessageClickAction, move the `fluxing` submodule to that tag, merge, check the digests with `tools/digest.cjs`, then tag `v1.5.0` and `v1.1.0`. The one-line install uses the submodule of the tag, so it must already be 1.3.
3. Publish the GitHub release of Fluxing `v1.3.0`: from then on, users get the update.
