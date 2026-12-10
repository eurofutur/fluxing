// Fluxing loader, page side. Unofficial, not affiliated with Fluxer.
// Runs in the app page, wrapped in a function that receives `boot`
// ({loader, extensions, skipRisky}). It gives each extension a small API
// (requests to its main-process part, a settings page) and adds the
// "Extensions" page to the app settings.

if (window.__fluxing) return;

const REQUEST_PREFIX = '[fluxing:req] ';
const RISKY_PREFIX = '[fluxing:risky] ';
const REQUEST_TIMEOUT_MS = 180000;

const SIDEBAR_ITEM = '[data-flx="app.settings-modal-layout.settings-modal-sidebar-item.button"]';
const SIDEBAR_CATEGORY = 'section[data-flx="app.settings-modal-layout.settings-modal-sidebar-category.sidebar-category"]';
const CONTENT_CARD = '[data-flx="app.settings-modal-layout.settings-modal-desktop-content-component.desktop-content-card"]';
const TITLE = '[data-flx="app.settings-modal-header.title"]';

// Tabs that only the "App settings" category has: it is found by them, not by its translated title.
const APP_TABS = /^(appearance|accessibility|keybinds|language|advanced|notifications|chat|voice)/;

const language = () => document.documentElement.lang || navigator.language || 'en';
const say = (fr, en) => (/^fr\b/i.test(language()) ? fr : en);

// --- Requests to the main-process side ---

let lastSeq = 0;
const waiting = new Map();

function request(ext, name, args) {
	return new Promise((resolve, reject) => {
		const seq = ++lastSeq;

		const timer = setTimeout(() => {
			if (waiting.delete(seq)) reject(new Error('no answer'));
		}, REQUEST_TIMEOUT_MS);

		waiting.set(seq, {resolve, reject, timer});
		console.debug(REQUEST_PREFIX + JSON.stringify({seq, ext, name, args: args ?? null}));
	});
}

// --- State shown on the Extensions page ---

const panels = new Map();
const view = {open: false, detail: null, state: null, busy: new Map(), messages: new Map()};
let updates = {};

function extensionApi(id) {
	return {
		id,
		say,
		skipRisky: boot.skipRisky.includes(id),

		request: (name, args) => request(id, name, args),

		/** Marks the start and the end of a step that could stop the app start. */
		risky: (phase) => console.debug(`${RISKY_PREFIX}${phase === 'start' ? 'start' : 'done'}:${id}`),

		/** render(container, ui) draws the extension's own part of its page. */
		registerSettings: (render) => {
			panels.set(id, render);
			if (view.open && view.detail === id) drawPanel();
		},

		/** Draws its page again (after a change it made). */
		refreshSettings: () => {
			if (view.open && view.detail === id) drawPanel();
		},

		ui,
	};
}

window.__fluxing = {
	version: boot.loader.version,

	run(id, fn) {
		try {
			fn(extensionApi(id));
		} catch (error) {
			console.warn(`[fluxing] ${id} failed in the page:`, error);
		}
	},

	reply(seq, result) {
		const entry = waiting.get(seq);
		if (!entry) return;

		waiting.delete(seq);
		clearTimeout(entry.timer);

		if (result?.ok) entry.resolve(result.value);
		else entry.reject(new Error(result?.error ?? 'failed'));
	},

	setUpdates(value) {
		updates = value && typeof value === 'object' ? value : {};
		decorateSidebar();
		if (view.open) drawPanel();
	},
};

// --- Small building blocks in the style of the app's settings ---

function el(tag, className, text) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text != null) node.textContent = text;
	return node;
}

