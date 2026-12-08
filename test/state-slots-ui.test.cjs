const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(
	path.join(root, "resources/state-slots-ui.js"),
	"utf8"
);

test("oversized state files get a clear localized import error", () => {
	const context = vm.createContext({ window: { addEventListener() {} } });
	vm.runInContext(source, context);

	assert.equal(
		context.stateSlotErrorMessage(
			new RangeError("Save-state file exceeds the 16 MiB safety limit")
		),
		"状态文件过大，未载入。请确认选择了有效的状态文件。"
	);
});

test("failed battery persistence explains that state restore was stopped", () => {
	const context = vm.createContext({ window: { addEventListener() {} } });
	vm.runInContext(source, context);

	assert.match(
		context.stateSlotErrorMessage(
			new Error("The current battery save could not be written; state was not restored")
		),
		/当前电池存档未能写入本机，状态未载入/
	);
});

test("debugger restores share the state-operation lock without owning the slot lock", () => {
	const controls = new Map();
	const context = vm.createContext({
		window: {
			addEventListener() {},
			gbajs2DebuggerStateRestoreInProgress: true
		},
		document: {
			getElementById(id) {
				if (!controls.has(id)) {
					controls.set(id, { disabled: false });
				}
				return controls.get(id);
			}
		},
		stateSlotBusy: false,
		stateSlotOperation: ""
	});
	vm.runInContext(source, context);

	context.setStateSlotBusy(false);
	assert.equal(context.stateSlotBusy, true);
	assert.equal(context.stateSlotOperation, "load");
	assert.equal(context.window.gbajs2StateSlotOperationBusy, false);
	assert.equal(context.window.gbajs2StateOperationBusy, true);
	assert.equal(context.window.gbajs2StateRestoreInProgress, true);
	assert.equal(controls.get("load-state-slot").disabled, true);

	context.setStateSlotBusy(true, "save");
	context.setStateSlotBusy(false);
	assert.equal(context.stateSlotBusy, true, "finishing a slot operation preserves the debugger lock");
	assert.equal(context.window.gbajs2StateSlotOperationBusy, false);

	context.window.gbajs2DebuggerStateRestoreInProgress = false;
	context.setStateSlotBusy(false);
	assert.equal(context.stateSlotBusy, false);
	assert.equal(context.window.gbajs2StateOperationBusy, false);
	assert.equal(context.window.gbajs2StateRestoreInProgress, false);
	assert.equal(controls.get("load-state-slot").disabled, false);
});

test("a stale slot read cannot replace the status for the newly selected slot", async () => {
	const pendingReads = {};
	const slotSelect = { value: "1" };
	const status = { textContent: "" };
	const context = vm.createContext({
		window: { addEventListener() {} },
		document: {
			getElementById(id) {
				return id === "state-slot-number" ? slotSelect : status;
			}
		},
		stateSlots: {
			get(slot) {
				return new Promise((resolve, reject) => {
					pendingReads[slot] = { resolve, reject };
				});
			}
		},
		gba: { hasRom() { return true; } }
	});
	vm.runInContext(source, context);

	const firstRead = context.refreshStateSlotStatus();
	assert.equal(status.textContent, "正在读取槽位 1…");
	slotSelect.value = "2";
	const secondRead = context.refreshStateSlotStatus();
	assert.equal(status.textContent, "正在读取槽位 2…");

	pendingReads[2].resolve({ savedAt: 1 });
	await secondRead;
	assert.match(status.textContent, /^槽位 2 · /);

	pendingReads[1].resolve({ savedAt: 1 });
	await firstRead;
	assert.match(status.textContent, /^槽位 2 · /);
});

test("an in-progress slot read cannot overwrite a newer operation message", async () => {
	let finishRead;
	const status = { textContent: "" };
	const context = vm.createContext({
		window: { addEventListener() {} },
		document: {
			getElementById(id) {
				return id === "state-slot-number" ? { value: "3" } : status;
			}
		},
		stateSlots: {
			get() {
				return new Promise((resolve) => {
					finishRead = resolve;
				});
			}
		},
		gba: { hasRom() { return true; } }
	});
	vm.runInContext(source, context);

	const read = context.refreshStateSlotStatus();
	context.stateSlotMessage("正在载入槽位 3…");
	finishRead({ savedAt: 1 });
	await read;
	assert.equal(status.textContent, "正在载入槽位 3…");
});

