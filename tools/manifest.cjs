'use strict';
// Fluxing: manifest helper for the shell scripts.
//   manifest.cjs read DIR       prints "id<TAB>version<TAB>name<TAB>file file …", exits 1 if invalid
//   manifest.cjs compare A B    prints -1, 0 or 1 (version A against version B)
const fs = require('node:fs');
const path = require('node:path');
const {compareVersions, validateManifest} = require('../loader/common/manifest.cjs');

const [command, a, b] = process.argv.slice(2);
try {
	if (command === 'read') {
		const manifest = validateManifest(JSON.parse(fs.readFileSync(path.join(a, 'manifest.json'), 'utf8')));
		for (const file of manifest.files) {
			if (!fs.existsSync(path.join(a, file))) throw new Error(`${file} is missing`);
		}
		console.log([manifest.id, manifest.version, manifest.name, manifest.files.join(' ')].join('\t'));
	} else if (command === 'compare') {
		console.log(Math.sign(compareVersions(a, b)));
	} else {
		throw new Error('usage: manifest.cjs read DIR | compare A B');
	}
} catch (error) {
	console.error(`fluxing: ${error.message}`);
	process.exit(1);
}
