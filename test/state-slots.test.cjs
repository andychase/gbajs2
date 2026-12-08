const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const serializerSource = fs.readFileSync(path.join(root, "js/util.js"), "utf8");
const source = fs.readFileSync(path.join(root, "js/state-store.js"), "utf8");

function makeIndexedDB() {
	const databases = new Map();
	return {
		open(name) {
			const request = {};
			setTimeout(() => {
				let database = databases.get(name);
				const isNew = !database;
				if (isNew) {
					const stores = new Map();
					database = {
						objectStoreNames: {
							contains(storeName) {
								return stores.has(storeName);
							}
						},
						createObjectStore(storeName, options) {
							const records = new Map();
							stores.set(storeName, records);
							return { keyPath: options.keyPath };
						},
						transaction(storeName) {
							const records = stores.get(storeName);
							const transaction = {};
							transaction.objectStore = () => ({
								get(key) {
									return requestRecord(() => records.get(key));
								},
								put(record) {
									return requestRecord(() => {
										records.set(record.key, record);
										return record.key;
									});
								},
								delete(key) {
									return requestRecord(() => {
										records.delete(key);
										return undefined;
									});
								}
							});
							function requestRecord(action) {
								const recordRequest = {};
								setTimeout(() => {
									try {
										recordRequest.result = action();
										recordRequest.onsuccess && recordRequest.onsuccess();
										transaction.oncomplete && transaction.oncomplete();
									} catch (error) {
										recordRequest.error = error;
										recordRequest.onerror && recordRequest.onerror();
										transaction.onerror && transaction.onerror();
									}
								}, 0);
								return recordRequest;
							}
							return transaction;
						}
					};
					databases.set(name, database);
				}
				request.result = database;
				if (isNew && request.onupgradeneeded) {
					request.onupgradeneeded({ target: { result: database } });
				}
				request.onsuccess && request.onsuccess();
			}, 0);
			return request;
		}
	};
}

function makeHarness(indexedDB = makeIndexedDB()) {
	const context = vm.createContext({
		Blob,
		indexedDB,
		setTimeout,
		Math,
		Date
	});
	context.window = context;
	vm.runInContext(
		serializerSource +
		"\nglobalThis.SerializerForTest = Serializer;" +
		"\nglobalThis.PointerForTest = Pointer;" +
		source +
			"\nglobalThis.StateStoreForTest = GameBoyAdvanceStateStore;" +
			"\nglobalThis.StateSlotsForTest = GameBoyAdvanceStateSlots;",
		context
	);
	return {
		indexedDB,
		StateStore: context.StateStoreForTest,
		StateSlots: context.StateSlotsForTest,
		Serializer: context.SerializerForTest,
		Pointer: context.PointerForTest
	};
}

function makeBinarySerializer(Serializer, Pointer) {
	return {
		TYPE: Serializer.TYPE,
		prefix: Serializer.prefix.bind(Serializer),
		serialize: Serializer.serialize.bind(Serializer),
		deserialize(blob, callback) {
			blob.arrayBuffer().then(
				(buffer) => {
					try {
						callback(
							Serializer.deserealizeStream(
								new DataView(buffer),
								new Pointer()
							)
						);
					} catch (error) {
						callback(null, error);
					}
				},
				(error) => callback(null, error)
			);
		}
	};
}

function makeSerializer() {
	const savedBlobs = new Map();
	let nextId = 0;
	function clone(value) {
		if (value instanceof Blob) {
			return value;
		}
		if (value instanceof ArrayBuffer) {
			return value.slice(0);
		}
		if (ArrayBuffer.isView(value)) {
			return new value.constructor(value);
		}
		if (Array.isArray(value)) {
			return value.map(clone);
		}
		if (value && typeof value === "object") {
			const copy = {};
			for (const key of Object.keys(value)) {
				copy[key] = clone(value[key]);
			}
			return copy;
		}
		return value;
	}
	return {
		TYPE: "application/octet-stream",
		prefix(value) {
			const size = value.size || value.length || value.byteLength || 0;
			const prefix = Buffer.alloc(4);
			prefix.writeUInt32LE(size);
			return new Blob([prefix, value], { type: this.TYPE });
		},
		serialize(value) {
			const id = "state-blob-" + ++nextId;
			savedBlobs.set(id, clone(value));
			return new Blob([id], { type: this.TYPE });
		},
		deserialize(blob, callback) {
			blob.arrayBuffer().then((buffer) => {
				let bytes = new Uint8Array(buffer);
				if (
					bytes.byteLength >= 4 &&
					new DataView(buffer).getUint32(0, true) === bytes.byteLength - 4
				) {
					bytes = bytes.subarray(4);
				}
				const id = new TextDecoder().decode(bytes);
				if (!savedBlobs.has(id)) {
					callback(null, new Error("unknown test blob"));
					return;
				}
				callback(clone(savedBlobs.get(id)));
			}, callback.bind(null, null));
		}
	};
}

