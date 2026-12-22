'use strict';
// Fluxing diagnostic. Prints counts and file states only, never account names,
// hosts, identifiers or message data.
// Run with Node >= 22.5 or with the Fluxer binary (ELECTRON_RUN_AS_NODE=1).

const fs = require('node:fs');
const path = require('node:path');
const {dataDir, logDir, profileParent} = require('../loader/common/paths.cjs');
const {readAccounts} = require('../loader/accounts/cache.cjs');
const {readManifestDir} = require('../loader/common/manifest.cjs');

const MARKER = 'fluxing-shim-v1';
const OLD_MARKER = 'fluxer-multiguild-shim-v1';
let failures = 0;
const ok = (text) => console.log(`  ok    ${text}`);
const bad = (text) => {
	failures++;
	console.log(`  FAIL  ${text}`);
};
const note = (text) => console.log(`  note  ${text}`);

function shimMarker(file) {
	try {
		if (fs.statSync(file).size >= 262144) return null;
		const data = fs.readFileSync(file);
		return data.includes(MARKER) ? MARKER : data.includes(OLD_MARKER) ? OLD_MARKER : null;
	} catch {
		return null;
	}
}

function checkInstall(dir) {
	console.log(`Fluxer install: ${dir}`);
	const resources = path.join(dir, 'resources');
	if (!fs.existsSync(path.join(resources, 'app.asar'))) return bad('resources/app.asar not found');
	const marker = shimMarker(path.join(resources, 'app.asar'));
	if (marker === MARKER) ok('shim is in place');
	else if (marker === OLD_MARKER) return bad('the fluxer-multiguild 1.0 shim is still there (run the install script again)');
	else return bad('shim is missing (run the install script again)');
	if (fs.existsSync(path.join(resources, 'fluxing', 'app.asar'))) ok('original app is kept');
	else bad('original app.asar is missing; reinstall the Fluxer package');
	if (fs.existsSync(path.join(resources, 'fluxing', 'app.asar.unpacked'))) ok('link to app.asar.unpacked works');
	else bad('link to app.asar.unpacked is broken');
	checkReapply(dir);
}

/** What puts the shim back after a Fluxer package update, for an install that belongs to root. */
function checkReapply(dir) {
	if (process.platform !== 'linux') return;
	try {
		if (fs.statSync(path.join(dir, 'resources')).uid !== 0) return note('your own install: after a Fluxer update, run the install script again');
	} catch {
		return;
	}

	const target = `${dir.replace(/^\//, '')}/resources/app.asar`;
	const reads = (file) => {
		try {
			return fs.readFileSync(file, 'utf8');
		} catch {
			return '';
		}
	};

	if (reads('/etc/pacman.d/hooks/fluxing.hook').includes(`Target = ${target}`)) return ok('pacman hook puts the shim back after a Fluxer update');

	if (reads('/etc/systemd/system/fluxing-shim.path').includes(`PathChanged=/${target}`)) {
		let state = 'unknown';
		try {
			state = require('node:child_process').execFileSync('systemctl', ['is-active', 'fluxing-shim.path'], {encoding: 'utf8'}).trim();
		} catch (error) {
			state = String(error.stdout ?? '').trim() || 'unknown';
		}
		if (state === 'active') return ok('systemd unit puts the shim back after a Fluxer update');
		return bad(`the systemd unit fluxing-shim.path is ${state} (run the install script again)`);
	}

	note('nothing puts the shim back after a Fluxer update: run the install script again after each one');
}


for (const dir of process.argv.slice(2)) checkInstall(dir);

const root = dataDir();
console.log(`Fluxing: ${root}`);
let extensions = [];
try {
	const {manifest, missing} = readManifestDir(path.join(root, 'loader'));
	if (missing.length === 0) ok(`loader ${manifest.version}`);
	else bad(`loader ${manifest.version}: missing ${missing.join(', ')}`);
} catch (error) {
	bad(`loader not installed or broken: ${error.message}`);
}
try {
	for (const name of fs.readdirSync(path.join(root, 'extensions')).sort()) {
		if (name.endsWith('.new') || name.endsWith('.old')) continue;
		const dir = path.join(root, 'extensions', name);
		try {
			const {manifest, missing} = readManifestDir(dir);
			if (manifest.id !== name) bad(`extension ${name}: its manifest says ${manifest.id}`);
			else if (missing.length > 0) bad(`extension ${manifest.id} ${manifest.version}: missing ${missing.join(', ')}`);
			else {
				ok(`extension ${manifest.id} ${manifest.version}`);
				extensions.push({dir, manifest});
			}
		} catch (error) {
			bad(`extension ${name}: ${error.message}`);
		}
	}
} catch {}
if (extensions.length === 0) note('no extension installed');

const configHome = profileParent();
let profiles = [];
try {
	profiles = fs
		.readdirSync(configHome)
		.filter((name) => /^fluxer/i.test(name))
		.map((name) => path.join(configHome, name))
		.filter((dir) => fs.existsSync(path.join(dir, 'account-engine-cache.sqlite3')));
} catch {}
if (profiles.length === 0) note('no Fluxer profile found (start Fluxer once and sign in)');
for (const profile of profiles) {
	console.log(`Fluxer profile: ${path.basename(profile)}`);
	try {
		const accounts = readAccounts(profile);
		ok(`account cache readable: ${accounts.length} account(s), ${accounts.reduce((sum, account) => sum + account.guilds.length, 0)} guild(s)`);
	} catch (error) {
		bad(`account cache unreadable: ${error.message}`);
	}
	let disabled = [];
	try {
		disabled = JSON.parse(fs.readFileSync(path.join(profile, 'fluxing.json'), 'utf8')).disabled ?? [];
	} catch {}
	for (const {dir, manifest} of extensions) {
		if (disabled.includes(manifest.id)) {
			note(`${manifest.id}: turned off in this profile`);
			continue;
		}
		if (!manifest.diagnostics) continue;
		try {
			for (const result of require(path.join(dir, manifest.diagnostics)).diagnose(profile)) {
				const text = `${manifest.id}: ${result.text}`;
				if (result.status === 'ok') ok(text);
				else if (result.status === 'fail') bad(text);
				else note(text);
			}
		} catch (error) {
			bad(`${manifest.id}: diagnostic failed: ${error.message}`);
		}
	}
}

try {
	for (const name of fs.readdirSync(logDir())) {
		const lines = fs.readFileSync(path.join(logDir(), name), 'utf8').trim().split('\n');
		console.log(`Last log line (${name}): ${lines[lines.length - 1]}`);
	}
} catch {}

console.log(failures === 0 ? 'Result: everything looks fine.' : `Result: ${failures} problem(s) found.`);
process.exit(failures === 0 ? 0 : 1);
