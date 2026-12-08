const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(
	path.join(__dirname, "../resources/confirm-dialog.js"),
	"utf8"
);

function makeEventTarget(properties) {
	const listeners = new Map();
	return Object.assign({
		addEventListener(type, listener) {
			if (!listeners.has(type)) {
				listeners.set(type, new Set());
			}
			listeners.get(type).add(listener);
		},
		removeEventListener(type, listener) {
			const callbacks = listeners.get(type);
			if (callbacks) {
				callbacks.delete(listener);
			}
		},
		dispatch(type, event) {
			for (const listener of Array.from(listeners.get(type) || [])) {
				listener(event || {});
			}
		}
	}, properties);
}

function makeDialogContext() {
	const message = { textContent: "" };
	const confirmButton = makeEventTarget({
		textContent: "",
		focusCount: 0,
		focus() { ++this.focusCount; }
	});
	const cancelButton = makeEventTarget({ focusCount: 0, focus() { ++this.focusCount; } });
	const dialog = makeEventTarget({
		open: false,
		returnValue: "",
		showCount: 0,
		showModal() {
			this.open = true;
			++this.showCount;
		},
		close(value) {
			this.open = false;
			this.returnValue = value || "";
			this.dispatch("close");
		}
	});
	const elements = {
		"confirm-dialog": dialog,
		"confirm-dialog-message": message,
		"confirm-dialog-confirm": confirmButton,
		"confirm-dialog-cancel": cancelButton
	};
	const context = vm.createContext({
		window: { confirm() { throw new Error("Native confirmation should not be used"); } },
		document: { getElementById(id) { return elements[id] || null; } }
	});
	vm.runInContext(source, context);
	return { context, dialog, message, confirmButton, cancelButton };
}

test("confirmation uses the page dialog and resolves only after the user confirms", async () => {
	const ui = makeDialogContext();
	const result = ui.context.window.gbajs2Confirm("覆盖槽位 2？", "保存并覆盖");

	assert.equal(ui.dialog.open, true);
	assert.equal(ui.message.textContent, "覆盖槽位 2？");
	assert.equal(ui.confirmButton.textContent, "保存并覆盖");
	assert.equal(ui.cancelButton.focusCount, 1, "cancel is the safe initial focus");
	ui.confirmButton.dispatch("click");

	assert.equal(await result, true);
	assert.equal(ui.dialog.open, false);
});

test("closing the dialog with Escape resolves as a cancellation", async () => {
	const ui = makeDialogContext();
	const result = ui.context.window.gbajs2Confirm("删除此存档？", "删除存档");
	ui.dialog.dispatch("cancel");

	assert.equal(await result, false);
});

test("confirmation requests are queued and cannot overwrite an active message", async () => {
	const ui = makeDialogContext();
	const first = ui.context.window.gbajs2Confirm("第一个操作？", "继续");
	const second = ui.context.window.gbajs2Confirm("第二个操作？", "确认");

	assert.equal(ui.message.textContent, "第一个操作？");
	assert.equal(ui.dialog.showCount, 1);
	ui.confirmButton.dispatch("click");
	assert.equal(await first, true);
	await Promise.resolve();
	assert.equal(ui.message.textContent, "第二个操作？");
	assert.equal(ui.dialog.showCount, 2);
	ui.cancelButton.dispatch("click");
	assert.equal(await second, false);
});

test("unsupported dialog elements fall back to the browser confirmation", async () => {
	let prompt = "";
	const context = vm.createContext({
		window: {
			confirm(message) {
				prompt = message;
				return true;
			}
		},
		document: { getElementById() { return null; } }
	});
	vm.runInContext(source, context);

	assert.equal(await context.window.gbajs2Confirm("旧浏览器回退"), true);
	assert.equal(prompt, "旧浏览器回退");
});
