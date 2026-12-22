'use strict';
// Fluxing: may this extension run? It runs only as the version that was
// reviewed for the catalog, byte for byte, and only when its manifest says in
// which world its page part runs.

const {digestDir} = require('./digest.cjs');

/**
 * What an extension can reach, from its manifest alone:
 *   computer  it has a main-process part, or a diagnostic that the doctor script
 *             runs: full Node.js, the whole computer
 *   app       its page part runs in the app's own world: accounts, app functions
 *   display   its page part runs in an isolated world: what the app shows
 */
function permissionsOf(manifest) {
	const list = [];
	if (manifest.main || manifest.diagnostics) list.push('computer');
	// Without a "world" (before Fluxing 1.2) the page part ran in the app's world.
	if (manifest.renderer) list.push(manifest.world === 'isolated' ? 'display' : 'app');
	else if (manifest.style) list.push('display');
	return list;
}

const samePermissions = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((name) => b.includes(name));

/**
 * Null when the extension may run, or why not:
 *   no-world        the manifest does not say "world" (made before Fluxing 1.2)
 *   not-in-catalog  nobody reviewed it
 *   version         the catalog has another version
 *   digest          its files are not the reviewed ones
 *   permissions     it reaches more, or less, than the catalog says
 * `dev` (FLUXING_DEV names it) skips all but the first.
 */
function checkExtension({manifest, dir, entry, dev = false}) {
	if (manifest.world == null) return 'no-world';
	if (dev) return null;

	if (!entry) return 'not-in-catalog';
	if (entry.version !== manifest.version) return 'version';

	let digest = null;
	try {
		digest = digestDir(dir, manifest);
	} catch {}
	if (digest !== entry.sha256) return 'digest';

	if (!samePermissions(permissionsOf(manifest), entry.permissions)) return 'permissions';

	return null;
}

module.exports = {checkExtension, permissionsOf, samePermissions};