const ui = {
	section(title, description) {
		const section = el('section', 'fluxing-section');
		if (title) section.append(el('h3', 'fluxing-section-title', title));
		if (description) section.append(el('p', 'fluxing-section-description', description));

		const content = el('div', 'fluxing-section-content');
		section.append(content);

		return {element: section, content};
	},

	/** A switch alone; `label` is read by screen readers. */
	toggle({label, checked, disabled, onChange}) {
		const button = el('button', 'fluxing-switch');
		button.type = 'button';
		button.setAttribute('role', 'switch');
		button.setAttribute('aria-label', label);

		const set = (value) => {
			button.setAttribute('aria-checked', String(value));
			button.dataset.state = value ? 'checked' : 'unchecked';
		};
		set(Boolean(checked));
		button.disabled = Boolean(disabled);
		button.append(el('span', 'fluxing-switch-thumb'));

		button.toggle = () => {
			if (button.disabled) return;
			const value = button.getAttribute('aria-checked') !== 'true';
			set(value);
			onChange?.(value);
		};
		button.addEventListener('click', (event) => {
			event.stopPropagation();
			button.toggle();
		});

		return button;
	},

	switchRow({label, description, checked, disabled, onChange}) {
		const row = el('div', 'fluxing-switch-row');

		const text = el('label', 'fluxing-switch-text');
		text.append(el('span', 'fluxing-switch-label', label));
		if (description) text.append(el('span', 'fluxing-switch-description', description));

		const button = ui.toggle({label, checked, disabled, onChange});
		text.addEventListener('click', () => button.toggle());

		row.append(text, button);
		return row;
	},

	button(label, onClick, {kind = 'secondary', disabled = false} = {}) {
		const button = el('button', `fluxing-button fluxing-button-${kind}`, label);
		button.type = 'button';
		button.disabled = disabled;
		button.addEventListener('click', onClick);
		return button;
	},

	/** A line "name: value", for versions and diagnostics. */
	row(name, value, status) {
		const row = el('div', 'fluxing-row');
		row.append(el('span', 'fluxing-row-name', name));

		const right = el('span', 'fluxing-row-value', value);
		if (status) right.dataset.status = status;
		row.append(right);

		return row;
	},

	note(text, kind) {
		const note = el('p', 'fluxing-note', text);
		if (kind) note.dataset.kind = kind;
		return note;
	},

	picture(src, name) {
		const holder = el('span', 'fluxing-picture');

		const letter = () => {
			holder.replaceChildren();
			holder.textContent = Array.from(String(name || '?'))[0].toUpperCase();
		};
		if (!src) {
			letter();
			return holder;
		}

		const img = el('img');
		img.alt = '';
		img.draggable = false;
		img.addEventListener('error', letter, {once: true});
		img.src = src;
		holder.append(img);

		return holder;
	},
};