test("canceling a save over an occupied slot preserves the existing state", async () => {
	const status = { textContent: "" };
	const select = { value: "2" };
	const controls = new Map();
	let saves = 0;
	let confirmation = "";
	const existingRecord = { savedAt: 1000 };
	const context = vm.createContext({
		window: {
			addEventListener() {},
			gbajs2Confirm(message) {
				confirmation = message;
				return Promise.resolve(false);
			}
		},
		document: {
			getElementById(id) {
				if (id === "state-slot-number") {
					return select;
				}
			if (id === "state-slot-status") {
					return status;
				}
			if (!controls.has(id)) {
				controls.set(id, { disabled: false });
			}
			return controls.get(id);
			}
		},
		stateSlots: {
			get() { return Promise.resolve(existingRecord); },
			save() {
				++saves;
				return Promise.resolve({ savedAt: 2000 });
			}
		},
		stateSlotBusy: false,
		stateSlotOperation: "",
		gba: { hasRom() { return true; } }
	});
	vm.runInContext(source, context);

	await context.saveStateSlot();

	assert.match(confirmation, /槽位 2 已有状态存档/);
	assert.equal(saves, 0);
	assert.equal(status.textContent, "已取消，槽位 2 保持不变。");
	assert.equal(controls.get("save-state-slot").disabled, false);
});

test("saving to an empty slot does not ask for an overwrite confirmation", async () => {
	const status = { textContent: "" };
	const select = { value: "1" };
	const controls = new Map();
	let reads = 0;
	let saves = 0;
	const record = { savedAt: 3000 };
	const context = vm.createContext({
		window: {
			addEventListener() {},
			gbajs2Confirm() { throw new Error("Empty slots should not prompt"); }
		},
		document: {
			getElementById(id) {
				if (id === "state-slot-number") {
					return select;
				}
			if (id === "state-slot-status") {
					return status;
				}
			if (!controls.has(id)) {
					controls.set(id, { disabled: false });
				}
				return controls.get(id);
			}
		},
		stateSlots: {
			get() {
				++reads;
				return Promise.resolve(reads === 1 ? null : record);
			},
			save() {
				++saves;
				return Promise.resolve(record);
			}
		},
		stateSlotBusy: false,
		stateSlotOperation: "",
		gba: { hasRom() { return true; } }
	});
	vm.runInContext(source, context);

	await context.saveStateSlot();

	assert.equal(saves, 1);
	assert.equal(reads, 2);
	assert.match(status.textContent, /^槽位 1 · /);
});

test("saving to an occupied slot requires confirmation before replacing it", async () => {
	const status = { textContent: "" };
	const select = { value: "4" };
	const controls = new Map();
	const confirmations = [];
	let reads = 0;
	let saves = 0;
	const record = { savedAt: 2000 };
	const context = vm.createContext({
		window: {
			addEventListener() {},
			gbajs2Confirm(message) {
				confirmations.push(message);
				return Promise.resolve(true);
			}
		},
		document: {
			getElementById(id) {
				if (id === "state-slot-number") {
					return select;
				}
			if (id === "state-slot-status") {
					return status;
				}
			if (!controls.has(id)) {
				controls.set(id, { disabled: false });
			}
			return controls.get(id);
			}
		},
		stateSlots: {
			get() {
				++reads;
				return Promise.resolve(record);
			},
			save() {
				++saves;
				return Promise.resolve(record);
			}
		},
		stateSlotBusy: false,
		stateSlotOperation: "",
		gba: { hasRom() { return true; } }
	});
	vm.runInContext(source, context);

	await context.saveStateSlot();

	assert.equal(confirmations.length, 1);
	assert.match(confirmations[0], /保存会覆盖/);
	assert.equal(saves, 1);
	assert.equal(reads, 2, "the UI verifies the slot and refreshes its saved time");
	assert.match(status.textContent, /^槽位 4 · /);
	assert.equal(controls.get("save-state-slot").disabled, false);
});

test("canceling an imported state over an occupied slot does not import it", async () => {
	const status = { textContent: "" };
	const select = { value: "5" };
	const controls = new Map();
	let imports = 0;
	const context = vm.createContext({
		window: {
			addEventListener() {},
			gbajs2Confirm() { return Promise.resolve(false); }
		},
		document: {
			getElementById(id) {
				if (id === "state-slot-number") {
					return select;
				}
			if (id === "state-slot-status") {
					return status;
			}
			if (!controls.has(id)) {
				controls.set(id, { disabled: false });
			}
			return controls.get(id);
			}
		},
		stateSlots: {
			get() { return Promise.resolve({ savedAt: 1000 }); },
			import() {
				++imports;
				return Promise.resolve({ persisted: true });
			}
		},
		stateSlotBusy: false,
		stateSlotOperation: "",
		gba: { paused: false }
	});
	vm.runInContext(source, context);

	await context.importStateSlot({ name: "backup.gbsstate" });

	assert.equal(imports, 0);
	assert.equal(status.textContent, "已取消，槽位 5 保持不变。");
	assert.equal(controls.get("import-state-slot").disabled, false);
});

