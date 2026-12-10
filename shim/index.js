'use strict';
// Fluxing shim. Unofficial, not affiliated with Fluxer.
// Installed as resources/app.asar; the untouched original is moved to
// resources/fluxing/app.asar (same file name, so the app's own
// "app.asar" -> "app.asar.unpacked" path logic keeps working through a link).
// It restores the original app identity, loads the Fluxing loader (if any),
// then starts the original app. Any loader failure leaves the app unmodified.
const { app } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const MARKER = 'fluxing-shim-v1';
// fluxer-multiguild 1.0 kept the original in resources/fluxer-multiguild.
const original = ['fluxing', 'fluxer-multiguild']
	.map((name) => path.join(process.resourcesPath, name, 'app.asar'))
	.find((file) => fs.existsSync(path.join(file, 'package.json')));
if (!original) {
	console.error('[fluxing] the original app.asar is missing from resources/fluxing: reinstall Fluxer');
	app.exit(1);
	throw new Error('original app.asar missing');
}
const pkg = JSON.parse(fs.readFileSync(path.join(original, 'package.json'), 'utf8'));

app.setAppPath(original);
app.name = pkg.productName || pkg.name;
if (pkg.version) app.setVersion(pkg.version);
if (pkg.desktopName && typeof app.setDesktopName === 'function') app.setDesktopName(pkg.desktopName);

if (process.env.FLUXING !== '0' && process.env.FLUXER_MULTIGUILD !== '0') {
	// Same place as loader/paths.cjs.
	const dataHome =
		process.platform === 'win32'
			? process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
			: process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
	const loader = path.join(dataHome, 'fluxing', 'loader', 'main.cjs');
	try {
		if (fs.existsSync(loader)) require(loader).start({ app, marker: MARKER, originalPackage: pkg });
	} catch (error) {
		console.error('[fluxing] loader failed to load, continuing without it:', error);
	}
}

import(pathToFileURL(path.join(original, pkg.main)).href).catch((error) => {
	console.error('[fluxing] original app failed to start:', error);
	app.exit(1);
});