const ICONS = {
	puzzle:
		'<svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M220.27 158.54a8 8 0 0 0-7.7-.46 20 20 0 1 1 0-36.16A8 8 0 0 0 224 114.69V72a16 16 0 0 0-16-16h-36.67a36 36 0 1 0-71.66 0H64a16 16 0 0 0-16 16v32.66a36 36 0 1 0 0 71.66V208a16 16 0 0 0 16 16h144a16 16 0 0 0 16-16v-42.69a8 8 0 0 0-3.73-6.77ZM208 208H64v-42.69a8 8 0 0 0-11.43-7.23 20 20 0 1 1 0-36.16A8 8 0 0 0 64 114.69V72h46.69a8 8 0 0 0 7.23-11.43 20 20 0 1 1 36.16 0A8 8 0 0 0 161.31 72H208v32.67a36 36 0 1 0 0 71.66Z"/></svg>',
	gear: '<svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M128 80a48 48 0 1 0 48 48 48.05 48.05 0 0 0-48-48Zm0 80a32 32 0 1 1 32-32 32 32 0 0 1-32 32Zm109.94-52.79a8 8 0 0 0-3.89-5.4l-29.83-17-.12-33.62a8 8 0 0 0-2.83-6.08 111.91 111.91 0 0 0-36.72-20.67 8 8 0 0 0-6.46.59L128 41.85 97.88 25a8 8 0 0 0-6.47-.6 111.92 111.92 0 0 0-36.68 20.75 8 8 0 0 0-2.83 6.07l-.15 33.65-29.83 17a8 8 0 0 0-3.89 5.4 106.47 106.47 0 0 0 0 41.56 8 8 0 0 0 3.89 5.4l29.83 17 .12 33.63a8 8 0 0 0 2.83 6.08 111.91 111.91 0 0 0 36.72 20.67 8 8 0 0 0 6.46-.59L128 214.15 158.12 231a7.91 7.91 0 0 0 3.9 1 8.09 8.09 0 0 0 2.57-.42 112.1 112.1 0 0 0 36.68-20.73 8 8 0 0 0 2.83-6.07l.15-33.65 29.83-17a8 8 0 0 0 3.89-5.4 106.47 106.47 0 0 0-.03-41.52Zm-15 34.91-28.57 16.25a8 8 0 0 0-3 3c-.58 1-1.19 2.06-1.81 3.06a7.94 7.94 0 0 0-1.22 4.21l-.15 32.25a95.89 95.89 0 0 1-25.37 14.3L134 199.13a8 8 0 0 0-3.91-1h-3.83a8.07 8.07 0 0 0-4.1 1l-28.84 16.1A96 96 0 0 1 67.88 201l-.11-32.2a8 8 0 0 0-1.22-4.22c-.62-1-1.23-2-1.8-3.06a8.09 8.09 0 0 0-3-3.06l-28.6-16.29a90.49 90.49 0 0 1 0-28.26l28.52-16.28a8 8 0 0 0 3-3c.58-1 1.19-2.06 1.81-3.06a7.94 7.94 0 0 0 1.22-4.21l.15-32.25a95.89 95.89 0 0 1 25.37-14.3L122 56.87a8 8 0 0 0 4.1 1h3.64a8 8 0 0 0 4.1-1l28.84-16.1A96 96 0 0 1 188.12 55l.11 32.2a8 8 0 0 0 1.22 4.22c.62 1 1.23 2 1.8 3.06a8.09 8.09 0 0 0 3 3.06l28.6 16.29a90.49 90.49 0 0 1 .05 28.29Z"/></svg>',
	close: '<svg viewBox="0 0 256 256" fill="none" stroke="currentColor" stroke-width="18" stroke-linecap="round" aria-hidden="true"><path d="M200 56 56 200M56 56l144 144"/></svg>',
	back: '<svg viewBox="0 0 256 256" fill="none" stroke="currentColor" stroke-width="20" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M160 208 80 128l80-80"/></svg>',
};

// --- The Extensions page ---

/** What the loader says about an item, in one word (`kind`) and as the text of its pill. */
function statusOf(item) {
	const update = updates[item.id];

	// Installed or updated in this start: nothing to do but restart.
	if (item.pending) return {text: say('Redémarrage requis', 'Waiting for restart'), kind: 'pending'};

	if (item.available) return {text: say('Disponible', 'Available'), kind: 'available'};
	if (update?.newer) return {text: say(`Mise à jour ${update.latest}`, `Update ${update.latest}`), kind: 'update'};
	if (item.error) return {text: say('Erreur', 'Error'), kind: 'error'};
	if (item.enabled === false) return {text: say('Désactivée', 'Off'), kind: 'off'};

	return {text: say('Activée', 'On'), kind: 'on'};
}

function items() {
	const state = view.state;
	if (!state) return [];

	const pending = new Set(state.pending ?? []);

	return [
		{...state.loader, system: true, enabled: true},
		...state.extensions,
		...state.catalog.map((entry) => ({...entry, available: true, version: null})),
	].map((item) => ({...item, pending: pending.has(item.id)}));
}

async function loadState() {
	try {
		view.state = await request('fluxing', 'state');
		if (view.state.updates) updates = view.state.updates;
	} catch (error) {
		view.state = null;
		view.messages.set('page', String(error.message));
	}

	if (view.open) drawPanel();
}

