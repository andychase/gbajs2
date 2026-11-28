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

test("battery save store rejects malformed data and oversized game codes", () => {
	const store = new context.GameBoyAdvanceSaveStore(
		makeStorage({ "com.endrift.gbajs.BAD": "broken" }),
		"com.endrift.gbajs"
	);
	assert.throws(() => store.read("BAD"), /damaged/);
	assert.throws(() => store.read("A".repeat(33)), /Invalid game save code/);
	assert.throws(() => store.remove("A".repeat(33)), /Invalid game save code/);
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
