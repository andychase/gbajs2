const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const patchContext = vm.createContext({});
vm.runInContext(
	fs.readFileSync(path.join(root, "js/rom-patch.js"), "utf8"),
	patchContext
);
const romPatch = patchContext.GBARomPatch;

function crc32(bytes) {
	let crc = 0xffffffff;
	for (const byte of bytes) {
		crc ^= byte;
		for (let bit = 0; bit < 8; ++bit) {
			crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
		}
	}
	return (crc ^ 0xffffffff) >>> 0;
}

function encodeVarint(value) {
	const bytes = [];
	do {
		let byte = value % 128;
		value = Math.floor(value / 128);
		if (value === 0) {
			byte |= 0x80;
			bytes.push(byte);
			break;
		}
		bytes.push(byte);
		--value;
	} while (true);
	return bytes;
}

function appendU32LE(bytes, value) {
	bytes.push(value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, value >>> 24);
}

function makeBPS(source, target, commands) {
	const bytes = [
		...Buffer.from("BPS1"),
		...encodeVarint(source.length),
		...encodeVarint(target.length),
		...encodeVarint(0)
	];
	for (const command of commands) {
		const type = { sourceRead: 0, targetRead: 1, sourceCopy: 2, targetCopy: 3 }[
			command.type
		];
		bytes.push(...encodeVarint(((command.length - 1) << 2) | type));
		if (command.type === "targetRead") {
			bytes.push(...target.slice(command.targetOffset, command.targetOffset + command.length));
		} else if (command.type === "sourceCopy" || command.type === "targetCopy") {
			const delta = command.delta;
			bytes.push(...encodeVarint(delta < 0 ? -delta * 2 + 1 : delta * 2));
		}
	}
	appendU32LE(bytes, crc32(source));
	appendU32LE(bytes, crc32(target));
	appendU32LE(bytes, crc32(bytes));
	return Uint8Array.from(bytes);
}

function makeIPS(records, finalSize) {
	const bytes = [...Buffer.from("PATCH")];
	for (const record of records) {
		bytes.push(
			(record.offset >>> 16) & 0xff,
			(record.offset >>> 8) & 0xff,
			record.offset & 0xff
		);
		if (record.rle) {
			bytes.push(0, 0, (record.length >>> 8) & 0xff, record.length & 0xff, record.value);
		} else {
			bytes.push((record.bytes.length >>> 8) & 0xff, record.bytes.length & 0xff);
			bytes.push(...record.bytes);
		}
	}
	bytes.push(...Buffer.from("EOF"));
	if (finalSize !== undefined) {
		bytes.push((finalSize >>> 16) & 0xff, (finalSize >>> 8) & 0xff, finalSize & 0xff);
	}
	return Uint8Array.from(bytes);
}

function makeUPS(source, target) {
	const bytes = [
		...Buffer.from("UPS1"),
		...encodeVarint(source.length),
		...encodeVarint(target.length)
	];
	const maxLength = Math.max(source.length, target.length);
	let cursor = 0;
	while (cursor < maxLength) {
		while (
			cursor < maxLength &&
			((source[cursor] || 0) ^ (target[cursor] || 0)) === 0
		) {
			++cursor;
		}
		if (cursor >= maxLength) {
			break;
		}
		const start = cursor;
		bytes.push(...encodeVarint(start - (bytes.upsCursor || 0)));
		while (
			cursor < maxLength &&
			((source[cursor] || 0) ^ (target[cursor] || 0)) !== 0
		) {
			bytes.push((source[cursor] || 0) ^ (target[cursor] || 0));
			++cursor;
		}
		bytes.push(0);
		bytes.upsCursor = cursor + 1;
		cursor = bytes.upsCursor;
	}
	appendU32LE(bytes, crc32(source));
	appendU32LE(bytes, crc32(target));
	appendU32LE(bytes, crc32(bytes));
	return Uint8Array.from(bytes);
}

