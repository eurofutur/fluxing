'use strict';
// May an extension run? Only the reviewed version, byte for byte, with a "world".
const assert = require('node:assert/strict');
const {test} = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {checkExtension, permissionsOf} = require('../loader/common/check.cjs');
const {digestDir, digestFiles} = require('../loader/common/digest.cjs');
const {validateManifest} = require('../loader/common/manifest.cjs');
const {execFileSync} = require('node:child_process');

/** An installed extension in a temporary directory, and its catalog entry. */
function installed(extra = {}) {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fluxing-check-'));
	const manifest = validateManifest({id: 'demo', name: 'Demo', version: '1.2.0', repo: 'someone/demo', main: 'main.cjs', renderer: 'page.js', world: 'main', files: ['main.cjs', 'page.js'], ...extra});

	fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
	fs.writeFileSync(path.join(dir, 'main.cjs'), 'module.exports = {start() {}};');
	fs.writeFileSync(path.join(dir, 'page.js'), '// page');

	const entry = {id: 'demo', name: 'Demo', description: '', repo: 'someone/demo', version: manifest.version, sha256: digestDir(dir, manifest), permissions: permissionsOf(manifest)};
	return {dir, manifest, entry};
}

test('the digest is the same in Node and in a shell', () => {
	const {dir, manifest} = installed();
	const shell = execFileSync('bash', ['-c', 'cd "$1" && sha256sum main.cjs manifest.json page.js | sha256sum | cut -d" " -f1', 'sh', dir], {encoding: 'utf8'}).trim();
	assert.equal(digestDir(dir, manifest), shell);
	assert.notEqual(digestFiles(new Map([['a', Buffer.from('x')]])), digestFiles(new Map([['b', Buffer.from('x')]])), 'a file name is part of the digest');
});

test('what an extension can reach comes from its manifest', () => {
	assert.deepEqual(permissionsOf({main: 'main.cjs', renderer: ['a.js'], world: 'main'}), ['computer', 'app']);
	assert.deepEqual(permissionsOf({renderer: ['a.js'], world: 'isolated'}), ['display']);
	assert.deepEqual(permissionsOf({style: ['a.css'], world: 'isolated'}), ['display']);
	assert.deepEqual(permissionsOf({main: 'main.cjs', world: 'isolated'}), ['computer']);
	assert.deepEqual(permissionsOf({diagnostics: 'd.cjs', renderer: ['a.js'], world: 'main'}), ['computer', 'app'], 'the doctor script runs it with Node.js');
});

test('the reviewed version runs', () => {
	const t = installed();
	assert.equal(checkExtension(t), null);
});

test('an extension made before Fluxing 1.2 (no "world") does not run, even in developer mode', () => {
	const t = installed({world: undefined});
	assert.equal(checkExtension(t), 'no-world');
	assert.equal(checkExtension({...t, dev: true}), 'no-world');
});

test('an extension that nobody reviewed does not run', () => {
	const t = installed();
	assert.equal(checkExtension({...t, entry: undefined}), 'not-in-catalog');
});

test('another version than the reviewed one does not run', () => {
	const t = installed();
	assert.equal(checkExtension({...t, entry: {...t.entry, version: '1.3.0'}}), 'version');
	assert.equal(checkExtension({...t, entry: {...t.entry, version: '1.1.0'}}), 'version');
});

test('a file changed on the disk after the install blocks the extension', () => {
	const t = installed();
	fs.appendFileSync(path.join(t.dir, 'main.cjs'), '\n// one more line');
	assert.equal(checkExtension(t), 'digest');

	const gone = installed();
	fs.rmSync(path.join(gone.dir, 'page.js'));
	assert.equal(checkExtension(gone), 'digest');
});

test('an extension that reaches more than the catalog says does not run', () => {
	const t = installed();
	assert.equal(checkExtension({...t, entry: {...t.entry, permissions: ['display']}}), 'permissions');
});

test('developer mode (FLUXING_DEV) runs an extension without a review', () => {
	const t = installed();
	fs.appendFileSync(path.join(t.dir, 'main.cjs'), '\n// work in progress');
	assert.equal(checkExtension({...t, entry: undefined, dev: true}), null);
});

test('a manifest with an unknown world is refused', () => {
	assert.throws(() => validateManifest({id: 'demo', name: 'Demo', version: '1.0.0', files: [], world: 'window'}), /bad world/);
});
