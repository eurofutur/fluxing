'use strict';
// Fluxing loader, main-process side. Unofficial, not affiliated with Fluxer.
// Loaded by the shim before the original app starts. It loads the installed
// extensions, puts their page part into the app page, and passes messages
// between the page and the extensions. Its only network use is the update
// check and, after a click, the update download (see update/update.cjs).

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const {dataDir, logDir} = require('./common/paths.cjs');
const {readManifestDir} = require('./common/manifest.cjs');
const {checkExtension, permissionsOf, samePermissions} = require('./common/check.cjs');
const update = require('./update/update.cjs');
const {createAccounts} = require('./accounts/service.cjs');

const APP_ORIGIN = 'fluxer-app://app/';
const LOG_LIMIT_BYTES = 256 * 1024;

const STATE_FILE = 'fluxing.json';
const RISKY_MARKER_FILE = 'fluxing.loading';

const REQUEST_PREFIX = '[fluxing:req] ';
const RISKY_PREFIX = '[fluxing:risky] ';

const CHECK_DELAY_MS = 15000;

// What an extension may keep in its settings file, and write in the log at once.
const MAX_SETTINGS_BYTES = 256 * 1024;
const MAX_LOG_LENGTH = 2000;

// The isolated worlds of the extensions start here (Electron keeps the lower numbers).
const FIRST_WORLD_ID = 1000;
const GITHUB_PAGE = /^https:\/\/github\.com\/[A-Za-z0-9-]+\/[A-Za-z0-9._-]+(\/[A-Za-z0-9._\/-]*)?$/;

function createLogger(appName) {
	const dir = logDir();
	const file = path.join(dir, `${appName}.log`);

	return (message) => {
		try {
			fs.mkdirSync(dir, {recursive: true});
			if (fs.existsSync(file) && fs.statSync(file).size > LOG_LIMIT_BYTES) fs.truncateSync(file, 0);
			fs.appendFileSync(file, `${new Date().toISOString()} ${message}\n`);
		} catch {}
	};
}

function readJson(file, fallback) {
	try {
		return JSON.parse(fs.readFileSync(file, 'utf8'));
	} catch {
		return fallback;
	}
}

function writeJson(file, value) {
	fs.writeFileSync(`${file}.tmp`, JSON.stringify(value), {mode: 0o600});
	fs.renameSync(`${file}.tmp`, file);
}

function readManifest(dir) {
	const {manifest, missing} = readManifestDir(dir);
	if (missing.length > 0) throw new Error(`missing ${missing.join(', ')}`);
	return manifest;
}

/** The installed extensions: one directory per extension, named after its id. */
function discoverExtensions(root, log) {
	const found = [];

	let names = [];
	try {
		names = fs.readdirSync(root);
	} catch {
		return found;
	}

	for (const name of names.sort()) {
		if (name.endsWith('.new') || name.endsWith('.old')) continue;

		const dir = path.join(root, name);
		try {
			const manifest = readManifest(dir);
			if (manifest.id !== name) throw new Error(`the directory must be named ${manifest.id}`);
			found.push({dir, manifest});
		} catch (error) {
			log(`extension ${name} skipped: ${error.message}`);
		}
	}

	return found;
}

