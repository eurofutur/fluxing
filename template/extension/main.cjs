'use strict';
// Main-process part of a Fluxing extension. start(ctx) runs once, before the app window opens.

function start(ctx) {
	// Answers fluxing.request('hello') from the page.
	ctx.handle('hello', () => `Hello from ${ctx.manifest.name} ${ctx.manifest.version}`);
	ctx.handle('save', (value) => {
		ctx.settings.write({greeting: String(value?.greeting ?? '')});
		return true;
	});
	ctx.handle('load', () => ctx.settings.read() ?? {greeting: ''});
}

module.exports = {start};