/** Runs one request of the page; the item shows it as busy until the answer. */
async function act(id, name, args, done) {
	view.busy.set(id, name);
	view.messages.delete(id);
	drawPanel();

	try {
		const value = await request('fluxing', name, args);
		done?.(value);
	} catch (error) {
		view.messages.set(id, {kind: 'error', text: error.message});
	}

	view.busy.delete(id);
	await loadState();
}

/**
 * The Install / Update button, on a card and on the detail page. Its text comes
 * from the status (waiting for a restart) or from the request in progress.
 */
function installButton(item, status, idle, working) {
	const busy = view.busy.get(item.id);
	const label = status.kind === 'pending' ? status.text : busy === 'install' ? working : idle;

	return ui.button(label, (event) => {
		// On a card, a click on the button must not open the detail page.
		event.stopPropagation();
		act(item.id, 'install', {id: item.id});
	}, {kind: 'primary', disabled: Boolean(busy) || status.kind === 'pending'});
}

/** The icon of an item; Fluxing without its own icon gets the puzzle piece. */
function itemPicture(item) {
	if (!item.system || item.icon) return ui.picture(item.icon, item.name);

	const picture = el('span', 'fluxing-picture fluxing-picture-system');
	picture.innerHTML = ICONS.puzzle;
	return picture;
}

function card(item) {
	const status = statusOf(item);

	const node = el('div', 'fluxing-card');
	node.dataset.kind = status.kind;
	node.tabIndex = 0;
	node.setAttribute('role', 'button');

	const open = () => {
		view.detail = item.id;
		drawPanel();
	};

	// Head: picture, name, version, pill, tools.
	const head = el('div', 'fluxing-card-head');

	const title = el('div', 'fluxing-card-title');
	title.append(el('span', 'fluxing-card-name', item.name));
	title.append(el('span', 'fluxing-card-version', item.version ? `v${item.version}` : item.repo));

	head.append(itemPicture(item), title);

	// Only what needs attention gets a pill: an update, an error, an extension to install.
	// Waiting for a restart has none: the button says it.
	if (['update', 'error', 'available'].includes(status.kind)) head.append(el('span', 'fluxing-pill', status.text));

	const tools = el('div', 'fluxing-card-tools');

	if (!item.available) {
		const gear = el('button', 'fluxing-gear');
		gear.type = 'button';
		gear.title = say('Réglages', 'Settings');
		gear.setAttribute('aria-label', `${say('Réglages', 'Settings')}: ${item.name}`);
		gear.innerHTML = ICONS.gear;
		gear.addEventListener('click', (event) => {
			event.stopPropagation();
			open();
		});
		tools.append(gear);
	}

	if (!item.system && !item.available) {
		tools.append(
			ui.toggle({
				label: say(`Activer ${item.name}`, `Turn ${item.name} on`),
				checked: item.enabled,
				disabled: view.busy.has(item.id),
				onChange: (value) => act(item.id, 'setEnabled', {id: item.id, enabled: value}),
			}),
		);
	}

	if (tools.childElementCount > 0) head.append(tools);

	node.append(head, el('p', 'fluxing-card-description', item.description || ''));

	// Foot: the Install button of an extension from the catalog.
	if (item.available) {
		const foot = el('div', 'fluxing-card-foot');

		foot.append(installButton(item, status, say('Installer', 'Install'), say('Installation…', 'Installing…')));
		node.append(foot);
	}

	node.addEventListener('click', open);
	node.addEventListener('keydown', (event) => {
		if (event.target === node && (event.key === 'Enter' || event.key === ' ')) {
			event.preventDefault();
			open();
		}
	});

	return node;
}

