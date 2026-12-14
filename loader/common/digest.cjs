'use strict';
// Fluxing: the digest of an extension, the one the catalog pins.
//
// One line per file, "<sha256 of the file>  <name>", for manifest.json and
// every file the manifest lists, sorted by name; the digest is the SHA-256 of
// these lines. The same result in a shell, from the extension folder:
//   sha256sum manifest.json <files…>   (sorted by name)   | sha256sum

const crypto = require('node:crypto');

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

/** The digest of a Map of file name -> Buffer. */
function digestFiles(files) {
	const lines = Array.from(files.keys())
		.sort()
		.map((name) => `${sha256(files.get(name))}  ${name}\n`);

	return sha256(lines.join(''));
}

/** The digest of an installed extension: its manifest.json and the files it lists, read from DIR. */
function digestDir(dir, manifest) {
	const fs = require('node:fs');
	const path = require('node:path');

	const files = new Map();
	for (const name of ['manifest.json', ...manifest.files]) files.set(name, fs.readFileSync(path.join(dir, name)));

	return digestFiles(files);
}

module.exports = {digestDir, digestFiles};