function makeGba(cart) {
	return {
		mmu: { cart },
		running: true,
		paused: false,
		counter: 42,
		defrostCount: 0,
		pauseCount: 0,
		runCount: 0,
		pause() {
			this.running = false;
			this.paused = true;
			this.pauseCount++;
		},
		runStable() {
			this.running = true;
			this.paused = false;
			this.runCount++;
		},
		freeze() {
			return { counter: this.counter };
		},
		defrost(state) {
			this.counter = state.counter;
			this.restoredState = state;
			this.defrostCount++;
			if (state.failAfterMutation) {
				throw new Error("invalid state body");
			}
		}
	};
}

function cart(code = "ABCD", contents = [1, 2, 3, 4]) {
	return {
		code,
		title: "Test Game",
		memory: Uint8Array.from(contents).buffer
	};
}

test("IndexedDB state storage opens, writes, reads, and removes records", async () => {
	const { StateStore } = makeHarness();
	const store = new StateStore();
	const record = { key: "rom::1", savedAt: 10, stateBlob: new Blob(["state"]) };

	await store.put(record);
	assert.equal(await store.get(record.key), record);
	await store.delete(record.key);
	assert.equal(await store.get(record.key), undefined);
});

test("state storage reports when IndexedDB is unavailable", async () => {
	const { StateStore } = makeHarness(null);
	await assert.rejects(
		new StateStore().get("rom::1"),
		/Browser storage for save states is unavailable/
	);
});

test("a late IndexedDB open closes its connection after a blocked upgrade", async () => {
	const { StateStore } = makeHarness();
	let request;
	let closed = 0;
	const store = new StateStore({
		open() {
			request = {};
			return request;
		}
	});
	const opening = store.open();
	request.onblocked();
	await assert.rejects(opening, /blocked by another tab/);

	request.result = { close() { ++closed; } };
	request.onsuccess();
	assert.equal(closed, 1);
});

test("IndexedDB connections close and reopen when another tab requests an upgrade", async () => {
	const { StateStore } = makeHarness();
	let request;
	let closed = 0;
	const store = new StateStore({
		open() {
			request = {};
			return request;
		}
	});
	const database = { close() { ++closed; } };
	const opening = store.open();
	request.result = database;
	request.onsuccess();
	assert.equal(await opening, database);

	database.onversionchange();
	assert.equal(closed, 1);
	assert.equal(store.databasePromise, null);
});

test("ROM identities include the full ROM content and cache repeated checks", async () => {
	const { StateSlots } = makeHarness();
	const first = cart("ABCD", [1, 2, 3, 4]);
	const second = cart("ABCD", [1, 2, 3, 5]);
	const firstId = await StateSlots.identifyRom(first);

	assert.notEqual(firstId, await StateSlots.identifyRom(second));
	assert.equal(firstId, await StateSlots.identifyRom(first));
});

test("save slots round-trip a paused snapshot and resume prior playback", async () => {
	const { StateSlots, StateStore } = makeHarness();
	const serializer = makeSerializer();
	const gba = makeGba(cart());
	const slots = new StateSlots(gba, serializer, new StateStore());

	await slots.save(3);
	assert.equal(gba.running, true);
	assert.equal(gba.runCount, 1);
	assert.equal((await slots.get(3)).slot, 3);

	gba.counter = 99;
	const loaded = await slots.load(3);
	assert.equal(loaded.slot, 3);
	assert.equal(gba.counter, 42);
	assert.equal(gba.defrostCount, 1);
	assert.equal(gba.running, true);
	assert.equal(gba.runCount, 2);
});