test("IPS patches copy data, fill repeated bytes, and honor final truncation", () => {
	const source = Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8]);
	const patch = makeIPS(
		[
			{ offset: 1, bytes: [9, 10] },
			{ offset: 10, rle: true, length: 3, value: 0x7a }
		],
		5
	);
	assert.equal(romPatch.getFormat(patch), "IPS");
	assert.deepEqual(
		Array.from(new Uint8Array(romPatch.apply(source, patch))),
		[1, 9, 10, 4, 5],
		"the IPS final-size marker can trim the original ROM"
	);

	const expanded = romPatch.apply(
		Uint8Array.from([1, 2]).buffer,
		makeIPS([{ offset: 4, rle: true, length: 2, value: 0x55 }])
	);
	assert.deepEqual(Array.from(new Uint8Array(expanded)), [1, 2, 0, 0, 0x55, 0x55]);
});

test("UPS patches validate checksums and apply in either direction", () => {
	const source = Uint8Array.from([10, 20, 30, 40]);
	const target = Uint8Array.from([10, 25, 30, 40, 50]);
	const patch = makeUPS(source, target);
	assert.equal(romPatch.getFormat(patch), "UPS");
	assert.deepEqual(Array.from(new Uint8Array(romPatch.apply(source, patch))), Array.from(target));
	assert.deepEqual(Array.from(new Uint8Array(romPatch.apply(target, patch))), Array.from(source));

	const corrupt = patch.slice();
	corrupt[corrupt.length - 5] ^= 1;
	assert.throws(() => romPatch.apply(source, corrupt), /校验/);
	assert.throws(() => romPatch.apply(Uint8Array.of(1, 2), patch), /不匹配/);
});

test("BPS patches support source, literal, relative-copy, and overlapping target-copy commands", () => {
	const source = Uint8Array.from([1, 2, 3, 4, 5, 6]);
	const target = Uint8Array.from([1, 2, 9, 4, 5, 1, 2, 9, 4]);
	const patch = makeBPS(source, target, [
		{ type: "sourceRead", length: 2 },
		{ type: "targetRead", length: 1, targetOffset: 2 },
		{ type: "sourceCopy", length: 2, delta: 3 },
		{ type: "targetCopy", length: 4, delta: 0 }
	]);
	assert.equal(romPatch.getFormat(patch), "BPS");
	assert.deepEqual(Array.from(new Uint8Array(romPatch.apply(source, patch))), Array.from(target));

	const repeated = Uint8Array.from([0x7f, 0x7f, 0x7f, 0x7f]);
	const repeatPatch = makeBPS(Uint8Array.of(0x7f), repeated, [
		{ type: "sourceRead", length: 1 },
		{ type: "targetCopy", length: 3, delta: 0 }
	]);
	assert.deepEqual(
		Array.from(new Uint8Array(romPatch.apply(Uint8Array.of(0x7f), repeatPatch))),
		Array.from(repeated),
		"BPS target copies can repeat data produced by the same command"
	);

	const corrupt = patch.slice();
	corrupt[corrupt.length - 6] ^= 0x10;
	assert.throws(() => romPatch.apply(source, corrupt), /校验/);
	assert.throws(() => romPatch.apply(Uint8Array.of(9), patch), /不匹配/);
});

test("ROM patch parser rejects unknown formats, truncated patches, and oversized input", () => {
	assert.equal(romPatch.getFormat(Uint8Array.of(1, 2, 3)), null);
	assert.throws(() => romPatch.apply(Uint8Array.of(1), Uint8Array.of(1, 2)), /不支持/);
	assert.throws(
		() => romPatch.apply(Uint8Array.of(1), Uint8Array.from(Buffer.from("PATCH"))),
		/IPS 补丁结尾无效/
	);
	assert.throws(
		() => romPatch.apply(new Uint8Array(romPatch.MAX_ROM_SIZE + 1), Uint8Array.of(1)),
		/32 MiB/
	);
	assert.throws(
		() => romPatch.apply(Uint8Array.of(1), new Uint8Array(romPatch.MAX_PATCH_SIZE + 1)),
		/64 MiB/
	);
});

test("main page exposes patch selection before game loading and a patched-game status", () => {
	const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
	assert.match(html, /<script src="js\/rom-patch\.js"><\/script>/);
	assert.match(html, /accept="\.ips,\.ups,\.bps,application\/octet-stream"/);
	assert.match(html, /选择补丁（可选）/);
	assert.match(html, /存档与原版游戏分开保存/);
});
