'use strict';
// Fluxing loader, main-process side. Unofficial, not affiliated with Fluxer.
// Loaded by the shim before the original app starts. It loads the installed
// extensions, puts their page part into the app page, and passes messages
// between the page and the extensions. Its only network use is the update
// check and, after a click, the update download (see update/update.cjs).

const fs = require('node:fs');
const path = require('node:path');

const {dataDir, logDir} = require('./common/paths.cjs');
const {readManifestDir, validateManifest} = require('./common/manifest.cjs');
const update = require('./update/update.cjs');

const APP_ORIGIN = 'fluxer-app://app/';
const LOG_LIMIT_BYTES = 256 * 1024;

const STATE_FILE = 'fluxing.json';
const RISKY_MARKER_FILE = 'fluxing.loading';

const REQUEST_PREFIX = '[fluxing:req] ';
const RISKY_PREFIX = '[fluxing:risky] ';

const CHECK_DELAY_MS = 15000;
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
	const bundledCatalog = (readJson(path.join(__dirname, 'catalog.json'), []) || []).map(update.cleanCatalogEntry).filter(Boolean);
	const extensionsRoot = path.join(dataDir(), 'extensions');

	// --- Saved state: switches, update cache, fetched catalog ---

	const profile = () => app.getPath('userData');
	const statePath = () => path.join(profile(), STATE_FILE);
	const saved = readJson(statePath(), {});

	const state = {
		disabled: Array.isArray(saved?.disabled) ? saved.disabled.filter((id) => typeof id === 'string') : [],
		updateCache: saved?.updateCache && typeof saved.updateCache === 'object' && !Array.isArray(saved.updateCache) ? saved.updateCache : {},
		// The catalog fetched with the "Fetch extensions" button: {fetchedAt, entries}.
		catalogCache: Array.isArray(saved?.catalogCache?.entries) ? {fetchedAt: Number(saved.catalogCache.fetchedAt) || 0, entries: saved.catalogCache.entries.map(update.cleanCatalogEntry).filter(Boolean)} : null,
	};

	// The bundled catalog, with what was fetched on top of it (same id: the fetched entry wins).
	const catalog = () => {
		const fetched = state.catalogCache?.entries ?? [];
		return [...bundledCatalog.filter((entry) => !fetched.some((other) => other.id === entry.id)), ...fetched];
	};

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
		const [phase, id] = text.split(':');
		try {
			if (phase === 'start') fs.appendFileSync(riskyMarkerPath(), `${id}\n`);
			else fs.rmSync(riskyMarkerPath(), {force: true});
		} catch {}
	};

	// --- Starting the extensions ---

	const pages = new Set();
	const handlers = new Map();

	const extensions = discoverExtensions(extensionsRoot, log).map((entry) => ({
		...entry,
		// Runs in this start: the switch as it was at start.
		running: switchedOn(entry.manifest.id),
		error: null,
		pageCallbacks: [],
		css: null,
		source: null,
	}));

	for (const extension of extensions) {
		if (!extension.running) continue;

		const {manifest, dir} = extension;
		const settingsPath = () => path.join(profile(), `${manifest.id}.json`);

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

			settings: {
				read: () => readJson(settingsPath(), null),
				write: (value) => writeJson(settingsPath(), value),
			},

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

		extensions: extensions.map(({manifest, dir, running, error}) => ({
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

		catalog: catalog().filter((entry) => !extensions.some((extension) => extension.manifest.id === entry.id)),
		catalogFetchedAt: state.catalogCache?.fetchedAt ?? null,

		updates,

		// Something installed, or a switch moved since the start (moved back: no restart needed).
		restartNeeded: installedThisStart.size > 0 || extensions.some((extension) => extension.running !== switchedOn(extension.manifest.id)),
		pending: Array.from(installedThisStart),

		paths: {data: dataDir(), logs: logDir(), profile: profile()},
	});

	const updateItems = () => [
		{id: loader.id, repo: loader.repo, version: loader.version},
		...extensions.map(({manifest}) => ({id: manifest.id, repo: manifest.repo, version: manifest.version})),
	];

	/** Sends the update results to one page. */
	const pushUpdates = (webContents) => {
		if (!webContents.isDestroyed()) webContents.executeJavaScript(`window.__fluxing && window.__fluxing.setUpdates(${JSON.stringify(updates)})`).catch(() => {});
	};

	const checkUpdates = async (force) => {
		updates = await update.checkAll(updateItems(), {cache: state.updateCache, force});
		saveState();

		for (const webContents of pages) pushUpdates(webContents);

		return updates;
	};

	const install = async (id) => {
		const known = id === loader.id ? loader : extensions.find((extension) => extension.manifest.id === id)?.manifest ?? catalog().find((entry) => entry.id === id);
		if (!known?.repo) throw new Error(`no repository for ${id}`);

		let tag = updates[id]?.tag;
		if (!tag) tag = (await update.latestRelease(known.repo))?.tag;
		if (!tag) throw new Error('no release found');

		const isLoader = id === loader.id;

		const manifest = await update.installRelease({
			repo: known.repo,
			tag,
			folder: isLoader ? 'loader' : 'extension',
			id,
			target: isLoader ? __dirname : path.join(extensionsRoot, id),
			check: (fresh) => {
				// A release may not move future updates to another repository.
				if (fresh.repo && fresh.repo !== known.repo) throw new Error(`the release names another repository (${fresh.repo})`);

				// A new shim cannot be put in place from here: it needs the installer.
				if (isLoader && fresh.shim !== marker) {
					throw new Error('this version needs a new shim: run the Fluxing install script again');
				}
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
			saveState();

			log(`catalog fetched from ${loader.repo}: ${entries.length} extension(s)`);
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

	const answer = async (webContents, message) => {
		let request;
		try {
			request = JSON.parse(message);
		} catch {
			return;
		}

		const {seq, ext, name, args} = request ?? {};
		if (!Number.isSafeInteger(seq)) return;

		let reply;
		try {
			const fn = ext === loader.id ? (Object.hasOwn(loaderHandlers, name) ? loaderHandlers[name] : undefined) : handlers.get(`${ext}\n${name}`);
			if (typeof fn !== 'function') throw new Error(`unknown request ${ext}/${name}`);
			reply = {ok: true, value: (await fn(args, webContents)) ?? null};
		} catch (error) {
			reply = {ok: false, error: String(error?.message ?? error)};
		}

		if (!webContents.isDestroyed()) webContents.executeJavaScript(`window.__fluxing && window.__fluxing.reply(${seq}, ${JSON.stringify(reply)})`).catch(() => {});
	};

	// --- Putting the extensions into the app page ---

	const pageSource = fs.readFileSync(path.join(__dirname, 'page', 'page.js'), 'utf8');
	const loaderCss = fs.readFileSync(path.join(__dirname, 'page', 'style.css'), 'utf8');

	app.on('web-contents-created', (_event, webContents) => {
		webContents.on('dom-ready', () => {
			if (!webContents.getURL().startsWith(APP_ORIGIN)) return;

			const {loader: loaderInfo, extensions: extensionInfo} = describe();
			const boot = {loader: loaderInfo, extensions: extensionInfo, skipRisky: riskySkipped()};

			webContents.insertCSS(loaderCss).catch(() => {});
			for (const extension of extensions) if (extension.css) webContents.insertCSS(extension.css).catch(() => {});

			const scripts = [`((boot) => {${pageSource}\n})(${JSON.stringify(boot)});`];
			for (const extension of extensions) {
				if (!extension.source || extension.error) continue;
				scripts.push(`window.__fluxing && window.__fluxing.run(${JSON.stringify(extension.manifest.id)}, function (fluxing) {${extension.source}\n});`);
			}

			webContents
				.executeJavaScript(scripts.join('\n'))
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

	log(`started in ${app.getName()} ${app.getVersion()}: fluxing ${loader.version}, ${extensions.map((e) => `${e.manifest.id} ${e.manifest.version}${e.running ? '' : ' (off)'}`).join(', ') || 'no extension'}`);
}

module.exports = {start, discoverExtensions};