test("invalid state data rolls back partial changes and resumes prior playback", async () => {
	const { StateSlots, StateStore } = makeHarness();
	const serializer = makeSerializer();
	const store = new StateStore();
	const game = cart();
	const gba = makeGba(game);
	gba.counter = 77;
	const slots = new StateSlots(gba, serializer, store);
	const gameId = await StateSlots.identifyRom(game);
	await store.put({
		key: gameId + "::1",
		gameId,
		romTitle: game.title,
		slot: 1,
		savedAt: Date.now(),
		stateBlob: serializer.serialize({ counter: 12, failAfterMutation: true })
	});

	await assert.rejects(slots.load(1), /invalid state body/);

	assert.equal(gba.counter, 77);
	assert.equal(gba.defrostCount, 2, "failed restore is followed by rollback");
	assert.equal(gba.running, true, "the previous playback state resumes");
	assert.equal(gba.runCount, 1);
});

test("save slots pause and resume through the active debugger controller", async () => {
	const { StateSlots, StateStore } = makeHarness();
	const gba = makeGba(cart());
	const events = [];
	let debuggerRunning = true;
	const execution = {
		isRunning() {
			return debuggerRunning;
		},
		pause() {
			events.push("pause");
			debuggerRunning = false;
			gba.pause();
		},
		resume() {
			events.push("resume");
			debuggerRunning = true;
			gba.runStable();
		}
	};
	const slots = new StateSlots(
		gba,
		makeSerializer(),
		new StateStore(),
		execution
	);

	await slots.save(2);
	assert.deepEqual(events, ["pause", "resume"]);
	assert.equal(gba.running, true);

	await slots.load(2);
	assert.deepEqual(events, ["pause", "resume", "pause", "pause", "resume"]);
	assert.equal(gba.running, true);
});

test("state slots separate ROM revisions with identical game codes", async () => {
	const { StateSlots, StateStore } = makeHarness();
	const store = new StateStore();
	const serializer = makeSerializer();
	const original = makeGba(cart("ABCD", [1, 2, 3, 4]));
	const otherRevision = makeGba(cart("ABCD", [1, 2, 3, 5]));
	const firstSlots = new StateSlots(original, serializer, store);
	const secondSlots = new StateSlots(otherRevision, serializer, store);
	await firstSlots.save(1);

	await assert.rejects(secondSlots.load(1), /empty/);
	assert.equal(otherRevision.defrostCount, 0);
	assert.equal(otherRevision.running, true);
});

test("a failed battery save flush prevents a state slot from replacing live progress", async () => {
	const { StateSlots, StateStore } = makeHarness();
	const store = new StateStore();
	const serializer = makeSerializer();
	const gba = makeGba(cart());
	const slots = new StateSlots(gba, serializer, store);
	await slots.save(1);
	gba.counter = 99;
	const pause = gba.pause.bind(gba);
	let pauseCalls = 0;
	gba.pause = function () {
		++pauseCalls;
		pause();
		return false;
	};

	await assert.rejects(slots.load(1), /battery save could not be written/);
	assert.equal(pauseCalls, 1);
	assert.equal(gba.counter, 99);
	assert.equal(gba.defrostCount, 0);
	assert.equal(gba.running, true, "the game resumes with its unsaved live progress");
});

test("oversized state imports fail before pausing the current game", async () => {
	const { StateSlots, StateStore } = makeHarness(null);
	const serializer = makeSerializer();
	serializer.MAX_STATE_FILE_BYTES = 16 * 1024 * 1024;
	const gba = makeGba(cart());
	const slots = new StateSlots(gba, serializer, new StateStore());

	await assert.rejects(
		slots.import({ size: serializer.MAX_STATE_FILE_BYTES + 1 }, 1),
		/16 MiB safety limit/
	);
	assert.equal(gba.pauseCount, 0);
	assert.equal(gba.running, true);
});

