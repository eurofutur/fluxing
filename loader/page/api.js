// Fluxing, page side: what an extension gets as `fluxing`. Unofficial, not
// affiliated with Fluxer. Runs once per extension, in the world of that
// extension (its own isolated world, or the app's world), wrapped in a function
// that receives `boot` ({id, key, skipRisky}) and returns the API. It uses the
// page (DOM, console) and nothing of the app's own variables.

const REQUEST_PREFIX = '[fluxing:req] ';
const RISKY_PREFIX = '[fluxing:risky] ';
const REQUEST_TIMEOUT_MS = 180000;

// Kept now: a later change of console.debug by the page does not reach these messages.
const send = console.debug.bind(console);

const language = () => document.documentElement.lang || navigator.language || 'en';
const say = (fr, en) => (/^fr\b/i.test(language()) ? fr : en);

// --- Requests to the main-process side ---
// A request is a console message; the answer comes back into this world. The
// key says who asks: the main process gave it to this extension alone.

let lastSeq = 0;
let accountsChanged = null;
const waiting = new Map();

function request(name, args) {
	return new Promise((resolve, reject) => {
		const seq = ++lastSeq;

		const timer = setTimeout(() => {
			if (waiting.delete(seq)) reject(new Error('no answer'));
		}, REQUEST_TIMEOUT_MS);

		waiting.set(seq, {resolve, reject, timer});
		send(REQUEST_PREFIX + JSON.stringify({seq, ext: boot.id, key: boot.key, name, args: args ?? null}));
	});
}

function reply(seq, result) {
	// Not an answer: something that changed in the main process.
	if (seq === 0) {
		if (result?.event === 'accounts') accountsChanged?.(result.value);
		return;
	}

	const entry = waiting.get(seq);
	if (!entry) return;

	waiting.delete(seq);
	clearTimeout(entry.timer);

	if (result?.ok) entry.resolve(result.value);
	else entry.reject(new Error(result?.error ?? 'failed'));
}

// Where the main process puts the answers, one entry per extension of this world.
if (!window.__fluxingReplies) window.__fluxingReplies = new Map();
window.__fluxingReplies.set(boot.id, reply);

// --- Small building blocks in the style of the app's settings ---

function el(tag, className, text) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text != null) node.textContent = text;
	return node;
}

const ui = {
	/** A new element, with a class and a text. */
	el,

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

// --- The extension's own part of its page ---
// The Extensions page lives in the app's world and this code may not: a
// function cannot go from one world to the other, an element can. The page
// makes an empty element marked with the id and says so with an event; the
// extension draws into it from here.

let render = null;

function ownElement() {
	for (const node of document.querySelectorAll('[data-fluxing-settings]')) {
		if (node.dataset.fluxingSettings === boot.id) return node;
	}
	return null;
}

function drawSettings(own) {
	if (!render || !own) return;

	own.replaceChildren();
	try {
		render(own, ui);
	} catch (error) {
		own.append(ui.note(String(error.message), 'error'));
	}
}

document.addEventListener('fluxing:settings', (event) => {
	if (event.target?.dataset?.fluxingSettings === boot.id) drawSettings(event.target);
});

return {
	id: boot.id,
	say,
	skipRisky: Boolean(boot.skipRisky),

	request,

	/** The extension's own settings: one JSON file in the Fluxer profile. read() gives null when there is none yet. */
	settings: {
		read: () => request('fluxing:settings.read'),
		write: (value) => request('fluxing:settings.write', value),
	},

	/** One line in the Fluxing log. No account data in it. */
	log: (text) => request('fluxing:log', String(text)).catch(() => {}),

	/**
	 * The signed-in accounts, from the app's local cache (read-only, no token):
	 * {accounts: [{accountKey, user, guilds, dms, friends, requests, …}], error}.
	 * Only with "world": "main". onChange(fn) works after a first read().
	 */
	accounts: {
		read: () => request('fluxing:accounts.read'),
		onChange: (fn) => {
			accountsChanged = fn;
		},
	},

	/** Marks the start and the end of a step that could stop the app start. */
	risky: (phase) => send(`${RISKY_PREFIX}${phase === 'start' ? 'start' : 'done'}:${boot.id}:${boot.key}`),

	/** render(container, ui) draws the extension's own part of its page. */
	registerSettings: (fn) => {
		render = fn;
		drawSettings(ownElement());
	},

	/** Draws its page again (after a change it made). */
	refreshSettings: () => drawSettings(ownElement()),

	ui,
};
