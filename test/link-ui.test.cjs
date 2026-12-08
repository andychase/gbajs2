const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(
	path.resolve(__dirname, "../resources/link-ui.js"),
	"utf8"
);

test("local link cannot reconnect while a save state is being restored", async () => {
	const elements = new Map();
	for (const id of [
		"local-link-status",
		"connect-local-link",
		"disconnect-local-link",
		"local-link-room",
		"local-link-player"
	]) {
		elements.set(id, { textContent: "", disabled: false, value: "room", focus() {}, select() {} });
	}
	let linkConstructions = 0;
	const window = {
		gbajs2StateRestoreInProgress: true,
		addEventListener() {},
		document: {
			getElementById(id) { return elements.get(id) || null; }
		},
		gba: { hasRom() { return true; } },
		GameBoyAdvanceLocalLink: function () { ++linkConstructions; }
	};
	window.window = window;
	vm.runInNewContext(source, window);

	assert.equal(await window.connectLocalLink(), null);
	assert.equal(linkConstructions, 0);
	assert.equal(
		elements.get("local-link-status").textContent,
		"状态恢复完成后再连接本机多人。"
	);
});
