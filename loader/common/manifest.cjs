'use strict';
// Fluxing: the manifest.json of the loader and of every extension.
//
// {
//   "id": "fluxer-multiguild",           lower case letters, digits, dashes
//   "name": "Fluxer multiguild",
//   "description": "…",                  optional
//   "version": "1.1.0",                  x.y.z
//   "repo": "eurofutur/fluxer-multiguild", optional: GitHub owner/name, for updates
//   "main": "main.cjs",                  optional: main-process part, start(ctx)
//   "renderer": "renderer.js",           optional: page part; one file or a list, run in order in one scope
//   "style": "style.css",                optional; one file or a list
//   "world": "isolated",                 where the page part runs: "isolated" (its own world: the page,
//                                        not the app's variables) or "main" (the app's own world).
//                                        An extension without it does not run.
//   "icon": "icon.svg",                  optional: SVG, PNG, GIF or WebP, animated ones too (512 KiB max)
//   "diagnostics": "diagnostics.cjs",    optional: diagnose(profileDir) for the doctor script
//   "files": ["main.cjs", "page/a.js"]   every file of the extension but manifest.json; subfolders allowed
// }

const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
// A file, or a file in subfolders ("page/page.js"). Every part starts with a
// letter or a digit: no "..", no absolute path.
const FILE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}(\/[A-Za-z0-9][A-Za-z0-9._-]{0,127}){0,3}$/;
const REPO_PATTERN = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;
const MAX_FILES = 64;

class ManifestError extends Error {}

function parseVersion(text) {
	const match = /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(String(text ?? ''));
	return match ? match.slice(1).map(Number) : null;
}

/** Negative when a is older than b, 0 when equal, positive when newer. */
function compareVersions(a, b) {
	const x = parseVersion(a);
	const y = parseVersion(b);
	if (!x || !y) throw new ManifestError(`not a version: ${!x ? a : b}`);

	for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return x[i] - y[i];

	return 0;
}

function text(value, name, max) {
	if (typeof value !== 'string' || value.length === 0 || value.length > max) throw new ManifestError(`${name} is missing or too long`);
	return value;
}

/** Checks a parsed manifest and returns a clean copy of it. */
function validateManifest(value) {
	if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ManifestError('the manifest is not an object');

	const id = text(value.id, 'id', 64);
	if (!ID_PATTERN.test(id)) throw new ManifestError(`bad id: ${id}`);

	const version = text(value.version, 'version', 20);
	if (!parseVersion(version) || version.startsWith('v')) throw new ManifestError(`bad version: ${version}`);

	if (!Array.isArray(value.files) || value.files.length > MAX_FILES) throw new ManifestError('files must be a short list');
	const files = [];
	for (const file of value.files) {
		if (typeof file !== 'string' || !FILE_PATTERN.test(file) || file === 'manifest.json') throw new ManifestError(`bad file name: ${file}`);
		if (!files.includes(file)) files.push(file);
	}

	const clean = {id, name: text(value.name, 'name', 80), version, files};
	if (value.description != null) clean.description = text(value.description, 'description', 400);

	if (value.repo != null) {
		if (typeof value.repo !== 'string' || !REPO_PATTERN.test(value.repo)) throw new ManifestError(`bad repo: ${value.repo}`);
		clean.repo = value.repo;
	}

	for (const key of ['main', 'icon', 'diagnostics']) {
		if (value[key] == null) continue;
		if (!files.includes(value[key])) throw new ManifestError(`${key} is not in files: ${value[key]}`);
		clean[key] = value[key];
	}

	// The page part and the style may be split over several files.
	for (const key of ['renderer', 'style']) {
		if (value[key] == null) continue;
		const list = Array.isArray(value[key]) ? value[key] : [value[key]];
		for (const file of list) if (!files.includes(file)) throw new ManifestError(`${key} is not in files: ${file}`);
		if (list.length > 0) clean[key] = list;
	}

	if (value.world != null) {
		if (value.world !== 'isolated' && value.world !== 'main') throw new ManifestError(`bad world: ${value.world}`);
		clean.world = value.world;
	}

	if (value.shim != null) clean.shim = text(value.shim, 'shim', 64);

	return clean;
}

/** Reads and checks DIR/manifest.json; says which listed files are missing. */
function readManifestDir(dir) {
	const fs = require('node:fs');
	const path = require('node:path');

	const manifest = validateManifest(JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')));
	const missing = manifest.files.filter((file) => !fs.existsSync(path.join(dir, file)));

	return {manifest, missing};
}

module.exports = {ManifestError, compareVersions, parseVersion, readManifestDir, validateManifest, ID_PATTERN, REPO_PATTERN};
