const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const context = vm.createContext({ atob: globalThis.atob, btoa: globalThis.btoa });
vm.runInContext(
	fs.readFileSync(path.join(root, "js/save-store.js"), "utf8"),
	context
);

function makeStorage(initial = {}) {
	const values = new Map(Object.entries(initial));
	return {
		get length() {
			return values.size;
		},
		key(index) {
			return Array.from(values.keys())[index] || null;
		},
		getItem(key) {
			return values.has(key) ? values.get(key) : null;
		},
		setItem(key, value) {
			values.set(key, String(value));
		},
		removeItem(key) {
			values.delete(key);
		},
		values
	};
}

test("battery save store lists this emulator's saves and reports exact sizes", () => {
	const storage = makeStorage({
		"com.endrift.gbajs.ZZZZ": "AQID",
		"com.endrift.gbajs.AAAA": "AA==",
		"other-emulator.GAME": "AQID",
		"com.endrift.gbajs.bad\ncode": "AQID",
		"com.endrift.gbajs.CORRUPT": "not-base64"
	});
	const store = new context.GameBoyAdvanceSaveStore(
		storage,
		"com.endrift.gbajs"
	);
	const entries = store.list();
	assert.equal(
		JSON.stringify(
			entries.map(({ code, byteLength, valid }) => ({ code, byteLength, valid }))
		),
		JSON.stringify([
			{ code: "AAAA", byteLength: 1, valid: true },
			{ code: "bad\ncode", byteLength: 3, valid: true },
			{ code: "CORRUPT", byteLength: 0, valid: false },
			{ code: "ZZZZ", byteLength: 3, valid: true }
		])
	);
});

test("battery save store reads raw bytes and removes only the requested save", () => {
	const storage = makeStorage({
		"com.endrift.gbajs.GAME": "AP8B",
		"com.endrift.gbajs.OTHER": "AQID"
	});
	const store = new context.GameBoyAdvanceSaveStore(
		storage,
		"com.endrift.gbajs"
	);
	assert.deepEqual(Array.from(store.read("GAME")), [0, 255, 1]);
	store.remove("GAME");
	assert.equal(storage.getItem("com.endrift.gbajs.GAME"), null);
	assert.equal(storage.getItem("com.endrift.gbajs.OTHER"), "AQID");
	assert.equal(store.read("MISSING"), null);
});

test("battery save store writes only the provided byte range", () => {
	const storage = makeStorage();
	const store = new context.GameBoyAdvanceSaveStore(
		storage,
		"com.endrift.gbajs"
	);
	const bytes = Uint8Array.of(0xff, 0x01, 0x02, 0xee);
	store.write("GAME", bytes.subarray(1, 3));
	assert.equal(storage.getItem("com.endrift.gbajs.GAME"), "AQI=");
	assert.deepEqual(Array.from(store.read("GAME")), [0x01, 0x02]);
});

test("battery save backups export and restore legacy and ROM-specific saves", () => {
	const source = new context.GameBoyAdvanceSaveStore(makeStorage(), "com.endrift.gbajs");
	const identity = "gbajs2-v1:TEST:4:" + "a".repeat(64);
	source.write("OLD1", Uint8Array.of(1, 2, 3));
	source.write("TEST", Uint8Array.of(4, 5, 6), identity);

	const backup = source.exportBackup();
	const parsed = JSON.parse(backup);
	assert.equal(parsed.format, "gbajs2-battery-save-backup");
	assert.equal(parsed.version, 1);
	assert.equal(parsed.saves.length, 2);

	const restored = new context.GameBoyAdvanceSaveStore(makeStorage(), "com.endrift.gbajs");
	const restoredResult = restored.restoreBackup(backup);
	assert.equal(restoredResult.restored, 2);
	assert.equal(restoredResult.unchanged, 0);
	assert.equal(restoredResult.skipped, 0);
	assert.deepEqual(Array.from(restored.read("OLD1")), [1, 2, 3]);
	assert.deepEqual(Array.from(restored.read("TEST", identity)), [4, 5, 6]);
});

test("battery save backup restore merges missing saves and preserves existing data", () => {
	const source = new context.GameBoyAdvanceSaveStore(makeStorage(), "com.endrift.gbajs");
	const identity = "gbajs2-v1:TEST:4:" + "b".repeat(64);
	source.write("SAME", Uint8Array.of(1, 2));
	source.write("DIFF", Uint8Array.of(3, 4));
	source.write("TEST", Uint8Array.of(5, 6), identity);
	const backup = source.exportBackup();

	const target = new context.GameBoyAdvanceSaveStore(makeStorage(), "com.endrift.gbajs");
	target.write("SAME", Uint8Array.of(1, 2));
	target.write("DIFF", Uint8Array.of(9, 9));
	const result = target.restoreBackup(backup);

	assert.equal(result.restored, 1);
	assert.equal(result.unchanged, 1);
	assert.equal(result.skipped, 1);
	assert.deepEqual(Array.from(target.read("SAME")), [1, 2]);
	assert.deepEqual(Array.from(target.read("DIFF")), [9, 9]);
	assert.deepEqual(Array.from(target.read("TEST", identity)), [5, 6]);
});

