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
