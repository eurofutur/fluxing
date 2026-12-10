'use strict';
// Fluxing: where it keeps its files, per operating system.
// The shim (shim/index.js) has its own copy of dataDir: keep them the same.

const os = require('node:os');
const path = require('node:path');

/** Windows: everything lives in %LOCALAPPDATA%\fluxing. */
function windowsHome(env) {
	return path.join(env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'fluxing');
}

/** The directory that holds loader/ and extensions/. */
function dataDir(platform = process.platform, env = process.env) {
	if (platform === 'win32') return windowsHome(env);
	return path.join(env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'fluxing');
}

/** The directory of the log files. */
function logDir(platform = process.platform, env = process.env) {
	if (platform === 'win32') return path.join(windowsHome(env), 'logs');
	return path.join(env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state'), 'fluxing');
}

/** The directory in which each Fluxer build keeps its profile directory. */
function profileParent(platform = process.platform, env = process.env) {
	if (platform === 'win32') return env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
	return env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
}

module.exports = {dataDir, logDir, profileParent};
