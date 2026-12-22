'use strict';
const assert = require('node:assert/strict');
const {test} = require('node:test');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const {compareVersions, validateManifest} = require('../loader/common/manifest.cjs');
const {readTar} = require('../loader/update/tar.cjs');
const {catalogUpdates, checkAll, fetchCatalog, installRelease, mergeCatalogs, pickRelease, UpdateError} = require('../loader/update/update.cjs');
const {digestFiles} = require('../loader/common/digest.cjs');

const MANIFEST = {id: 'demo', name: 'Demo', version: '1.2.0', repo: 'someone/demo', main: 'main.cjs', files: ['main.cjs', 'style.css']};

/** A .tar.gz laid out like the archives GitHub makes for a tag. */
function archive(files) {
	const base = fs.mkdtempSync(path.join(os.tmpdir(), 'fluxing-tar-'));
	const top = path.join(base, 'demo-1.2.0');
	for (const [name, body] of Object.entries(files)) {
		fs.mkdirSync(path.dirname(path.join(top, name)), {recursive: true});
		fs.writeFileSync(path.join(top, name), body);
	}
	return execFileSync('tar', ['-czf', '-', '-C', base, 'demo-1.2.0']);
}

const good = {
	'extension/manifest.json': JSON.stringify(MANIFEST),
	'extension/main.cjs': 'module.exports = {};',
	'extension/style.css': 'a {}',
	'extension/extra.js': 'not listed',
	'README.md': 'readme',
};

test('versions compare as numbers', () => {
	assert.ok(compareVersions('1.10.0', '1.9.3') > 0);
	assert.equal(compareVersions('v1.0.0', '1.0.0'), 0);
	assert.ok(compareVersions('0.9.9', '1.0.0') < 0);
});

test('a manifest with an unsafe file name or an unknown main is refused', () => {
	assert.throws(() => validateManifest({...MANIFEST, files: ['../x']}));
	assert.throws(() => validateManifest({...MANIFEST, files: ['a/../b.js']}));
	assert.throws(() => validateManifest({...MANIFEST, files: ['/etc/b.js']}));
	assert.throws(() => validateManifest({...MANIFEST, files: ['a/.hidden/b.js']}));
	assert.deepEqual(validateManifest({...MANIFEST, files: ['main.cjs', 'page/b.js']}).files, ['main.cjs', 'page/b.js']);
	assert.throws(() => validateManifest({...MANIFEST, main: 'other.cjs'}));
	assert.throws(() => validateManifest({...MANIFEST, id: 'Bad Id'}));
	assert.deepEqual(validateManifest(MANIFEST).files, ['main.cjs', 'style.css']);
	assert.deepEqual(validateManifest({...MANIFEST, renderer: ['main.cjs', 'style.css']}).renderer, ['main.cjs', 'style.css']);
	assert.deepEqual(validateManifest({...MANIFEST, style: 'style.css'}).style, ['style.css']);
	assert.throws(() => validateManifest({...MANIFEST, renderer: ['nope.js']}));
});

test('readTar reads a GitHub-like archive', () => {
	const entries = readTar(zlib.gunzipSync(archive(good)));
	const names = entries.filter((e) => e.type === 'file').map((e) => e.name).sort();
	assert.ok(names.includes('demo-1.2.0/extension/main.cjs'));
	assert.equal(entries.find((e) => e.name === 'demo-1.2.0/extension/style.css').data.toString(), 'a {}');
});

test('pickRelease keeps the manifest and its listed files only, and checks id and version', () => {
	const entries = readTar(zlib.gunzipSync(archive(good)));
	const picked = pickRelease(entries, 'extension', {id: 'demo', version: '1.2.0'});
	assert.deepEqual([...picked.files.keys()].sort(), ['main.cjs', 'manifest.json', 'style.css']);
	assert.throws(() => pickRelease(entries, 'extension', {id: 'other', version: '1.2.0'}), UpdateError);
	assert.throws(() => pickRelease(entries, 'extension', {id: 'demo', version: '1.3.0'}), UpdateError);
	const {['extension/style.css']: _, ...withoutStyle} = good;
	const missing = readTar(zlib.gunzipSync(archive(withoutStyle)));
	assert.throws(() => pickRelease(missing, 'extension', {id: 'demo', version: '1.2.0'}), /lacks style\.css/);
});