test("imported state files validate the game and can restore without browser storage", async () => {
	const { StateSlots, StateStore } = makeHarness(null);
	const serializer = makeSerializer();
	const sourceGba = makeGba(cart("ABCD", [1, 2, 3, 4]));
	const sourceSlots = new StateSlots(sourceGba, serializer, new StateStore());
	const file = await sourceSlots.exportCurrent(2);
	const targetGba = makeGba(cart("ABCD", [1, 2, 3, 4]));
	targetGba.counter = 99;
	const targetSlots = new StateSlots(targetGba, serializer, new StateStore());
	const imported = await targetSlots.import(file, 7);

	assert.equal(targetGba.counter, 42);
	assert.equal(targetGba.defrostCount, 1);
	assert.equal(imported.slot, 7);
	assert.equal(imported.persisted, false);
	assert.equal(targetGba.running, true);

	const otherGba = makeGba(cart("ABCD", [1, 2, 3, 5]));
	const otherSlots = new StateSlots(otherGba, serializer, new StateStore());
	await assert.rejects(otherSlots.import(file, 1), /different game/);
	assert.equal(otherGba.defrostCount, 0);
});

test("a failed battery save flush prevents a state file from replacing live progress", async () => {
	const { StateSlots, StateStore } = makeHarness(null);
	const serializer = makeSerializer();
	const sourceSlots = new StateSlots(
		makeGba(cart()),
		serializer,
		new StateStore()
	);
	const file = await sourceSlots.exportCurrent(2);
	const gba = makeGba(cart());
	const slots = new StateSlots(gba, serializer, new StateStore());
	const pause = gba.pause.bind(gba);
	let pauseCalls = 0;
	gba.pause = function () {
		++pauseCalls;
		pause();
		return false;
	};

	await assert.rejects(slots.import(file, 7), /battery save could not be written/);
	assert.equal(pauseCalls, 1);
	assert.equal(gba.counter, 42);
	assert.equal(gba.defrostCount, 0);
	assert.equal(gba.running, true, "the game resumes with its unsaved live progress");
});

test("legacy array normalization preserves imported __proto__ as a data field", async () => {
	const { StateSlots, StateStore, Serializer, Pointer } = makeHarness(null);
	const serializer = makeBinarySerializer(Serializer, Pointer);
	const targetCart = cart("PROTO", [9, 8, 7, 6]);
	const gameId = await StateSlots.identifyRom(targetCart);
	const snapshot = Object.create(null);
	Object.defineProperty(snapshot, "__proto__", {
		configurable: true,
		enumerable: true,
		value: { polluted: true },
		writable: true
	});
	snapshot.cpu = { gprs: { 0: 7, 1: 9 } };
	const stateBlob = serializer.serialize(snapshot);
	const file = serializer.serialize({
		format: "gbajs2-state-slot",
		version: 2,
		gameId,
		romTitle: "Prototype regression",
		slot: 1,
		savedAt: 10,
		state: serializer.prefix(stateBlob)
	});
	const gba = makeGba(targetCart);
	const slots = new StateSlots(gba, serializer, new StateStore());

	await slots.import(file, 1);
	assert.equal(Object.getPrototypeOf(gba.restoredState).polluted, undefined);
	assert.equal(
		Object.prototype.hasOwnProperty.call(gba.restoredState, "__proto__"),
		true
	);
	assert.equal(
		Object.getOwnPropertyDescriptor(gba.restoredState, "__proto__").value.polluted,
		true
	);
	assert.equal(Object.prototype.polluted, undefined);
	assert.deepEqual(Array.from(gba.restoredState.cpu.gprs), [7, 9]);
});

test("version 1 state exports remain importable after the version 2 format update", async () => {
	const { StateSlots, StateStore } = makeHarness(null);
	const serializer = makeSerializer();
	const targetCart = cart("V1ST", [1, 3, 3, 7]);
	const gameId = await StateSlots.identifyRom(targetCart);
	const nestedState = serializer.serialize({ counter: 77 });
	const legacyFile = serializer.serialize({
		format: "gbajs2-state-slot",
		version: 1,
		gameId,
		romTitle: "Legacy export",
		slot: 1,
		savedAt: 10,
		state: serializer.prefix(nestedState)
	});
	const gba = makeGba(targetCart);
	const slots = new StateSlots(gba, serializer, new StateStore());

	const imported = await slots.import(legacyFile, 4);
	assert.equal(gba.counter, 77);
	assert.equal(imported.slot, 4);
});