const ICON_TYPES = {'.svg': 'image/svg+xml', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp'};

const iconCache = new Map();

/** An icon (animated ones too: SVG, GIF, WebP) as a data address, for the Extensions page. Read once. */
function iconData(dir, file) {
	if (!file) return null;

	const key = path.join(dir, file);
	if (iconCache.has(key)) return iconCache.get(key);

	const data = readIcon(key, file);
	iconCache.set(key, data);
	return data;
}

function readIcon(key, file) {
	try {
		const data = fs.readFileSync(key);
		if (data.length > 512 * 1024) return null;

		const type = ICON_TYPES[path.extname(file).toLowerCase()] ?? null;
		return type ? `data:${type};base64,${data.toString('base64')}` : null;
	} catch {
		return null;
	}
}

/**
 * Windows only. A Fluxer update replaces the whole app directory, and the shim
 * with it. When Fluxer quits, a small hidden script watches that directory for
 * two minutes and puts the shim back as soon as a new app version appears.
 */
function watchForUpdateOnQuit(app, log) {
	if (process.platform !== 'win32') return;

	const script = path.join(dataDir(), 'system', 'apply.ps1');
	if (!fs.existsSync(script)) return;

	const root = path.dirname(path.dirname(process.execPath));

	app.on('will-quit', () => {
		try {
			const {spawn} = require('node:child_process');
			const child = spawn(
				'powershell.exe',
				['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', script, '-Watch', '-Root', root],
				{detached: true, stdio: 'ignore', windowsHide: true},
			);
			child.unref();
		} catch (error) {
			log(`could not start the update watcher: ${error.message}`);
		}
	});
}

function start({app, marker}) {
	const log = createLogger(app.getName());
	watchForUpdateOnQuit(app, log);

	const loader = readManifest(__dirname);
	const bundledCatalog = (readJson(path.join(__dirname, update.CATALOG_FILE), []) || []).map(update.cleanCatalogEntry).filter(Boolean);
	const extensionsRoot = path.join(dataDir(), 'extensions');

	// --- Saved state: switches, update cache, fetched catalog ---

	const profile = () => app.getPath('userData');
	const statePath = () => path.join(profile(), STATE_FILE);
	const saved = readJson(statePath(), {});

	const state = {
		disabled: Array.isArray(saved?.disabled) ? saved.disabled.filter((id) => typeof id === 'string') : [],
		updateCache: saved?.updateCache && typeof saved.updateCache === 'object' && !Array.isArray(saved.updateCache) ? saved.updateCache : {},
		// The catalog fetched with the "Fetch extensions and updates" button: {fetchedAt, entries}.
		catalogCache: Array.isArray(saved?.catalogCache?.entries) ? {fetchedAt: Number(saved.catalogCache.fetchedAt) || 0, entries: saved.catalogCache.entries.map(update.cleanCatalogEntry).filter(Boolean)} : null,
	};

	// The bundled catalog and the fetched one. For the same id the higher version
	// stays: after an update of Fluxing, the bundled one may be the newer of the two.
	const catalog = () => update.mergeCatalogs(bundledCatalog, state.catalogCache?.entries ?? []);

	// Extensions under development: FLUXING_DEV=id[,id] lets them run without a
	// review. An environment variable, so that nothing in the page can set it.
	const devIds = String(process.env.FLUXING_DEV ?? '').split(',').map((id) => id.trim()).filter(Boolean);

	const saveState = () => {
		try {
			writeJson(statePath(), {disabled: state.disabled, updateCache: state.updateCache, catalogCache: state.catalogCache});
		} catch (error) {
			log(`cannot save ${STATE_FILE}: ${error.message}`);
		}
	};

	// The switch of an extension, as the user left it (it takes effect at the next start).
	const switchedOn = (id) => !state.disabled.includes(id);

	// --- What changed in this start (kept in memory: a restart clears it) ---

	let updates = {};

	// Installed or updated since this start: they take effect at the next one.
	const installedThisStart = new Set();

	// Safety net. An extension can ask the app's module loader for app functions;
	// asked too early, this breaks the app start. The page writes a marker just
	// before and removes it just after; a marker left by a previous start means
	// that start did not survive, so this start skips the step for that extension.
	const riskyMarkerPath = () => path.join(profile(), RISKY_MARKER_FILE);
	let skipRisky = null;

	const riskySkipped = () => {
		if (skipRisky === null) {
			skipRisky = [];

			try {
				skipRisky = fs.readFileSync(riskyMarkerPath(), 'utf8').split('\n').filter(Boolean);
				fs.rmSync(riskyMarkerPath(), {force: true});
				log(`the previous start stopped in a risky step of ${skipRisky.join(', ')}: skipped for this start`);
			} catch {}

			// fluxer-multiguild 1.0 left its own marker.
			const legacy = path.join(profile(), 'fluxer-multiguild.loading');
			if (fs.existsSync(legacy)) {
				skipRisky.push('fluxer-multiguild');
				fs.rmSync(legacy, {force: true});
			}
		}

		return skipRisky;
	};

	const onRisky = (text) => {
		const [phase, id, key] = text.split(':');
		if (!keys.has(id) || keys.get(id) !== key) return;
		try {
			if (phase === 'start') fs.appendFileSync(riskyMarkerPath(), `${id}\n`);
			else fs.rmSync(riskyMarkerPath(), {force: true});
		} catch {}
	};

	const settingsOf = (id) => {
		const file = () => path.join(profile(), `${id}.json`);
		return {read: () => readJson(file(), null), write: (value) => writeJson(file(), value)};
	};

	// --- Starting the extensions ---

	const pages = new Set();
	const handlers = new Map();

	// One key per extension and per start, given to its page part alone. A
	// request names the extension and carries its key: an extension cannot ask in
	// the name of another one, nor in the name of Fluxing.
	const keys = new Map([[loader.id, crypto.randomBytes(16).toString('hex')]]);

	const startCatalog = catalog();

	const extensions = discoverExtensions(extensionsRoot, log).map((entry, index) => {
		const {id} = entry.manifest;
		const dev = devIds.includes(id);

		// Only the reviewed version runs, byte for byte (see common/check.cjs).
		const blocked = checkExtension({manifest: entry.manifest, dir: entry.dir, entry: startCatalog.find((other) => other.id === id), dev});
		if (blocked) log(`[${id}] blocked (${blocked}): nothing of it runs`);
		else if (dev) log(`[${id}] runs in developer mode (FLUXING_DEV), without a review`);

		keys.set(id, crypto.randomBytes(16).toString('hex'));

		return {
			...entry,
			blocked,
			dev,
			// Its page part runs in the app's own world, or in a world of its own.
			world: entry.manifest.world === 'main' ? 0 : FIRST_WORLD_ID + index,
			// Runs in this start: the switch as it was at start, unless it is blocked.
			running: !blocked && switchedOn(id),
			error: null,
			pageCallbacks: [],
			css: null,
			source: null,
		};
	});

	for (const extension of extensions) {
		if (!extension.running) continue;

		const {manifest, dir} = extension;
		const ctx = {
			app,
			id: manifest.id,
			manifest,
			dir,

			get profileDir() {
				return profile();
			},

			log: (message) => log(`[${manifest.id}] ${message}`),

			get skipRisky() {
				return riskySkipped().includes(manifest.id);
			},

			settings: settingsOf(manifest.id),

			pages: () => Array.from(pages).filter((webContents) => !webContents.isDestroyed()),
			onPage: (callback) => extension.pageCallbacks.push(callback),
			push: (webContents, expression) => {
				if (!webContents.isDestroyed()) webContents.executeJavaScript(expression).catch(() => {});
			},
			handle: (name, fn) => handlers.set(`${manifest.id}\n${name}`, fn),
		};

		try {
			const read = (files) => files.map((file) => fs.readFileSync(path.join(dir, file), 'utf8')).join('\n');
			if (manifest.style) extension.css = read(manifest.style);
			if (manifest.renderer) extension.source = read(manifest.renderer);
			if (manifest.main) require(path.join(dir, manifest.main)).start(ctx);
		} catch (error) {
			extension.error = String(error?.message ?? error);
			log(`[${manifest.id}] failed to start: ${extension.error}`);
		}
	}

	// --- What the Extensions page asks the loader ---

	const describe = () => ({
		loader: {id: loader.id, name: loader.name, version: loader.version, repo: loader.repo ?? null, description: loader.description ?? '', icon: iconData(__dirname, loader.icon)},

		extensions: extensions.map(({manifest, dir, running, error, blocked, dev}) => ({
			blocked,
			dev,
			permissions: permissionsOf(manifest),
			id: manifest.id,
			name: manifest.name,
			version: manifest.version,
			description: manifest.description ?? '',
			repo: manifest.repo ?? null,
			icon: iconData(dir, manifest.icon),
			// What the user chose (the switch), and whether it runs in this start (it changes at the next one).
			enabled: switchedOn(manifest.id),
			running,
			error,
		})),

		catalog: catalog()
			.filter((entry) => !extensions.some((extension) => extension.manifest.id === entry.id))
			.map((entry) => ({...entry, icon: iconData(__dirname, `icons/${entry.id}.svg`)})),
		catalogFetchedAt: state.catalogCache?.fetchedAt ?? null,

		updates,

		// Something installed, or a switch moved since the start (moved back: no restart needed).
		restartNeeded: installedThisStart.size > 0 || extensions.some((extension) => extension.running !== switchedOn(extension.manifest.id)),
		pending: Array.from(installedThisStart),

		paths: {data: dataDir(), logs: logDir(), profile: profile()},
	});

	const installedItems = () => extensions.map(({manifest}) => ({id: manifest.id, version: manifest.version}));

	// Known from the start, without the network: what the catalog offers. A
	// blocked extension shows its way out (the reviewed version) at once.
	updates = update.catalogUpdates(installedItems(), startCatalog);

	/** Runs JavaScript in the world of an extension (0: the app's own world). */
	const runIn = (webContents, world, code) => {
		if (webContents.isDestroyed()) return Promise.resolve();
		return world === 0 ? webContents.executeJavaScript(code) : webContents.executeJavaScriptInIsolatedWorld(world, [{code}]);
	};

	const worldOf = (id) => extensions.find((extension) => extension.manifest.id === id)?.world ?? 0;

	/** Sends the update results to one page. */
	const pushUpdates = (webContents) => {
		if (!webContents.isDestroyed()) webContents.executeJavaScript(`window.__fluxing && window.__fluxing.setUpdates(${JSON.stringify(updates)})`).catch(() => {});
	};

	// Fluxing follows its own GitHub releases. An extension follows the catalog,
	// which names the reviewed version: the catalog is fetched with the check,
	// at most once a day, and the extensions' own repositories are not asked.
	const checkUpdates = async (force) => {
		if (loader.repo && (force || !(Date.now() - (state.catalogCache?.fetchedAt ?? 0) < update.CHECK_MAX_AGE_MS))) {
			try {
				state.catalogCache = {fetchedAt: Date.now(), entries: await update.fetchCatalog(loader.repo)};
			} catch (error) {
				log(`catalog not fetched: ${error?.message ?? error}`);
			}
		}

		updates = {
			...(await update.checkAll([{id: loader.id, repo: loader.repo, version: loader.version}], {cache: state.updateCache, force})),
			...update.catalogUpdates(installedItems(), catalog()),
		};
		saveState();

		for (const webContents of pages) pushUpdates(webContents);

		return updates;
	};

	const install = async (id) => {
		const isLoader = id === loader.id;

		// Fluxing: its latest release. An extension: the version the catalog names,
		// from the repository the catalog names, with the digest the catalog names.
		const known = isLoader ? loader : catalog().find((entry) => entry.id === id);
		if (!known) throw new Error(`${id} is not in the catalog`);
		if (!known.repo) throw new Error(`no repository for ${id}`);

		let tag = isLoader ? updates[id]?.tag : `v${known.version}`;
		if (!tag) tag = (await update.latestRelease(known.repo))?.tag;
		if (!tag) throw new Error('no release found');

		const manifest = await update.installRelease({
			repo: known.repo,
			tag,
			folder: isLoader ? 'loader' : 'extension',
			id,
			sha256: isLoader ? undefined : known.sha256,
			target: isLoader ? __dirname : path.join(extensionsRoot, id),
			check: (fresh) => {
				// A release may not move future updates to another repository.
				if (fresh.repo && fresh.repo !== known.repo) throw new Error(`the release names another repository (${fresh.repo})`);

				// A new shim cannot be put in place from here: it needs the installer.
				if (isLoader && fresh.shim !== marker) {
					throw new Error('this version needs a new shim: run the Fluxing install script again');
				}

				if (!isLoader && fresh.world == null) throw new Error('its manifest does not say "world"');
				if (!isLoader && !samePermissions(permissionsOf(fresh), known.permissions)) throw new Error('it reaches something else than the catalog says');
			},
		});

		log(`installed ${id} ${manifest.version} from ${known.repo}`);
		installedThisStart.add(id);

		return {version: manifest.version};
	};

	const loaderHandlers = {
		state: () => describe(),

		checkUpdates: ({force} = {}) => checkUpdates(Boolean(force)),

		fetchCatalog: async () => {
			if (!loader.repo) throw new Error('no repository for the catalog');

			const entries = await update.fetchCatalog(loader.repo);
			state.catalogCache = {fetchedAt: Date.now(), entries};

			// The updates too: the catalog names those of the extensions, and Fluxing's
			// own release is asked now, since a newer extension may need a newer Fluxing.
			const own = await update.checkAll([{id: loader.id, repo: loader.repo, version: loader.version}], {cache: state.updateCache, force: true});
			updates = {...updates, ...own, ...update.catalogUpdates(installedItems(), catalog())};
			saveState();
			for (const webContents of pages) pushUpdates(webContents);

			log(`catalog fetched from ${loader.repo}: ${entries.length} extension(s)`);
			if (!own[loader.id]) throw new Error('the catalog is up to date, but the latest release of Fluxing could not be checked');
			return describe();
		},

		install: ({id} = {}) => install(String(id)),

		setEnabled: ({id, enabled} = {}) => {
			state.disabled = state.disabled.filter((key) => key !== id);
			if (!enabled) state.disabled.push(String(id));
			saveState();
			return describe();
		},

		restart: () => {
			app.relaunch();
			setTimeout(() => app.quit(), 50);
			return true;
		},

		openExternal: ({url} = {}) => {
			if (typeof url !== 'string' || !GITHUB_PAGE.test(url)) throw new Error('only GitHub pages can be opened');
			return require('electron').shell.openExternal(url);
		},
	};

	// --- What Fluxing does for an extension, so that it needs no main-process part ---
	// Each one is narrow: its own settings file, its own lines in the log, and
	// the accounts for an extension that already runs in the app's world.

	const accountReaders = new Set();

	const accounts = createAccounts({
		profileDir: profile,
		log,
		onChange: (value) => {
			for (const webContents of pages) for (const id of accountReaders) sendEvent(webContents, id, 'accounts', value);
		},
	});

	const services = {
		'fluxing:settings.read': ({manifest}) => settingsOf(manifest.id).read(),

		'fluxing:settings.write': ({manifest}, value) => {
			if (JSON.stringify(value ?? null).length > MAX_SETTINGS_BYTES) throw new Error('the settings are too large');
			settingsOf(manifest.id).write(value ?? null);
			return true;
		},

		'fluxing:log': ({manifest}, text) => {
			log(`[${manifest.id}] ${String(text ?? '').replace(/\s+/g, ' ').slice(0, MAX_LOG_LENGTH)}`);
			return true;
		},

		'fluxing:accounts.read': ({manifest}) => {
			if (!permissionsOf(manifest).includes('app')) throw new Error('the accounts need "world": "main"');
			accountReaders.add(manifest.id);
			return accounts.read();
		},
	};

	/** The function that answers a request, or undefined. */
	const handlerFor = (ext, name) => {
		if (ext === loader.id) return Object.hasOwn(loaderHandlers, name) ? loaderHandlers[name] : undefined;

		if (Object.hasOwn(services, name)) {
			const extension = extensions.find(({manifest}) => manifest.id === ext);
			return extension?.running ? (args) => services[name](extension, args) : undefined;
		}

		return handlers.get(`${ext}\n${name}`);
	};

	/** Calls the reply function of an extension in its world. Sequence 0 is an event, not an answer. */
	const sendReply = (webContents, id, seq, value) => {
		runIn(webContents, worldOf(id), `window.__fluxingReplies && window.__fluxingReplies.get(${JSON.stringify(id)})?.(${seq}, ${JSON.stringify(value)})`).catch(() => {});
	};

	const sendEvent = (webContents, id, event, value) => sendReply(webContents, id, 0, {event, value});

	const answer = async (webContents, message) => {
		let request;
		try {
			request = JSON.parse(message);
		} catch {
			return;
		}

		const {seq, ext, name, args, key} = request ?? {};
		if (!Number.isSafeInteger(seq)) return;

		// The key says who asks. A wrong one gets no answer at all.
		if (typeof ext !== 'string' || !keys.has(ext) || keys.get(ext) !== key) {
			log(`request ${String(ext).slice(0, 64)}/${String(name).slice(0, 64)} refused: wrong key`);
			return;
		}

		let reply;
		try {
			const fn = handlerFor(ext, name);
			if (typeof fn !== 'function') throw new Error(`unknown request ${ext}/${name}`);
			reply = {ok: true, value: (await fn(args, webContents)) ?? null};
		} catch (error) {
			reply = {ok: false, error: String(error?.message ?? error)};
		}

		sendReply(webContents, ext, seq, reply);
	};

	// --- Putting the extensions into the app page ---

	const apiSource = fs.readFileSync(path.join(__dirname, 'page', 'api.js'), 'utf8');
	const pageSource = fs.readFileSync(path.join(__dirname, 'page', 'page.js'), 'utf8');

	/** The API of page/api.js for one extension, as an expression that makes it. */
	const apiFor = (id, skipRisky) => `(function (boot) {${apiSource}\n})(${JSON.stringify({id, key: keys.get(id), skipRisky})})`;
	const loaderCss = fs.readFileSync(path.join(__dirname, 'page', 'style.css'), 'utf8');

	// The "Fluxing is on" notice shows once per start, not at each reload of the page.
	let greeted = false;

	app.on('web-contents-created', (_event, webContents) => {
		webContents.on('dom-ready', () => {
			if (!webContents.getURL().startsWith(APP_ORIGIN)) return;

			const {loader: loaderInfo, extensions: extensionInfo} = describe();
			const boot = {loader: loaderInfo, extensions: extensionInfo, greet: !greeted};
			greeted = true;
			const skipped = riskySkipped();

			webContents.insertCSS(loaderCss).catch(() => {});
			for (const extension of extensions) if (extension.css) webContents.insertCSS(extension.css).catch(() => {});

			// The Extensions page, in the app's own world.
			const started = [webContents.executeJavaScript(`((boot, fluxing) => {${pageSource}\n})(${JSON.stringify(boot)}, ${apiFor(loader.id, false)});`)];

			// Each extension in its world, with its own copy of the API. An error in one stays in it.
			for (const extension of extensions) {
				if (!extension.source || extension.error) continue;

				const {id} = extension.manifest;
				const code = `(() => { try { (function (fluxing) {${extension.source}\n})(${apiFor(id, skipped.includes(id))}); } catch (error) { console.warn(${JSON.stringify(`[fluxing] ${id} failed in the page:`)}, error); } })();`;
				started.push(runIn(webContents, extension.world, code).catch((error) => log(`[${id}] injection failed: ${error?.message ?? error}`)));
			}

			Promise.all(started)
				.then(() => {
					pages.add(webContents);

					for (const extension of extensions) {
						for (const callback of extension.pageCallbacks) {
							try {
								callback(webContents);
							} catch (error) {
								log(`[${extension.manifest.id}] page callback failed: ${error.message}`);
							}
						}
					}

					if (Object.keys(updates).length > 0) pushUpdates(webContents);
				})
				.catch((error) => log(`injection failed: ${error?.message ?? error}`));
		});

		webContents.on('console-message', (event, _level, legacyMessage) => {
			// Only the app's own page may ask. The app embeds other sites in
			// iframes (link previews) and their console messages arrive here too:
			// anything that does not come from the main frame is ignored.
			if (!webContents.getURL().startsWith(APP_ORIGIN)) return;

			const frame = event?.frame;
			if (frame && (frame !== webContents.mainFrame || !String(frame.url ?? '').startsWith(APP_ORIGIN))) return;
			if (!frame && typeof event?.message === 'string') return;

			const message = typeof event?.message === 'string' ? event.message : legacyMessage;
			if (typeof message !== 'string') return;

			if (message.startsWith(REQUEST_PREFIX)) answer(webContents, message.slice(REQUEST_PREFIX.length));
			else if (message.startsWith(RISKY_PREFIX)) onRisky(message.slice(RISKY_PREFIX.length));
		});

		webContents.on('destroyed', () => pages.delete(webContents));
	});

	// --- Clean-up and first update check ---

	// The previous version kept by an update (<id>.old) is dropped once the new one has started.
	for (const extension of extensions) {
		if (extension.running && !extension.error) fs.rmSync(`${extension.dir}.old`, {recursive: true, force: true});
	}
	fs.rmSync(`${__dirname}.old`, {recursive: true, force: true});

	setTimeout(() => checkUpdates(false).catch(() => {}), CHECK_DELAY_MS);

	log(`started in ${app.getName()} ${app.getVersion()}: fluxing ${loader.version}, ${extensions.map((e) => `${e.manifest.id} ${e.manifest.version}${e.blocked ? ' (blocked)' : e.running ? '' : ' (off)'}`).join(', ') || 'no extension'}`);
}

module.exports = {start, discoverExtensions};
