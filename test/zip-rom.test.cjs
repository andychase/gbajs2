const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { deflateRawSync } = require("node:zlib");
const test = require("node:test");
const vm = require("node:vm");

const { calculateCRC32, extractGbaRom, isZipFile } = require("../js/zip-rom.js");

function makeRom() {
	const rom = Buffer.alloc(0x100);
	for (let i = 0; i < rom.length; ++i) {
		rom[i] = (i * 17 + 3) & 0xff;
	}
	rom[0xb2] = 0x96;
	return rom;
}

function makeZip(entries) {
	const localParts = [];
	const centralParts = [];
	let localOffset = 0;
	for (const entry of entries) {
		const name = Buffer.from(entry.name, "utf8");
		const content = Buffer.from(entry.content || []);
		const method = entry.method === undefined ? 8 : entry.method;
		const compressed = method === 8 ? deflateRawSync(content) : content;
		const flags = entry.flags || 0;
		const crc = entry.crc === undefined
			? calculateCRC32(content)
			: entry.crc >>> 0;
		const uncompressedSize = entry.uncompressedSize === undefined
			? content.length
			: entry.uncompressedSize;
		const local = Buffer.alloc(30);
		local.writeUInt32LE(0x04034b50, 0);
		local.writeUInt16LE(20, 4);
		local.writeUInt16LE(flags, 6);
		local.writeUInt16LE(method, 8);
		local.writeUInt32LE(crc, 14);
		local.writeUInt32LE(compressed.length, 18);
		local.writeUInt32LE(uncompressedSize, 22);
		local.writeUInt16LE(name.length, 26);
		localParts.push(local, name, compressed);

		const central = Buffer.alloc(46);
		central.writeUInt32LE(0x02014b50, 0);
		central.writeUInt16LE(20, 4);
		central.writeUInt16LE(20, 6);
		central.writeUInt16LE(flags, 8);
		central.writeUInt16LE(method, 10);
		central.writeUInt32LE(crc, 16);
		central.writeUInt32LE(compressed.length, 20);
		central.writeUInt32LE(uncompressedSize, 24);
		central.writeUInt16LE(name.length, 28);
		central.writeUInt32LE(localOffset, 42);
		centralParts.push(central, name);
		localOffset += local.length + name.length + compressed.length;
	}
	const centralDirectory = Buffer.concat(centralParts);
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0);
	end.writeUInt16LE(entries.length, 8);
	end.writeUInt16LE(entries.length, 10);
	end.writeUInt32LE(centralDirectory.length, 12);
	end.writeUInt32LE(localOffset, 16);
	return new Blob([...localParts, centralDirectory, end]);
}

async function extractedBytes(entries) {
	const blob = await extractGbaRom(makeZip(entries));
	return Buffer.from(await blob.arrayBuffer());
}

test("ZIP loader extracts a deflated GBA ROM and ignores other file types", async () => {
	const rom = makeRom();
	const output = await extractedBytes([
		{ name: "readme.txt", content: Buffer.from("not a game") },
		{ name: "games/test.gba", content: rom }
	]);
	assert.deepEqual(output, rom);
	assert.equal(isZipFile({ name: "collection.ZIP" }), true);
	assert.equal(isZipFile({ name: "test.gba" }), false);
});

test("ZIP loader accepts a stored GBA ROM", async () => {
	const rom = makeRom();
	const output = await extractedBytes([
		{ name: "stored.gba", content: rom, method: 0 }
	]);
	assert.deepEqual(output, rom);
});

test("ZIP loader rejects archives without one unambiguous GBA ROM", async () => {
	await assert.rejects(
		extractGbaRom(makeZip([{ name: "readme.txt", content: Buffer.from("x") }])),
		/没有 \.gba 游戏/
	);
	await assert.rejects(
		extractGbaRom(makeZip([
			{ name: "one.gba", content: makeRom() },
			{ name: "two.gba", content: makeRom() }
		])),
		/包含多个 \.gba 游戏/
	);
});

test("ZIP loader rejects encrypted, unsupported, oversized, and corrupt entries", async () => {
	const rom = makeRom();
	await assert.rejects(
		extractGbaRom(makeZip([{ name: "locked.gba", content: rom, flags: 1 }])),
		/已加密/
	);
	await assert.rejects(
		extractGbaRom(makeZip([{ name: "unknown.gba", content: rom, method: 12 }])),
		/不支持的压缩格式/
	);
	await assert.rejects(
		extractGbaRom(makeZip([
			{ name: "large.gba", content: rom, uncompressedSize: 0x02000001 }
		])),
		/超过 32 MiB/
	);
	await assert.rejects(
		extractGbaRom(makeZip([{ name: "corrupt.gba", content: rom, crc: 0 }])),
		/校验失败/
	);
});

