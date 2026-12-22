'use strict';
// Fluxing: checks GitHub for new releases and installs one when the user asks.
//
// Network use, all over HTTPS, nothing else:
// - check (at start, at most once a day per repository, and when the user asks):
//   GET https://api.github.com/repos/<owner>/<name>/releases/latest
// - install (only after a click): GET https://codeload.github.com/<owner>/<name>/tar.gz/refs/tags/<tag>
// - catalog (only after a click): GET https://raw.githubusercontent.com/<fluxing repo>/main/loader/catalog-2.json
// Only the repository written in the installed manifest (or in the bundled
// catalog for a new extension) is ever contacted.

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const {readTar} = require('./tar.cjs');
const {ManifestError, compareVersions, parseVersion, validateManifest, REPO_PATTERN} = require('../common/manifest.cjs');
const {digestFiles} = require('../common/digest.cjs');

// Fluxing 1.2 reads catalog.json, which stays on the last releases that run on
// it. Extensions that use the services of 1.3 are in this one.
const CATALOG_FILE = 'catalog-2.json';

const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const PERMISSIONS = ['computer', 'app', 'display'];

const CHECK_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 15000;

const MAX_ARCHIVE_BYTES = 20 * 1024 * 1024;
const MAX_CATALOG_BYTES = 256 * 1024;

const API_HEADERS = {'User-Agent': 'fluxing', Accept: 'application/vnd.github+json'};

class UpdateError extends Error {}

function checkRepo(repo) {
	if (typeof repo !== 'string' || !REPO_PATTERN.test(repo)) throw new UpdateError(`bad repository: ${repo}`);
}

/**
 * One GET to GitHub: no redirect, a time limit, an error for any answer but
 * success (and 404, when `allow404` says the caller handles it).
 */
async function githubGet(url, fetchImpl, {headers = {'User-Agent': 'fluxing'}, timeout = TIMEOUT_MS, allow404 = false} = {}) {
	const response = await fetchImpl(url, {headers, redirect: 'error', signal: AbortSignal.timeout(timeout)});

	if (allow404 && response.status === 404) return response;
	if (!response.ok) throw new UpdateError(`GitHub answered ${response.status}`);

	return response;
}

/** The latest release of a repository: {tag, version, url}, or null when it has none. */
async function latestRelease(repo, fetchImpl = fetch) {
	checkRepo(repo);

	const response = await githubGet(`https://api.github.com/repos/${repo}/releases/latest`, fetchImpl, {headers: API_HEADERS, allow404: true});
	if (response.status === 404) return null;

	const body = await response.json();
	const tag = typeof body?.tag_name === 'string' ? body.tag_name : null;
	if (!tag || !parseVersion(tag)) return null;

	const url = typeof body.html_url === 'string' && body.html_url.startsWith(`https://github.com/${repo}/`) ? body.html_url : `https://github.com/${repo}/releases`;

	return {tag, version: tag.replace(/^v/, ''), url};
}

/**
 * An entry of the catalog, checked like a manifest: {id, name, description,
 * repo, version, sha256, permissions}; null when it is not one. The version and
 * the digest are those of the reviewed release: nothing else installs or runs.
 */
function cleanCatalogEntry(entry) {
	try {
		const clean = validateManifest({...entry, files: []});
		if (!clean.repo) return null;

		if (typeof entry.sha256 !== 'string' || !SHA256_PATTERN.test(entry.sha256)) return null;
		if (!Array.isArray(entry.permissions) || entry.permissions.some((name) => !PERMISSIONS.includes(name))) return null;

		return {
			id: clean.id,
			name: clean.name,
			description: clean.description ?? '',
			repo: clean.repo,
			version: clean.version,
			sha256: entry.sha256,
			permissions: PERMISSIONS.filter((name) => entry.permissions.includes(name)),
		};
	} catch {
		return null;
	}
}

/** Two catalogs in one (the bundled one and the fetched one): for the same id, the higher version stays. */
function mergeCatalogs(...lists) {
	const byId = new Map();
	for (const entry of lists.flat()) {
		const known = byId.get(entry.id);
		if (!known || compareVersions(entry.version, known.version) > 0) byId.set(entry.id, entry);
	}
	return Array.from(byId.values());
}

/**
 * What the catalog offers for the installed extensions [{id, version}]:
 * {[id]: {latest, tag, url, newer}}. An extension updates to the reviewed
 * version only, so the catalog says it, not the extension's own repository.
 */
function catalogUpdates(items, catalog) {
	const results = {};
	for (const item of items) {
		const entry = catalog.find((other) => other.id === item.id);
		if (!entry) continue;

		let newer = false;
		try {
			newer = compareVersions(entry.version, item.version) > 0;
		} catch {}

		results[item.id] = {latest: entry.version, tag: `v${entry.version}`, url: `https://github.com/${entry.repo}/releases/tag/v${entry.version}`, newer};
	}
	return results;
}

/** The current catalog of the Fluxing repository (its main branch), so that new extensions show up before the next Fluxing release. */
async function fetchCatalog(repo, fetchImpl = fetch) {
	checkRepo(repo);

	const response = await githubGet(`https://raw.githubusercontent.com/${repo}/main/loader/${CATALOG_FILE}`, fetchImpl);

	const text = await response.text();
	if (text.length > MAX_CATALOG_BYTES) throw new UpdateError('the catalog is too large');

	let entries;
	try {
		entries = JSON.parse(text);
	} catch {
		throw new UpdateError('the catalog is not JSON');
	}

	if (!Array.isArray(entries)) throw new UpdateError('the catalog is not a list');
	return entries.map(cleanCatalogEntry).filter(Boolean);
}