test("confirming an imported state applies it and updates the pause control", async () => {
	const status = { textContent: "" };
	const select = { value: "6" };
	const pause = { textContent: "继续" };
	const controls = new Map();
	let imports = 0;
	const context = vm.createContext({
		window: {
			addEventListener() {},
			gbajs2Confirm() { return Promise.resolve(true); }
		},
		document: {
			getElementById(id) {
				if (id === "state-slot-number") {
					return select;
				}
			if (id === "state-slot-status") {
					return status;
			}
			if (id === "pause") {
				return pause;
			}
			if (!controls.has(id)) {
				controls.set(id, { disabled: false });
			}
			return controls.get(id);
			}
		},
		stateSlots: {
			get() { return Promise.resolve({ savedAt: 1000 }); },
			import() {
				++imports;
				return Promise.resolve({ persisted: true });
			}
		},
		stateSlotBusy: false,
		stateSlotOperation: "",
		gba: { paused: false }
	});
	vm.runInContext(source, context);

	await context.importStateSlot({ name: "backup.gbsstate" });

	assert.equal(imports, 1);
	assert.equal(pause.textContent, "暂停");
	assert.equal(status.textContent, "状态文件已载入并保存到槽位 6。");
	assert.equal(controls.get("import-state-slot").disabled, false);
});

test("canceling a state restore while linked preserves the connection", async () => {
	const status = { textContent: "" };
	const pause = { textContent: "继续" };
	const controls = new Map();
	const confirmations = [];
	let loads = 0;
	const link = { disconnected: false };
	const context = vm.createContext({
		window: {
			addEventListener() {},
			gbajs2Confirm(message) {
				confirmations.push(message);
				return Promise.resolve(false);
			}
		},
		document: {
			getElementById(id) {
				if (id === "state-slot-number") {
					return { value: "3" };
				}
				if (id === "state-slot-status") {
					return status;
				}
				if (id === "pause") {
					return pause;
				}
				if (!controls.has(id)) {
					controls.set(id, { disabled: false });
				}
				return controls.get(id);
			}
		},
		stateSlots: {
			get() { return Promise.resolve({ savedAt: 1000 }); },
			load() {
				++loads;
				return Promise.resolve({ savedAt: 1000 });
			}
		},
		stateSlotBusy: false,
		stateSlotOperation: "",
		gba: { paused: false, sio: { linkLayer: link } }
	});
	vm.runInContext(source, context);

	await context.loadStateSlot();

	assert.equal(confirmations.length, 1);
	assert.match(confirmations[0], /断开本机多人连接/);
	assert.equal(loads, 0);
	assert.equal(link.disconnected, false);
	assert.match(status.textContent, /联机保持连接/);
	assert.equal(controls.get("load-state-slot").disabled, false);
});

test("confirming a linked state restore warns before loading the slot", async () => {
	const status = { textContent: "" };
	const pause = { textContent: "继续" };
	const confirmation = [];
	let loads = 0;
	const link = { disconnected: false };
	const gba = { paused: true, sio: { linkLayer: link } };
	const context = vm.createContext({
		window: {
			addEventListener() {},
			gbajs2Confirm(message) {
				confirmation.push(message);
				return Promise.resolve(true);
			}
		},
		document: {
			getElementById(id) {
				if (id === "state-slot-number") {
					return { value: "4" };
				}
			if (id === "state-slot-status") {
					return status;
				}
			if (id === "pause") {
					return pause;
				}
				return { disabled: false };
			}
		},
		stateSlots: {
			get() { return Promise.resolve({ savedAt: 1000 }); },
			load() {
				loads += 1;
				assert.equal(context.window.gbajs2StateRestoreInProgress, true);
				link.disconnected = true;
				gba.sio.linkLayer = null;
				return Promise.resolve({ savedAt: 1000 });
			}
		},
		stateSlotBusy: false,
		stateSlotOperation: "",
		gba
	});
	vm.runInContext(source, context);

	await context.loadStateSlot();

	assert.equal(confirmation.length, 1);
	assert.equal(loads, 1);
	assert.equal(context.window.gbajs2StateRestoreInProgress, false);
	assert.equal(pause.textContent, "继续");
	assert.equal(status.textContent, "槽位 4 已载入。");
});