test("main-page game selection unwraps a ZIP before handing it to the emulator", async () => {
	const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
	const start = html.indexOf("function run(file) {");
	const end = html.indexOf("\n\t\t\tfunction loadBiosFromFile(", start);
	assert.ok(start >= 0 && end > start, "the main page should expose its game loader");
	const elements = {
		loader: { value: "selected.zip" },
		select: {
			textContent: "选择游戏",
			removeAttribute(name) { this.removedAttribute = name; }
		},
		"rom-load-status": { hidden: true, textContent: "" },
		"rom-patch-status": { hidden: true, textContent: "" },
		"rom-patch-active-status": { hidden: true, textContent: "" },
		pause: { textContent: "" }
	};
	let loadedRom = null;
	let startCount = 0;
	const context = {
		document: { getElementById(id) { return elements[id]; } },
		GBARomArchive: { isZipFile, extractGbaRom },
		gba: {
			paused: false,
			lastSavedataResetBlocked: false,
			loadRomFromFile(file, callback) {
				loadedRom = file;
				callback(true);
			},
			runStable() { ++startCount; }
		},
		pendingRomPatch: null,
		romPatchLoading: false,
		runCommands: [],
		configureBoktaiControls() {},
		configureEReaderControls() {},
		fadeOut() {},
		refreshStateSlotStatus() {},
		refreshBatterySaveList() {},
		refreshIodineSaveImportControls() {},
		setSavedataStatus() {},
		setTimeout,
		Promise
	};
	vm.runInNewContext(html.slice(start, end), context);
	const rom = makeRom();
	const zip = makeZip([{ name: "inside/game.gba", content: rom }]);
	Object.defineProperty(zip, "name", { value: "game.zip" });
	context.run(zip);
	await new Promise((resolve, reject) => {
		const deadline = Date.now() + 1000;
		function check() {
			if (
				startCount ||
				(elements["rom-load-status"].textContent !== "正在检查 ZIP 文件…" &&
					!elements["rom-load-status"].hidden)
			) {
				resolve();
			} else if (Date.now() >= deadline) {
				reject(new Error("main-page ZIP loading did not finish"));
			} else {
				setTimeout(check, 5);
			}
		}
		check();
	});
	assert.ok(
		loadedRom instanceof Blob,
		"the emulator should receive an unpacked Blob; status: " +
			elements["rom-load-status"].textContent
	);
	assert.deepEqual(Buffer.from(await loadedRom.arrayBuffer()), rom);
	assert.equal(startCount, 1, "a successfully unpacked game should start");
	assert.equal(elements["rom-load-status"].hidden, true);
});

test("main-page patch selection applies the patched buffer before starting the game", async () => {
	const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
	const start = html.indexOf("function readLocalFileBuffer(");
	const end = html.indexOf("\n\t\t\tfunction loadBiosFromFile(", start);
	assert.ok(start >= 0 && end > start, "the main page should expose its patch and game loaders");
	const elements = {
		loader: { value: "selected.gba" },
		"rom-patch-loader": { value: "selected.ips" },
		select: {
			textContent: "选择游戏",
			removeAttribute(name) { this.removedAttribute = name; }
		},
		"rom-load-status": { hidden: true, textContent: "" },
		"rom-patch-status": { hidden: false, textContent: "" },
		"rom-patch-active-status": { hidden: true, textContent: "" },
		pause: { textContent: "" }
	};
	let loadedBuffer = null;
	let started = 0;
	const context = {
		document: { getElementById(id) { return elements[id]; } },
		GBARomArchive: { isZipFile() { return false; } },
		GBARomPatch: {
			MAX_PATCH_SIZE: 1024,
			MAX_ROM_SIZE: 0x02000000,
			getFormat() { return "IPS"; },
			apply(source) {
				const patched = new Uint8Array(source.slice(0));
				patched[0] = 0x42;
				return patched.buffer;
			}
		},
		gba: {
			paused: false,
			lastSavedataResetBlocked: false,
			loadRomFromFile() { assert.fail("patch path should load a buffer"); },
			loadRomFromBuffer(buffer, callback) {
				loadedBuffer = buffer;
				callback(true);
			},
			runStable() { ++started; }
		},
		pendingRomPatch: null,
		romPatchSelectionGeneration: 0,
		romPatchLoading: false,
		runCommands: [],
		configureBoktaiControls() {},
		configureEReaderControls() {},
		fadeOut() {},
		refreshStateSlotStatus() {},
		refreshBatterySaveList() {},
		refreshIodineSaveImportControls() {},
		setSavedataStatus() {},
		setTimeout,
		Promise
	};
	vm.runInNewContext(html.slice(start, end), context);
	const patchFile = {
		name: "translation.ips",
		size: 1,
		arrayBuffer() { return Promise.resolve(Uint8Array.of(1).buffer); }
	};
	context.selectRomPatch(patchFile);
	await new Promise((resolve) => setImmediate(resolve));
	assert.equal(context.pendingRomPatch.format, "IPS");
	assert.match(elements["rom-patch-status"].textContent, /选择游戏后应用/);

	const romFile = {
		name: "game.gba",
		size: 0xc0,
		arrayBuffer() { return Promise.resolve(new ArrayBuffer(0xc0)); }
	};
	context.run(romFile);
	await new Promise((resolve) => setImmediate(resolve));
	assert.equal(new Uint8Array(loadedBuffer)[0], 0x42);
	assert.equal(context.pendingRomPatch, null);
	assert.match(elements["rom-patch-active-status"].textContent, /已应用 IPS 补丁/);
	assert.equal(started, 1);
});

test("ZIP parser rejects truncated and ZIP64 archives with clear errors", async () => {
	const emptyZip = makeZip([]);
	const emptyBytes = Buffer.from(await emptyZip.arrayBuffer());
	await assert.rejects(
		extractGbaRom(new Blob([emptyBytes.subarray(0, 8)])),
		/目录损坏或不完整/
	);
	const zip64Bytes = Buffer.from(emptyBytes);
	zip64Bytes.writeUInt32LE(0xffffffff, zip64Bytes.length - 6);
	await assert.rejects(
		extractGbaRom(new Blob([zip64Bytes])),
		/ZIP64/
	);
});