test("legacy save-state structs restore known arrays and exported blobs keep their length prefix", async () => {
	const { StateSlots, StateStore } = makeHarness();
	const store = new StateStore();
	const serializer = makeSerializer();
	const sourceGba = makeGba(cart());
	sourceGba.freeze = () => ({
		counter: 42,
		cpu: {
			gprs: { 0: 7, 1: 9 },
			bankedRegisters: { 0: { 0: 11 }, 1: { 0: 13 } }
		},
		irq: { pendingHLEBIOSCalls: {} }
	});
	const sourceSlots = new StateSlots(sourceGba, serializer, store);
	await sourceSlots.save(1);
	const exported = await sourceSlots.export(1);
	const importedGba = makeGba(cart());
	const importedSlots = new StateSlots(importedGba, serializer, store);
	await importedSlots.import(exported, 2);

	assert.deepEqual(Array.from(importedGba.restoredState.cpu.gprs), [7, 9]);
	assert.deepEqual(
		Array.from(importedGba.restoredState.cpu.bankedRegisters, (registers) =>
			Array.from(registers)
		),
		[[11], [13]]
	);
	assert.deepEqual(Array.from(importedGba.restoredState.irq.pendingHLEBIOSCalls), []);
});

test("binary save-state export/import preserves nested blobs and arrays", async () => {
	const { StateSlots, StateStore, Serializer, Pointer } = makeHarness();
	const serializer = makeBinarySerializer(Serializer, Pointer);
	const store = new StateStore();
	const sourceGba = makeGba(cart());
	sourceGba.freeze = () => ({
		counter: 42,
		cpu: { gprs: [7, 9], bankedRegisters: [[11], []] },
		irq: { pendingHLEBIOSCalls: [] },
		mmu: { ram: serializer.prefix(Uint8Array.of(0xaa, 0x55).buffer) }
	});
	const sourceSlots = new StateSlots(sourceGba, serializer, store);
	const file = await sourceSlots.exportCurrent(1);
	const targetGba = makeGba(cart());
	const targetSlots = new StateSlots(targetGba, serializer, store);
	await targetSlots.import(file, 2);

	assert.deepEqual(Array.from(targetGba.restoredState.cpu.gprs), [7, 9]);
	assert.deepEqual(
		Array.from(targetGba.restoredState.cpu.bankedRegisters, (registers) =>
			Array.from(registers)
		),
		[[11], []]
	);
	assert.deepEqual(Array.from(targetGba.restoredState.irq.pendingHLEBIOSCalls), []);
	assert.deepEqual(
		Array.from(new Uint8Array(targetGba.restoredState.mmu.ram)),
		[0xaa, 0x55]
	);

	// Import also stores a new slot. Load that persisted slot to verify that
	// ArrayBuffer blobs survive the import → save → load path.
	targetGba.restoredState = null;
	await targetSlots.load(2);
	assert.deepEqual(
		Array.from(new Uint8Array(targetGba.restoredState.mmu.ram)),
		[0xaa, 0x55]
	);
});

test("a game change during async state loading cannot restore into the new cartridge", async () => {
	const { StateSlots, StateStore } = makeHarness();
	const serializer = makeSerializer();
	const gba = makeGba(cart("ABCD", [1, 2, 3, 4]));
	const slots = new StateSlots(gba, serializer, new StateStore());
	await slots.save(1);
	const pending = slots.load(1);
	const previousCart = gba.mmu.cart;
	 gba.mmu.cart = cart("WXYZ", [4, 3, 2, 1]);

	await assert.rejects(pending, /game changed/);
	assert.notEqual(gba.mmu.cart, previousCart);
	assert.equal(gba.defrostCount, 0);
});

test("state slot numbers stay within the nine supported slots", async () => {
	const { StateSlots, StateStore } = makeHarness();
	const slots = new StateSlots(makeGba(cart()), makeSerializer(), new StateStore());
	assert.throws(() => slots.save(0), /1 to 9/);
	assert.throws(() => slots.get(10), /1 to 9/);
	assert.throws(() => slots.load(0), /1 to 9/);
	assert.throws(() => slots.remove(10), /1 to 9/);
	assert.throws(() => slots.export(0), /1 to 9/);
	assert.throws(() => slots.exportCurrent(10), /1 to 9/);
	assert.throws(() => slots.import(new Blob(), 0), /1 to 9/);
});