function versionSection(item, status) {
	const {element, content} = ui.section(say('Version', 'Version'));
	const update = updates[item.id];
	const busy = view.busy.get(item.id);

	// Installed and latest versions.
	if (item.version) content.append(ui.row(say('Installée', 'Installed'), `v${item.version}`));
	if (update) content.append(ui.row(say('Dernière sur GitHub', 'Latest on GitHub'), `v${update.latest}`, update.newer ? 'update' : 'ok'));
	else if (item.repo) content.append(ui.row(say('Dernière sur GitHub', 'Latest on GitHub'), say('pas encore vérifiée', 'not checked yet')));

	const message = view.messages.get(item.id);
	if (message) content.append(ui.note(message.text, message.kind));

	// Buttons: install or update, check, release notes.
	const actions = el('div', 'fluxing-actions');

	if (item.repo && (update?.newer || item.available)) {
		const idle = item.available ? say('Installer', 'Install') : say(`Mettre à jour vers v${update.latest}`, `Update to v${update.latest}`);
		actions.append(installButton(item, status, idle, say('Téléchargement…', 'Downloading…')));
	}

	if (item.repo) {
		actions.append(
			ui.button(busy === 'checkUpdates' ? say('Vérification…', 'Checking…') : say('Rechercher des mises à jour', 'Check for updates'), () => act(item.id, 'checkUpdates', {force: true}), {disabled: Boolean(busy)}),
		);

		const page = update?.url ?? `https://github.com/${item.repo}`;
		actions.append(ui.button(update ? say('Notes de version', 'Release notes') : 'GitHub', () => request('fluxing', 'openExternal', {url: page}).catch(() => {})));
	}

	if (actions.childElementCount > 0) content.append(actions);

	if (item.repo) content.append(ui.note(say(`Les mises à jour viennent des releases GitHub de ${item.repo}. Fluxing vérifie au plus une fois par jour ; rien n'est téléchargé sans votre clic.`, `Updates come from the GitHub releases of ${item.repo}. Fluxing checks at most once a day; nothing is downloaded without your click.`)));

	return element;
}

function detailView(item) {
	const box = el('div', 'fluxing-detail');

	const back = el('button', 'fluxing-back');
	back.type = 'button';
	back.innerHTML = ICONS.back;
	back.append(document.createTextNode(say('Extensions', 'Extensions')));
	back.addEventListener('click', () => {
		view.detail = null;
		drawPanel();
	});

	// Head: picture, name, description, pill.
	const head = el('div', 'fluxing-detail-head');

	const title = el('div', 'fluxing-card-title');
	title.append(el('span', 'fluxing-detail-name', item.name));
	title.append(el('span', 'fluxing-card-description', item.description || ''));

	const status = statusOf(item);
	head.append(itemPicture(item), title, el('span', 'fluxing-pill', status.text));
	head.dataset.kind = status.kind;

	box.append(back, head, versionSection(item, status));

	if (item.error) box.append(ui.note(say(`Cette extension n'a pas pu démarrer : ${item.error}`, `This extension could not start: ${item.error}`), 'error'));

	// Fluxing itself: where its files are.
	if (item.system && view.state) {
		const {element, content} = ui.section(say('Emplacements', 'Locations'));
		content.append(ui.row(say('Extensions', 'Extensions'), view.state.paths.data));
		content.append(ui.row(say('Journaux', 'Logs'), view.state.paths.logs));
		content.append(ui.row(say('Profil Fluxer', 'Fluxer profile'), view.state.paths.profile));
		box.append(element);
	}

	// The extension's own settings, when it runs in this start.
	const render = panels.get(item.id);

	if (render && item.running !== false && !item.available) {
		const own = el('div', 'fluxing-own');
		try {
			render(own, ui);
		} catch (error) {
			own.append(ui.note(String(error.message), 'error'));
		}
		box.append(own);
	} else if (item.running === false && item.enabled) {
		box.append(ui.note(say('Redémarrez Fluxer pour voir ses réglages.', 'Restart Fluxer to see its settings.')));
	} else if (item.enabled === false) {
		box.append(ui.note(say('Activez cette extension et redémarrez Fluxer pour voir ses réglages.', 'Turn this extension on and restart Fluxer to see its settings.')));
	}

	return box;
}

