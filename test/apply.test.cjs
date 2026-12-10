'use strict';
// Runs system/apply.sh on fake Fluxer installs.
const assert = require('node:assert/strict');
const {test} = require('node:test');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..');
const OLD_SHIM = 'old shim fluxer-multiguild-shim-v1';

function setup(files) {
	const base = fs.mkdtempSync(path.join(os.tmpdir(), 'fluxing-apply-'));
	const tool = path.join(base, 'tool');
	fs.mkdirSync(tool);
	fs.copyFileSync(path.join(root, 'system', 'apply.sh'), path.join(tool, 'apply.sh'));
	fs.copyFileSync(path.join(root, 'shim', 'app.asar'), path.join(tool, 'app.asar'));
	const install = path.join(base, 'fluxer');
	for (const [name, body] of Object.entries(files)) {
		fs.mkdirSync(path.dirname(path.join(install, name)), {recursive: true});
		fs.writeFileSync(path.join(install, name), body);
	}
	fs.mkdirSync(path.join(install, 'resources'), {recursive: true});
	fs.writeFileSync(path.join(tool, 'dirs.list'), `${install}\n`);
	const run = (...args) => execFileSync('bash', [path.join(tool, 'apply.sh'), ...args], {encoding: 'utf8'});
	const read = (name) => (fs.existsSync(path.join(install, name)) ? fs.readFileSync(path.join(install, name), 'utf8') : null);
	const exists = (name) => fs.existsSync(path.join(install, name));
	return {install, run, read, exists, shim: fs.readFileSync(path.join(tool, 'app.asar'), 'utf8')};
}

test('first install: the original moves to resources/fluxing and the shim takes its place', () => {
	const t = setup({'resources/app.asar': 'ORIGINAL'});
	t.run();
	assert.equal(t.read('resources/app.asar'), t.shim);
	assert.equal(t.read('resources/fluxing/app.asar'), 'ORIGINAL');
	assert.equal(fs.readlinkSync(path.join(t.install, 'resources', 'fluxing', 'app.asar.unpacked')), '../app.asar.unpacked');
	t.run();
	assert.equal(t.read('resources/fluxing/app.asar'), 'ORIGINAL', 'a second run keeps the original');
});

test('fluxer-multiguild 1.0 install: its saved original moves to the new place, never the old shim', () => {
	const t = setup({'resources/app.asar': OLD_SHIM, 'resources/fluxer-multiguild/app.asar': 'ORIGINAL'});
	t.run();
	assert.equal(t.read('resources/app.asar'), t.shim);
	assert.equal(t.read('resources/fluxing/app.asar'), 'ORIGINAL');
	assert.equal(t.exists('resources/fluxer-multiguild'), false);
});

test('fluxer-multiguild 1.0 install after a Fluxer update: the new original wins', () => {
	const t = setup({'resources/app.asar': 'NEW ORIGINAL', 'resources/fluxer-multiguild/app.asar': 'STALE'});
	t.run();
	assert.equal(t.read('resources/fluxing/app.asar'), 'NEW ORIGINAL');
	assert.equal(t.exists('resources/fluxer-multiguild'), false);
});

test('remove puts the original back, from the new or the old place', () => {
	const fresh = setup({'resources/app.asar': 'ORIGINAL'});
	fresh.run();
	fresh.run('--remove');
	assert.equal(fresh.read('resources/app.asar'), 'ORIGINAL');
	assert.equal(fresh.exists('resources/fluxing'), false);

	const old = setup({'resources/app.asar': OLD_SHIM, 'resources/fluxer-multiguild/app.asar': 'ORIGINAL'});
	old.run('--remove');
	assert.equal(old.read('resources/app.asar'), 'ORIGINAL');
	assert.equal(old.exists('resources/fluxer-multiguild'), false);
});

test('a removed package leaves nothing behind', () => {
	const t = setup({'resources/fluxing/app.asar': 'ORIGINAL', 'resources/fluxer-multiguild/app.asar': 'X'});
	t.run();
	assert.equal(t.exists('resources/fluxing'), false);
	assert.equal(t.exists('resources/fluxer-multiguild'), false);
});
