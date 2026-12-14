'use strict';
// Prints what the catalog needs about an extension: its version, its digest and
// what it can reach. For the person who reviews a release.
// Usage: node tools/digest.cjs path/to/extension
const path = require('node:path');
const {readManifestDir} = require('../loader/common/manifest.cjs');
const {digestDir} = require('../loader/common/digest.cjs');
const {permissionsOf} = require('../loader/common/check.cjs');

const dir = path.resolve(process.argv[2] ?? '.');
const {manifest, missing} = readManifestDir(dir);
if (missing.length > 0) {
	console.error(`missing: ${missing.join(', ')}`);
	process.exit(1);
}
if (manifest.world == null && manifest.renderer) console.error('warning: the manifest has no "world": this extension will not run');

console.log(JSON.stringify({id: manifest.id, version: manifest.version, sha256: digestDir(dir, manifest), permissions: permissionsOf(manifest)}, null, '\t'));