function drawPanel() {
	const panel = view.panel;
	if (!panel?.isConnected) return;

	const body = panel.querySelector('.fluxing-panel-body');
	const scroll = body.parentElement.scrollTop;
	body.replaceChildren();

	if (view.state?.restartNeeded) {
		const bar = el('div', 'fluxing-restart');
		bar.append(el('span', null, say('Redémarrez Fluxer pour appliquer les changements.', 'Restart Fluxer to apply the changes.')));
		bar.append(ui.button(say('Redémarrer', 'Restart'), () => request('fluxing', 'restart').catch(() => {}), {kind: 'primary'}));
		body.append(bar);
	}

	if (!view.state) {
		body.append(ui.note(view.messages.get('page') ?? say('Chargement…', 'Loading…')));
		return;
	}

	const item = view.detail && items().find((entry) => entry.id === view.detail);

	if (item) {
		body.append(detailView(item));
	} else {
		view.detail = null;
		body.append(ui.note(say('Les extensions sont des ajouts non officiels à Fluxer. Elles tournent avec les mêmes droits que Fluxer : n\'installez que celles dont vous avez lu le code.', 'Extensions are unofficial additions to Fluxer. They run with the same rights as Fluxer: install only the ones whose code you have read.')));

		const grid = el('div', 'fluxing-grid');
		for (const entry of items()) grid.append(card(entry));
		body.append(grid);

		body.append(storeTools());
	}

	body.parentElement.scrollTop = scroll;
}

/** Under the cards: the button that fetches the current catalog from GitHub, and when it was last done. */
function storeTools() {
	const box = el('div', 'fluxing-store-tools');

	const busy = view.busy.get('catalog') === 'fetchCatalog';
	box.append(ui.button(busy ? say('Recherche…', 'Fetching…') : say('Chercher les extensions', 'Fetch extensions'), () => act('catalog', 'fetchCatalog', {}), {disabled: busy}));

	const at = view.state?.catalogFetchedAt;
	const text = el('span', 'fluxing-store-note');
	const message = view.messages.get('catalog');

	if (message) {
		text.textContent = message.text;
		text.dataset.kind = message.kind;
	} else if (at) {
		text.textContent = say(`Catalogue de GitHub du ${new Date(at).toLocaleString()}.`, `Catalog from GitHub, ${new Date(at).toLocaleString()}.`);
	} else {
		text.textContent = say('Le catalogue vient avec Fluxing ; ce bouton va chercher la liste du jour sur GitHub (un seul appel, sur votre clic).', 'The catalog ships with Fluxing; this button fetches the current list from GitHub (one request, on your click).');
	}

	box.append(text);
	return box;
}

// --- The entry in the settings sidebar ---

function tag() {
	return el('span', 'fluxing-tag', say('Non officiel', 'Unofficial'));
}

function nativeItem() {
	return Array.from(document.querySelectorAll(SIDEBAR_ITEM)).find((node) => !node.classList.contains('fluxing-item'));
}

/** The class that the app gives to the selected sidebar item. */
function selectedClass() {
	const selected = document.querySelector(`${SIDEBAR_ITEM}[aria-selected="true"]:not(.fluxing-item)`);
	const plain = nativeItem();
	if (!selected || !plain) return null;

	return Array.from(selected.classList).find((name) => !plain.classList.contains(name) && /Selected/.test(name)) ?? null;
}

function buildItem() {
	const model = nativeItem();

	const button = document.createElement('button');
	button.type = 'button';
	button.className = `${Array.from(model.classList).filter((name) => !/Selected|Focused/.test(name)).join(' ')} fluxing-item`;
	button.setAttribute('role', 'treeitem');
	button.setAttribute('aria-selected', 'false');
	button.dataset.settingsSidebarItem = 'true';

	// The puzzle icon, with the class of the app's own icons.
	const icon = model.querySelector('svg');
	const iconBox = document.createElement('span');
	iconBox.innerHTML = ICONS.puzzle;
	const svg = iconBox.firstElementChild;
	if (icon?.getAttribute('class')) svg.setAttribute('class', icon.getAttribute('class'));

	const label = el('span', model.querySelector('[data-flx$="sidebar-item-label"]')?.className ?? '', say('Extensions', 'Extensions'));

	const trailing = el('span', model.querySelector('[data-flx$="sidebar-item-trailing"]')?.className ?? '');
	trailing.append(tag());

	button.append(svg, label, trailing);
	button.addEventListener('click', openPanel);

	return button;
}