test("canceling an imported state while linked leaves the selected slot unchanged", async () => {
	const status = { textContent: "" };
	let imports = 0;
	const link = { disconnected: false };
	const context = vm.createContext({
		window: {
			addEventListener() {},
			gbajs2Confirm() { return Promise.resolve(false); }
		},
		document: {
			getElementById(id) {
				if (id === "state-slot-number") {
					return { value: "2" };
				}
				if (id === "state-slot-status") {
					return status;
				}
				return { disabled: false };
			}
		},
		stateSlots: {
			get() { return Promise.resolve(null); },
			import() {
				++imports;
				return Promise.resolve({ persisted: true });
			}
		},
		stateSlotBusy: false,
		stateSlotOperation: "",
		gba: { paused: false, sio: { linkLayer: link } }
	});
	vm.runInContext(source, context);

	await context.importStateSlot({ name: "backup.gbsstate" });

	assert.equal(imports, 0);
	assert.equal(link.disconnected, false);
	assert.match(status.textContent, /联机保持连接/);
});

test("canceling slot deletion preserves the slot and reports the cancellation", async () => {
	const status = { textContent: "" };
	const controls = new Map();
	const confirmation = [];
	let removals = 0;
	const context = vm.createContext({
		window: {
			addEventListener() {},
			gbajs2Confirm(message, label) {
				confirmation.push({ message, label });
				return Promise.resolve(false);
			}
		},
		document: {
			getElementById(id) {
				if (id === "state-slot-number") {
					return { value: "1" };
				}
				if (id === "state-slot-status") {
					return status;
				}
				if (!controls.has(id)) {
					controls.set(id, { disabled: false });
				}
				return controls.get(id);
			}
		},
		stateSlots: {
			remove() {
				++removals;
				return Promise.resolve();
			}
		},
		stateSlotBusy: false,
		stateSlotOperation: ""
	});
	vm.runInContext(source, context);

	await context.deleteStateSlot();

	assert.deepEqual(confirmation, [{
		message: "删除槽位 1 的状态存档？",
		label: "清空槽位"
	}]);
	assert.equal(removals, 0);
	assert.equal(status.textContent, "已取消，槽位 1 保持不变。");
	assert.equal(context.stateSlotBusy, false);
	assert.equal(controls.get("delete-state-slot").disabled, false);
});

test("confirming slot deletion removes only the selected slot", async () => {
	const status = { textContent: "" };
	const select = { value: "8" };
	const removedSlots = [];
	const context = vm.createContext({
		window: {
			addEventListener() {},
			gbajs2Confirm() { return Promise.resolve(true); }
		},
		document: {
			getElementById(id) {
				if (id === "state-slot-number") {
					return select;
				}
				if (id === "state-slot-status") {
					return status;
				}
				return { disabled: false };
			}
		},
		stateSlots: {
			remove(slot) {
				removedSlots.push(slot);
				return Promise.resolve();
			}
		},
		stateSlotBusy: false,
		stateSlotOperation: ""
	});
	vm.runInContext(source, context);

	await context.deleteStateSlot();

	assert.deepEqual(removedSlots, [8]);
	assert.equal(status.textContent, "槽位 8 已清空。");
	assert.equal(context.stateSlotBusy, false);
});

test("a missing confirmation service cannot leave slot controls locked", async () => {
	const status = { textContent: "" };
	const controls = new Map();
	const context = vm.createContext({
		window: { addEventListener() {} },
		document: {
			getElementById(id) {
				if (id === "state-slot-number") {
					return { value: "1" };
				}
				if (id === "state-slot-status") {
					return status;
				}
				if (!controls.has(id)) {
					controls.set(id, { disabled: false });
				}
				return controls.get(id);
			}
		},
		stateSlots: { remove() { throw new Error("must not delete without confirmation"); } },
		stateSlotBusy: false,
		stateSlotOperation: ""
	});
	vm.runInContext(source, context);

	await context.deleteStateSlot();

	assert.equal(context.stateSlotBusy, false);
	assert.equal(controls.get("delete-state-slot").disabled, false);
	assert.match(status.textContent, /操作失败/);
});
