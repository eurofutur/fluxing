'use strict';
// Fluxing: the signed-in accounts, for the extensions that ask (fluxing.accounts).
// The loader reads the app's cache for them, read-only, so that an extension
// does not need a main-process part, and the whole computer with it, for that.
// Nothing is read before an extension asks for the first time.

const fs = require('node:fs');
const {CACHE_FILE, readAccounts} = require('./cache.cjs');

const DEBOUNCE_MS = 1500;

/** onChange({accounts, error}) is called when the cache changed after a first read(). */
function createAccounts({profileDir, log, onChange, debounce = DEBOUNCE_MS}) {
	let last = null;
	let lastText = null;
	let timer = null;
	let watcher = null;

	const load = () => {
		try {
			return {accounts: readAccounts(profileDir()), error: null};
		} catch (error) {
			return {accounts: [], error: String(error?.message ?? error)};
		}
	};

	/** Reads again; tells the others only when something is different. */
	const refresh = () => {
		const next = load();
		const text = JSON.stringify(next);
		if (text === lastText) return;

		if (next.error && next.error !== last?.error) log(`accounts unreadable: ${next.error}`);

		const first = lastText === null;
		last = next;
		lastText = text;
		if (!first) onChange(next);
	};

	const watch = () => {
		if (watcher) return;
		try {
			watcher = fs.watch(profileDir(), (_event, name) => {
				if (!name || !String(name).startsWith(CACHE_FILE)) return;
				clearTimeout(timer);
				timer = setTimeout(refresh, debounce);
			});
			watcher.on('error', () => {
				watcher = null;
			});
		} catch (error) {
			log(`cannot watch the accounts: ${error?.message ?? error}`);
		}
	};

	return {
		read() {
			watch();
			refresh();
			return last;
		},

		close() {
			clearTimeout(timer);
			watcher?.close();
			watcher = null;
		},
	};
}

module.exports = {createAccounts};