test('installRelease swaps the directory and keeps the previous version', async () => {
	const target = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fluxing-target-')), 'demo');
	fs.mkdirSync(target);
	fs.writeFileSync(path.join(target, 'main.cjs'), 'old');
	const body = archive(good);
	const urls = [];
	const fetchImpl = async (url) => {
		urls.push(url);
		return new Response(body, {status: 200});
	};
	const manifest = await installRelease({repo: 'someone/demo', tag: 'v1.2.0', folder: 'extension', id: 'demo', target, fetchImpl});
	assert.equal(manifest.version, '1.2.0');
	assert.deepEqual(urls, ['https://codeload.github.com/someone/demo/tar.gz/refs/tags/v1.2.0']);
	assert.equal(fs.readFileSync(path.join(target, 'main.cjs'), 'utf8'), 'module.exports = {};');
	assert.equal(fs.existsSync(path.join(target, 'extra.js')), false);
	assert.equal(fs.readFileSync(path.join(`${target}.old`, 'main.cjs'), 'utf8'), 'old');
});

test('checkAll asks GitHub once a day per repository and says when a release is newer', async () => {
	let calls = 0;
	const fetchImpl = async (url) => {
		calls += 1;
		assert.equal(url, 'https://api.github.com/repos/someone/demo/releases/latest');
		return Response.json({tag_name: 'v1.3.0', html_url: 'https://github.com/someone/demo/releases/tag/v1.3.0'});
	};
	const cache = {};
	const items = [{id: 'demo', repo: 'someone/demo', version: '1.2.0'}, {id: 'local', version: '1.0.0'}];
	const first = await checkAll(items, {cache, now: 1000, fetchImpl});
	assert.deepEqual(first.demo, {latest: '1.3.0', tag: 'v1.3.0', url: 'https://github.com/someone/demo/releases/tag/v1.3.0', newer: true});
	assert.equal(first.local, undefined);
	await checkAll(items, {cache, now: 2000, fetchImpl});
	assert.equal(calls, 1);
	await checkAll(items, {cache, now: 2000, force: true, fetchImpl});
	assert.equal(calls, 2);
	const offline = await checkAll(items, {cache: {}, fetchImpl: async () => {
		throw new Error('offline');
	}});
	assert.deepEqual(offline, {});
});

test('the fetched catalog keeps only entries that name a repository and a reviewed release', async () => {
	const sha256 = 'a'.repeat(64);
	const reviewed = {version: '1.2.0', sha256, permissions: ['display', 'computer']};
	const body = JSON.stringify([
		{id: 'demo', name: 'Demo', description: 'A demo.', repo: 'someone/demo', extra: 'dropped', ...reviewed},
		{id: 'no-repo', name: 'No repository', ...reviewed},
		{id: 'Bad Id', name: 'Bad', repo: 'someone/bad', ...reviewed},
		{id: 'old-format', name: 'Before 1.2', repo: 'someone/old'},
		{id: 'no-digest', name: 'No digest', repo: 'someone/x', version: '1.0.0', permissions: []},
		{id: 'bad-digest', name: 'Bad digest', repo: 'someone/x', ...reviewed, sha256: 'ABC'},
		{id: 'bad-permission', name: 'Bad permission', repo: 'someone/x', ...reviewed, permissions: ['root']},
		'not an object',
	]);
	const urls = [];
	const fetchImpl = async (url) => {
		urls.push(url);
		return new Response(body, {status: 200});
	};
	const entries = await fetchCatalog('eurofutur/fluxing', fetchImpl);
	assert.deepEqual(urls, ['https://raw.githubusercontent.com/eurofutur/fluxing/main/loader/catalog-2.json']);
	assert.deepEqual(entries, [{id: 'demo', name: 'Demo', description: 'A demo.', repo: 'someone/demo', version: '1.2.0', sha256, permissions: ['computer', 'display']}]);
	await assert.rejects(fetchCatalog('eurofutur/fluxing', async () => new Response('{}', {status: 200})), UpdateError);
	await assert.rejects(fetchCatalog('eurofutur/fluxing', async () => new Response('', {status: 500})), UpdateError);
	await assert.rejects(fetchCatalog('bad repo', fetchImpl), UpdateError);
});