test("battery save backups validate all checksums before modifying storage", () => {
	const source = new context.GameBoyAdvanceSaveStore(makeStorage(), "com.endrift.gbajs");
	source.write("FIRST", Uint8Array.of(1, 2));
	source.write("SECOND", Uint8Array.of(3, 4));
	const backup = JSON.parse(source.exportBackup());
	backup.saves[1].crc32 ^= 1;
	const target = new context.GameBoyAdvanceSaveStore(makeStorage(), "com.endrift.gbajs");

	assert.throws(() => target.restoreBackup(backup), /checksum/);
	assert.equal(target.list().length, 0);
});

test("battery save backup restore rolls back a failed storage batch", () => {
	const source = new context.GameBoyAdvanceSaveStore(makeStorage(), "com.endrift.gbajs");
	source.write("FIRST", Uint8Array.of(1, 2));
	source.write("SECOND", Uint8Array.of(3, 4));
	const storage = makeStorage();
	const originalSetItem = storage.setItem.bind(storage);
	let writes = 0;
	storage.setItem = (key, value) => {
		if (++writes === 2) {
			throw new Error("storage quota reached");
		}
		originalSetItem(key, value);
	};
	const target = new context.GameBoyAdvanceSaveStore(storage, "com.endrift.gbajs");

	assert.throws(() => target.restoreBackup(source.exportBackup()), /quota/);
	assert.equal(target.list().length, 0, "the first write is removed after the second fails");
});

test("battery save store rejects malformed data and oversized game codes", () => {
	const store = new context.GameBoyAdvanceSaveStore(
		makeStorage({ "com.endrift.gbajs.BAD": "broken" }),
		"com.endrift.gbajs"
	);
	assert.throws(() => store.read("BAD"), /damaged/);
	assert.throws(() => store.read("A".repeat(33)), /Invalid game save code/);
	assert.throws(() => store.remove("A".repeat(33)), /Invalid game save code/);
});

test("read errors identify the exact or legacy save without changing stored bytes", () => {
	const identity = "gbajs2-v1:TEST:4:" + "a".repeat(64);
	const exactKey = "com.endrift.gbajs.@rom@" + identity;
	const storage = makeStorage({
		[exactKey]: "broken",
		"com.endrift.gbajs.OLD1": "also-broken"
	});
	const store = new context.GameBoyAdvanceSaveStore(storage, "com.endrift.gbajs");
	assert.throws(
		() => store.readForRom("TEST", identity),
		(error) => error.saveCode === "TEST" &&
			error.saveIdentity === identity &&
			error.saveLegacy === false
	);
	assert.throws(
		() => store.readForRom("OLD1", "gbajs2-v1:OLD1:4:" + "b".repeat(64)),
		(error) => error.saveCode === "OLD1" &&
			error.saveIdentity === null &&
			error.saveLegacy === true
	);
	assert.equal(storage.getItem(exactKey), "broken");
	assert.equal(storage.getItem("com.endrift.gbajs.OLD1"), "also-broken");
});

test("battery save store preserves saves for ROMs with no product code", () => {
	const storage = makeStorage();
	const store = new context.GameBoyAdvanceSaveStore(
		storage,
		"com.endrift.gbajs"
	);
	store.write("", Uint8Array.of(0x12, 0x34));
	assert.deepEqual(Array.from(store.read("")), [0x12, 0x34]);
	assert.equal(store.list()[0].code, "");
});

