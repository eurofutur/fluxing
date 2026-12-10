'use strict';
// Fluxing: reads a tar archive held in memory (the source archives GitHub
// builds for a release). Regular files and directories only; no dependency.

const BLOCK = 512;

function field(header, start, length) {
	const bytes = header.subarray(start, start + length);
	const end = bytes.indexOf(0);
	return bytes.subarray(0, end < 0 ? length : end).toString('utf8');
}

function octal(header, start, length) {
	const value = parseInt(field(header, start, length).trim() || '0', 8);

	if (!Number.isSafeInteger(value) || value < 0) throw new Error('bad tar header');
	return value;
}

/** The "path" record of a pax extended header, if any. */
function paxPath(data) {
	let offset = 0;
	const text = data.toString('utf8');

	while (offset < text.length) {
		const space = text.indexOf(' ', offset);
		if (space < 0) break;

		const length = Number(text.slice(offset, space));
		if (!Number.isSafeInteger(length) || length <= 0) break;

		const record = text.slice(space + 1, offset + length - 1);
		if (record.startsWith('path=')) return record.slice(5);

		offset += length;
	}

	return null;
}

/** Returns [{name, type: 'file' | 'dir', data}] for an uncompressed tar buffer. */
function readTar(buffer) {
	const entries = [];
	let offset = 0;
	let nextName = null;

	while (offset + BLOCK <= buffer.length) {
		const header = buffer.subarray(offset, offset + BLOCK);
		if (header.every((byte) => byte === 0)) break;

		const size = octal(header, 124, 12);
		const type = String.fromCharCode(header[156] || 48);

		const start = offset + BLOCK;
		if (start + size > buffer.length) throw new Error('truncated tar archive');
		const data = buffer.subarray(start, start + size);
		offset = start + Math.ceil(size / BLOCK) * BLOCK;

		if (type === 'x') {
			nextName = paxPath(data);
			continue;
		}
		if (type === 'g') continue;

		const prefix = field(header, 345, 155);
		const name = nextName ?? (prefix ? `${prefix}/${field(header, 0, 100)}` : field(header, 0, 100));
		nextName = null;

		if (type === '0' || type === '\0' || type === '7') entries.push({name, type: 'file', data});
		else if (type === '5') entries.push({name, type: 'dir', data});
	}

	return entries;
}

module.exports = {readTar};
