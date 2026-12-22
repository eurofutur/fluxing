'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const {dataDir, logDir, profileParent} = require('../loader/common/paths.cjs');
const {validateManifest} = require('../loader/common/manifest.cjs');

test('Linux paths follow the XDG variables', () => {
	const env = {XDG_DATA_HOME: '/d', XDG_STATE_HOME: '/s', XDG_CONFIG_HOME: '/c'};
	assert.strictEqual(dataDir('linux', env), path.join('/d', 'fluxing'));
	assert.strictEqual(logDir('linux', env), path.join('/s', 'fluxing'));
	assert.strictEqual(profileParent('linux', env), '/c');
});

test('Windows paths are in the local and roaming application data', () => {
	const env = {LOCALAPPDATA: '/local', APPDATA: '/roaming'};
	assert.strictEqual(dataDir('win32', env), path.join('/local', 'fluxing'));
	assert.strictEqual(logDir('win32', env), path.join('/local', 'fluxing', 'logs'));
	assert.strictEqual(profileParent('win32', env), '/roaming');
});

test('the shim looks for the loader in the same place', () => {
	const shim = fs.readFileSync(path.join(__dirname, '..', 'shim', 'index.js'), 'utf8');
	assert.match(shim, /process\.env\.LOCALAPPDATA/);
	assert.match(shim, /XDG_DATA_HOME/);
	assert.match(shim, /'fluxing', 'loader', 'main\.cjs'/);
});

test('the loader manifest lists every loader file and names the current shim', () => {
	const dir = path.join(__dirname, '..', 'loader');
	const manifest = validateManifest(JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')));
	// Every file, subfolders included, as "page/page.js".
	const onDisk = fs
		.readdirSync(dir, {recursive: true, withFileTypes: true})
		.filter((entry) => entry.isFile())
		.map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
		// catalog.json is not shipped: Fluxing 1.2 fetches it from GitHub.
		.filter((name) => name !== 'manifest.json' && name !== 'catalog.json')
		.sort();
	assert.deepStrictEqual([...manifest.files].sort(), onDisk);
	assert.ok(fs.readFileSync(path.join(__dirname, '..', 'shim', 'index.js'), 'utf8').includes(`'${manifest.shim}'`));
});
