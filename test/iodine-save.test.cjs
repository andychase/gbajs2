const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const context = vm.createContext({
	atob: globalThis.atob,
	btoa: globalThis.btoa
});
vm.runInContext(
	fs.readFileSync(path.join(root, "js/iodine-save.js"), "utf8"),
	context
);

function makePackage(blobs, consoleID = "GameBoyAdvance") {
	let body = Buffer.from([Buffer.byteLength(consoleID), ...Buffer.from(consoleID)]);
	for (const [id, data] of blobs) {
		const encoded = Buffer.from(data).toString("base64");
		const idBytes = Buffer.from(id, "latin1");
		body = Buffer.concat([
			body,
			Buffer.from([idBytes.length]),
			idBytes,
			Buffer.from([encoded.length, 0, 0, 0]),
			Buffer.from(encoded)
		]);
	}
	const header = Buffer.alloc(17);
	Buffer.from("EMULATOR_DATA").copy(header, 0);
	header.writeUInt32LE(header.length + body.length, 13);
	return Buffer.concat([header, body]);
}

test("IodineGBA package parser extracts raw GBA save bytes", () => {
	const packageBytes = makePackage([
		["SAVE_POKEMON", Buffer.from([0x00, 0xff, 0x37, 0x80])],
		["FREEZE_SLOT", Buffer.from([1, 2, 3])]
	]);
	const parsed = context.GameBoyAdvanceIodineSavePackage.parse(packageBytes);
	assert.equal(parsed.consoleID, "GameBoyAdvance");
	assert.equal(parsed.blobs.length, 2);
	assert.equal(parsed.blobs[0].id, "SAVE_POKEMON");
	assert.deepEqual(Array.from(parsed.blobs[0].data), [0, 255, 0x37, 0x80]);
	assert.equal(parsed.blobs[1].id, "FREEZE_SLOT");
});

test("IodineGBA package parser supports a view into a larger buffer", () => {
	const packageBytes = makePackage([["SAVE_GAME", Buffer.from([1])]]);
	const enclosing = Buffer.concat([Buffer.from([9, 8]), packageBytes, Buffer.from([7])]);
	const view = enclosing.subarray(2, 2 + packageBytes.length);
	const parsed = context.GameBoyAdvanceIodineSavePackage.parse(view);
	assert.deepEqual(Array.from(parsed.blobs[0].data), [1]);
});

test("IodineGBA package parser preserves non-ASCII cartridge-name bytes", () => {
	const parsed = context.GameBoyAdvanceIodineSavePackage.parse(
		makePackage([["SAVE_GUID_GAME\u0096", Buffer.from([1, 2])]])
	);
	assert.equal(parsed.blobs[0].id, "SAVE_GUID_GAME\u0096");
	assert.deepEqual(Array.from(parsed.blobs[0].data), [1, 2]);
});

test("IodineGBA game name matches the raw cartridge-header byte rule", () => {
	const rom = new Uint8Array(0xc0);
	rom.set(Buffer.from("ABCDEF", "ascii"), 0xac);
	rom[0xb2] = 0x96;
	assert.equal(
		context.GameBoyAdvanceIodineSavePackage.gameNameFromRom(rom),
		"GUID_ABCDEF\u0096"
	);
	rom[0xac] = 0;
	assert.equal(
		context.GameBoyAdvanceIodineSavePackage.gameNameFromRom(rom).slice(5, 6),
		"_"
	);
	assert.throws(
		() => context.GameBoyAdvanceIodineSavePackage.gameNameFromRom(new Uint8Array(0xb2)),
		/too short/
	);
});

test("IodineGBA package serializer interoperates with save and type entries", () => {
	const id = "GUID_TEST_\u0096";
	const packageBytes = context.GameBoyAdvanceIodineSavePackage.serialize([
		{ id: "SAVE_" + id, data: Uint8Array.of(0, 255, 0x37) },
		{ id: "SAVE_TYPE_" + id, data: Uint8Array.of(2) }
	]);
	const parsed = context.GameBoyAdvanceIodineSavePackage.parse(packageBytes);
	assert.deepEqual(
		Array.from(parsed.blobs, (entry) => [entry.id, Array.from(entry.data)]),
		[
			["SAVE_" + id, [0, 255, 0x37]],
			["SAVE_TYPE_" + id, [2]]
		]
	);
	assert.equal(context.GameBoyAdvanceIodineSavePackage.isBatterySaveId("SAVE_" + id), true);
	assert.equal(context.GameBoyAdvanceIodineSavePackage.isBatterySaveId("SAVE_TYPE_" + id), false);
});

test("IodineGBA package serializer rejects duplicate IDs and invalid byte names", () => {
	const serialize = context.GameBoyAdvanceIodineSavePackage.serialize;
	assert.throws(
		() => serialize([
			{ id: "SAVE_GAME", data: Uint8Array.of(1) },
			{ id: "SAVE_GAME", data: Uint8Array.of(2) }
		]),
		/duplicate/i
	);
	assert.throws(
		() => serialize([{ id: "SAVE_\u0100", data: Uint8Array.of(1) }]),
		/single-byte/
	);
});

test("IodineGBA package parser rejects bad headers, consoles, and lengths", () => {
	assert.throws(
		() => context.GameBoyAdvanceIodineSavePackage.parse(Buffer.alloc(18)),
		/package header/
	);
	assert.throws(
		() => context.GameBoyAdvanceIodineSavePackage.parse(makePackage([], "GameBoy")),
		/not for Game Boy Advance/
	);
	const badLength = makePackage([["SAVE_GAME", Buffer.from([1])]]);
	badLength[13]++;
	assert.throws(
		() => context.GameBoyAdvanceIodineSavePackage.parse(badLength),
		/length does not match/
	);
});

test("IodineGBA package parser rejects malformed, duplicate, and oversized blobs", () => {
	const invalidBase64 = makePackage([["SAVE_GAME", Buffer.from([1])]]);
	const idStart = 18 + Buffer.byteLength("GameBoyAdvance");
	const payloadStart = idStart + 1 + Buffer.byteLength("SAVE_GAME") + 4;
	invalidBase64[payloadStart] = 0x25;
	assert.throws(
		() => context.GameBoyAdvanceIodineSavePackage.parse(invalidBase64),
		/Invalid Base64 data/
	);
	assert.throws(
		() => context.GameBoyAdvanceIodineSavePackage.parse(
			makePackage([
				["SAVE_GAME", Buffer.from([1])],
				["SAVE_GAME", Buffer.from([2])]
			])
		),
		/duplicate blob/
	);
	assert.throws(
		() => context.GameBoyAdvanceIodineSavePackage.parse(
			new Uint8Array(16 * 1024 * 1024 + 1)
		),
		/too large/
	);
});