test("battery saves are isolated by full ROM identity when product codes match", () => {
	const storage = makeStorage();
	const store = new context.GameBoyAdvanceSaveStore(
		storage,
		"com.endrift.gbajs"
	);
	const revisionA = "gbajs2-v1:TEST:1024:" + "a".repeat(64);
	const revisionB = "gbajs2-v1:TEST:1024:" + "b".repeat(64);

	store.writeForRom("TEST", revisionA, Uint8Array.of(0x11, 0x12));
	store.writeForRom("TEST", revisionB, Uint8Array.of(0x21, 0x22));

	assert.deepEqual(Array.from(store.readForRom("TEST", revisionA).data), [0x11, 0x12]);
	assert.deepEqual(Array.from(store.readForRom("TEST", revisionB).data), [0x21, 0x22]);
	assert.equal(store.list().length, 2);
	assert.equal(JSON.stringify(store.list().map(({ code, identity, legacy }) => ({
		code,
		identity,
		legacy
	}))), JSON.stringify([
		{ code: "TEST", identity: revisionA, legacy: false },
		{ code: "TEST", identity: revisionB, legacy: false }
	]));

	store.removeForRom("TEST", revisionA);
	assert.equal(store.readForRom("TEST", revisionA), null);
	assert.deepEqual(Array.from(store.readForRom("TEST", revisionB).data), [0x21, 0x22]);
});

test("stale tabs cannot replace a newer ROM battery save", () => {
	const storage = makeStorage();
	const firstTab = new context.GameBoyAdvanceSaveStore(storage, "com.endrift.gbajs");
	const secondTab = new context.GameBoyAdvanceSaveStore(storage, "com.endrift.gbajs");
	const identity = "gbajs2-v1:TEST:4:" + "e".repeat(64);
	const initial = Uint8Array.of(1, 2, 3);
	const staleTabSnapshot = Uint8Array.from(initial);
	const firstTabSnapshot = Uint8Array.from(initial);

	firstTab.writeForRom("TEST", identity, initial);
	firstTab.writeForRom("TEST", identity, Uint8Array.of(4, 5, 6), firstTabSnapshot);
	assert.throws(
		() => secondTab.writeForRom("TEST", identity, Uint8Array.of(7, 8, 9), staleTabSnapshot),
		(error) => error.code === "GBA_SAVE_CONFLICT"
	);
	assert.deepEqual(Array.from(secondTab.read("TEST", identity)), [4, 5, 6]);

	secondTab.writeForRom(
		"TEST",
		identity,
		Uint8Array.of(7, 8, 9),
		Uint8Array.of(4, 5, 6)
	);
	assert.deepEqual(Array.from(firstTab.read("TEST", identity)), [7, 8, 9]);
});

test("a tab that observed no save cannot overwrite a save created by another tab", () => {
	const storage = makeStorage();
	const firstTab = new context.GameBoyAdvanceSaveStore(storage, "com.endrift.gbajs");
	const secondTab = new context.GameBoyAdvanceSaveStore(storage, "com.endrift.gbajs");
	const identity = "gbajs2-v1:TEST:4:" + "f".repeat(64);

	firstTab.writeForRom("TEST", identity, Uint8Array.of(1), null);
	assert.throws(
		() => secondTab.writeForRom("TEST", identity, Uint8Array.of(2), null),
		(error) => error.code === "GBA_SAVE_CONFLICT"
	);
	assert.deepEqual(Array.from(secondTab.read("TEST", identity)), [1]);
});

test("legacy code-only saves migrate to the first matching ROM and remain as a backup", () => {
	const storage = makeStorage({ "com.endrift.gbajs.TEST": "AQID" });
	const store = new context.GameBoyAdvanceSaveStore(
		storage,
		"com.endrift.gbajs"
	);
	const revisionA = "gbajs2-v1:TEST:1024:" + "a".repeat(64);
	const revisionB = "gbajs2-v1:TEST:1024:" + "b".repeat(64);

	const legacy = store.readForRom("TEST", revisionA);
	assert.equal(legacy.legacy, false);
	assert.deepEqual(Array.from(legacy.data), [1, 2, 3]);
	assert.deepEqual(Array.from(store.read("TEST", revisionA)), [1, 2, 3]);
	store.writeForRom("TEST", revisionA, Uint8Array.of(4, 5, 6));
	assert.equal(store.readForRom("TEST", revisionB), null);
	assert.deepEqual(Array.from(store.read("TEST")), [1, 2, 3]);
});

test("ROM save identities must match the product code", () => {
	const store = new context.GameBoyAdvanceSaveStore(makeStorage());
	const identity = "gbajs2-v1:TEST:1024:" + "a".repeat(64);
	assert.throws(
		() => store.writeForRom("OTHR", identity, Uint8Array.of(1)),
		/does not match game code/
	);
});

test("battery save store reports unavailable browser storage", () => {
	const unavailable = vm.createContext({
		get localStorage() {
			throw new Error("access denied");
		}
	});
	vm.runInContext(
		fs.readFileSync(path.join(root, "js/save-store.js"), "utf8"),
		unavailable
	);
	assert.throws(
		() => new unavailable.GameBoyAdvanceSaveStore().list(),
		/Browser storage for battery saves is unavailable/
	);
});