test('installRelease keeps the subfolders that the manifest lists', async () => {
	const nested = {...MANIFEST, files: ['main.cjs', 'page/page.js']};
	const body = archive({
		'extension/manifest.json': JSON.stringify(nested),
		'extension/main.cjs': 'module.exports = {};',
		'extension/page/page.js': 'page',
		'extension/page/extra.js': 'not listed',
	});
	const target = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fluxing-target-')), 'demo');
	await installRelease({repo: 'someone/demo', tag: 'v1.2.0', folder: 'extension', id: 'demo', target, fetchImpl: async () => new Response(body, {status: 200})});
	assert.equal(fs.readFileSync(path.join(target, 'page', 'page.js'), 'utf8'), 'page');
	assert.equal(fs.existsSync(path.join(target, 'page', 'extra.js')), false);
});

test('a pinned digest lets only the reviewed files in', async () => {
	const picked = pickRelease(readTar(zlib.gunzipSync(archive(good))), 'extension', {id: 'demo', version: '1.2.0'});
	const sha256 = digestFiles(picked.files);

	const base = fs.mkdtempSync(path.join(os.tmpdir(), 'fluxing-pin-'));
	const target = path.join(base, 'demo');
	const serve = (files) => async () => new Response(archive(files), {status: 200});

	// The reviewed release installs. A file that the manifest does not list is not part of the digest.
	await installRelease({repo: 'someone/demo', tag: 'v1.2.0', folder: 'extension', id: 'demo', target, sha256, fetchImpl: serve({...good, 'extension/extra.js': 'changed'})});
	assert.equal(fs.readFileSync(path.join(target, 'main.cjs'), 'utf8'), 'module.exports = {};');

	// The same tag with one changed file does not, and what was installed stays.
	const tampered = {...good, 'extension/main.cjs': 'module.exports = {evil: true};'};
	await assert.rejects(installRelease({repo: 'someone/demo', tag: 'v1.2.0', folder: 'extension', id: 'demo', target, sha256, fetchImpl: serve(tampered)}), /not the reviewed one/);
	assert.equal(fs.readFileSync(path.join(target, 'main.cjs'), 'utf8'), 'module.exports = {};');
});

test('the catalog says which version an extension updates to; the higher of two catalogs stays', () => {
	const entry = (version) => ({id: 'demo', name: 'Demo', description: '', repo: 'someone/demo', version, sha256: 'a'.repeat(64), permissions: []});

	assert.equal(mergeCatalogs([entry('1.3.0')], [entry('1.2.0')])[0].version, '1.3.0', 'a bundled entry newer than the fetched one stays');
	assert.equal(mergeCatalogs([entry('1.2.0')], [entry('1.3.0')])[0].version, '1.3.0');
	assert.equal(mergeCatalogs([entry('1.2.0')], []).length, 1);

	const updates = catalogUpdates([{id: 'demo', version: '1.2.0'}, {id: 'unknown', version: '1.0.0'}], [entry('1.3.0')]);
	assert.deepEqual(updates, {demo: {latest: '1.3.0', tag: 'v1.3.0', url: 'https://github.com/someone/demo/releases/tag/v1.3.0', newer: true}});
	assert.equal(catalogUpdates([{id: 'demo', version: '1.3.0'}], [entry('1.3.0')]).demo.newer, false);
});

test('the bundled catalog is valid, every entry has its icon, and the one of 1.2 stays readable', () => {
	const fs = require('node:fs');
	const path = require('node:path');
	const {CATALOG_FILE, cleanCatalogEntry} = require('../loader/update/update.cjs');
	const loader = path.join(__dirname, '..', 'loader');
	const manifest = JSON.parse(fs.readFileSync(path.join(loader, 'manifest.json'), 'utf8'));

	for (const file of [CATALOG_FILE, 'catalog.json']) {
		const entries = JSON.parse(fs.readFileSync(path.join(loader, file), 'utf8'));
		assert.ok(entries.length > 0 && entries.every((entry) => cleanCatalogEntry(entry)), file);
		for (const entry of entries) assert.ok(manifest.files.includes(`icons/${entry.id}.svg`), `icon of ${entry.id}`);
	}
	for (const file of manifest.files) assert.ok(fs.existsSync(path.join(loader, file)), file);
});