function decorateSidebar() {
	const item = document.querySelector('.fluxing-item');
	if (!item) return;

	const waiting = Object.values(updates).some((update) => update?.newer);
	item.classList.toggle('fluxing-has-update', waiting);
}

function openPanel() {
	const card = document.querySelector(CONTENT_CARD);
	const item = document.querySelector('.fluxing-item');
	if (!card || !item) return;

	closePanel();
	view.open = true;

	// The sidebar item looks selected, like the app's own.
	const selected = selectedClass();
	if (selected) item.dataset.selectedClass = selected;
	item.classList.add(...(selected ? [selected] : []), 'fluxing-item-selected');
	item.setAttribute('aria-selected', 'true');

	document.documentElement.dataset.fluxingPage = '';
	card.dataset.fluxingOpen = '';

	// Header: title and close button.
	const panel = el('div', 'fluxing-panel');
	const header = el('div', 'fluxing-panel-header');

	const titleModel = document.querySelector(TITLE);
	const title = el('h1', titleModel?.className ?? 'fluxing-panel-title', say('Extensions', 'Extensions'));
	title.append(tag());
	header.append(title);

	// The app's own header (with its close button) is hidden behind this page.
	const close = el('button', 'fluxing-close');
	close.type = 'button';
	close.setAttribute('aria-label', say('Fermer', 'Close'));
	close.innerHTML = ICONS.close;
	close.addEventListener('click', () => document.querySelector('[data-flx="app.settings-modal-header.button.close"]')?.click());
	header.append(close);

	// Body, drawn by drawPanel.
	const scroller = el('div', 'fluxing-panel-scroll');
	scroller.append(el('div', 'fluxing-panel-body'));

	panel.append(header, scroller);
	card.append(panel);
	view.panel = panel;

	drawPanel();
	loadState();
}

function closePanel() {
	view.open = false;
	view.panel?.remove();
	view.panel = null;

	delete document.documentElement.dataset.fluxingPage;
	for (const card of document.querySelectorAll('[data-fluxing-open]')) delete card.dataset.fluxingOpen;

	const item = document.querySelector('.fluxing-item');
	if (item) {
		if (item.dataset.selectedClass) item.classList.remove(item.dataset.selectedClass);
		item.classList.remove('fluxing-item-selected');
		item.setAttribute('aria-selected', 'false');
	}
}

function ensureSidebarItem() {
	if (view.open && !view.panel?.isConnected) closePanel();

	const anchor = Array.from(document.querySelectorAll(`${SIDEBAR_ITEM}[data-tab-id]`)).find((node) => APP_TABS.test(node.dataset.tabId));
	const category = anchor?.closest(SIDEBAR_CATEGORY);
	if (!category || category.querySelector(':scope > .fluxing-item')) return;

	category.append(buildItem());
	decorateSidebar();
}

// Any other tab closes the page.
document.addEventListener(
	'click',
	(event) => {
		if (!view.open) return;
		const target = event.target instanceof Element ? event.target : null;
		if (target?.closest('[data-settings-sidebar-item], [data-flx*="sidebar-sub-item"]') && !target.closest('.fluxing-item')) closePanel();
	},
	true,
);

// The app redraws its settings often: the sidebar item is put back at the next frame.
let scheduled = false;

new MutationObserver(() => {
	if (scheduled) return;
	scheduled = true;

	requestAnimationFrame(() => {
		scheduled = false;
		ensureSidebarItem();
	});
}).observe(document.documentElement, {childList: true, subtree: true});