/**
 * Checks every item {id, repo, version} that has a repository. Results are kept
 * in `cache` ({[repo]: {checkedAt, release}}) and reused for a day unless `force`.
 * Returns {[id]: {latest, url, newer}}; an item that could not be checked is left out.
 */
async function checkAll(items, {cache = {}, now = Date.now(), force = false, fetchImpl = fetch} = {}) {
	const results = {};
	for (const item of items) {
		if (!item.repo) continue;

		let entry = cache[item.repo];
		if (force || !entry || !(now - entry.checkedAt < CHECK_MAX_AGE_MS)) {
			try {
				entry = {checkedAt: now, release: await latestRelease(item.repo, fetchImpl)};
				cache[item.repo] = entry;
			} catch {
				continue;
			}
		}

		const release = entry.release;
		if (!release) continue;

		let newer = false;
		try {
			newer = compareVersions(release.version, item.version) > 0;
		} catch {}

		results[item.id] = {latest: release.version, tag: release.tag, url: release.url, newer};
	}

	return results;
}

/** Downloads the source archive of a tag and returns its entries. */
async function downloadRelease(repo, tag, fetchImpl = fetch) {
	checkRepo(repo);
	if (!parseVersion(tag)) throw new UpdateError(`bad tag: ${tag}`);

	const response = await githubGet(`https://codeload.github.com/${repo}/tar.gz/refs/tags/${encodeURIComponent(tag)}`, fetchImpl, {timeout: TIMEOUT_MS * 4});

	const packed = Buffer.from(await response.arrayBuffer());
	if (packed.length > MAX_ARCHIVE_BYTES) throw new UpdateError('the archive is too large');

	return readTar(zlib.gunzipSync(packed, {maxOutputLength: MAX_ARCHIVE_BYTES * 4}));
}

/**
 * Takes one folder ("extension" or "loader") out of the archive entries: its
 * manifest and the files it lists, nothing else. Checks the id, the version
 * and, when the catalog pins one, the digest.
 */
function pickRelease(entries, folder, {id, version, sha256}) {
	const files = new Map();
	for (const entry of entries) {
		if (entry.type !== 'file') continue;
		// GitHub puts everything in one top directory, "<name>-<tag>/".
		const parts = entry.name.split('/');
		if (parts.length < 3 || parts[1] !== folder) continue;
		files.set(parts.slice(2).join('/'), entry.data);
	}

	if (!files.has('manifest.json')) throw new UpdateError(`no ${folder}/manifest.json in the release`);

	let manifest;
	try {
		manifest = validateManifest(JSON.parse(files.get('manifest.json').toString('utf8')));
	} catch (error) {
		throw new UpdateError(`bad manifest in the release: ${error.message}`);
	}

	if (manifest.id !== id) throw new UpdateError(`the release is for ${manifest.id}, not ${id}`);
	if (version && manifest.version !== version) throw new UpdateError(`the release says ${manifest.version}, its tag ${version}`);

	const out = new Map([['manifest.json', files.get('manifest.json')]]);
	for (const name of manifest.files) {
		if (!files.has(name)) throw new UpdateError(`the release lacks ${name}`);
		out.set(name, files.get(name));
	}

	// The catalog pins a digest: only the reviewed files pass.
	if (sha256 && digestFiles(out) !== sha256) throw new UpdateError(`the release ${manifest.version} of ${id} is not the reviewed one (its files differ)`);

	return {manifest, files: out};
}

/**
 * Replaces a directory by the given files: written next to it first, then
 * swapped in one rename. The previous version stays in "<dir>.old".
 */
function replaceDirectory(target, files) {
	const fresh = `${target}.new`;
	const old = `${target}.old`;
	fs.rmSync(fresh, {recursive: true, force: true});
	fs.mkdirSync(fresh, {recursive: true, mode: 0o755});

	for (const [name, data] of files) {
		const file = path.join(fresh, name);
		fs.mkdirSync(path.dirname(file), {recursive: true, mode: 0o755});
		fs.writeFileSync(file, data, {mode: 0o644});
	}

	fs.rmSync(old, {recursive: true, force: true});
	if (fs.existsSync(target)) fs.renameSync(target, old);
	try {
		fs.renameSync(fresh, target);
	} catch (error) {
		if (fs.existsSync(old) && !fs.existsSync(target)) fs.renameSync(old, target);
		throw error;
	}
}

/** Downloads, checks and installs one release. Returns the new manifest. */
async function installRelease({repo, tag, folder, id, target, check, sha256, fetchImpl = fetch}) {
	const entries = await downloadRelease(repo, tag, fetchImpl);

	const picked = pickRelease(entries, folder, {id, version: tag.replace(/^v/, ''), sha256});
	if (check) check(picked.manifest);

	replaceDirectory(target, picked.files);
	return picked.manifest;
}

module.exports = {CATALOG_FILE, CHECK_MAX_AGE_MS, ManifestError, UpdateError, catalogUpdates, checkAll, cleanCatalogEntry, mergeCatalogs, downloadRelease, fetchCatalog, installRelease, latestRelease, pickRelease, replaceDirectory};
