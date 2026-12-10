// Page part of a Fluxing extension. Runs in the app page, inside a function
// that receives `fluxing`. Use the app's `data-flx` attributes to find things.

fluxing.request('hello').then((text) => console.log(`[my-extension] ${text}`));

fluxing.registerSettings((container, ui) => {
	const section = ui.section(fluxing.say('Exemple', 'Example'), fluxing.say('Vos réglages ici.', 'Your settings here.'));
	section.content.append(
		ui.switchRow({
			label: fluxing.say('Un interrupteur', 'A switch'),
			checked: true,
			onChange: (value) => console.log('[my-extension] switch', value),
		}),
	);
	container.append(section.element);
});
