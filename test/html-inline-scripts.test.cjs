const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");

for (const file of ["index.html", "debugger.html"]) {
	test(`${file} inline scripts parse before the page runs`, () => {
		const html = fs.readFileSync(path.join(root, file), "utf8");
		const scripts = html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi);
		let inlineScriptCount = 0;
		for (const match of scripts) {
			if (!match[1].trim()) {
				continue;
			}
			++inlineScriptCount;
			assert.doesNotThrow(
				() => new vm.Script(match[1], { filename: file }),
				`${file} contains invalid inline JavaScript`
			);
		}
		assert.ok(inlineScriptCount > 0, `${file} should contain its page logic`);
	});
}

test("main play controls follow debugger-owned visible stepping", () => {
	const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
	const controllerStart = html.indexOf("function stateSlotExecutionController()");
	const controllerEnd = html.indexOf("\n\n\t\t\twindow.onload = function", controllerStart);
	const pauseStart = html.indexOf("function togglePause()");
	const pauseEnd = html.indexOf("\n\t\t\tfunction screenshot()", pauseStart);
	assert.ok(controllerEnd > controllerStart, "execution controller should be bounded");
	assert.ok(pauseEnd > pauseStart, "pause handler should be bounded");

	const button = { textContent: "暂停" };
	let pauseCount = 0;
	let resumeCount = 0;
	const debuggerConsole = {
		stillRunning: true,
		pause() {
			++pauseCount;
			this.stillRunning = false;
		},
		run() {
			++resumeCount;
			this.stillRunning = true;
		}
	};
	const context = {
		debug: { gbaCon: debuggerConsole },
		gba: { paused: true, running: false },
		stateSlotBusy: false,
		stateSlotOperation: "",
		document: { getElementById(id) { return id === "pause" ? button : null; } }
	};
	vm.runInNewContext(html.slice(controllerStart, controllerEnd), context);
	vm.runInNewContext(html.slice(pauseStart, pauseEnd), context);

	assert.equal(context.stateSlotExecutionController().isRunning(), true);
	context.togglePause();
	assert.equal(pauseCount, 1, "the main button pauses an active debugger instruction loop");
	assert.equal(button.textContent, "继续");
	context.togglePause();
	assert.equal(resumeCount, 1, "the main button resumes a paused debugger");
	assert.equal(button.textContent, "暂停");
});

test("game panels leave the accessibility tree and tab order when hidden", () => {
	const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
	const styles = fs.readFileSync(path.join(root, "resources/main.css"), "utf8");
	assert.match(html, /id="console" class="console console-idle"/);
	assert.match(styles, /\.console\.console-idle\s*\{\s*width:\s*min\(100%,\s*520px\);\s*\}/);
	const start = html.indexOf("function fadeOut(");
	const end = html.indexOf("function readLocalFileBuffer(", start);
	assert.ok(end > start, "the panel transition helper should be bounded");
	const timers = [];
	function makeElement(hidden) {
		const attributes = Object.create(null);
		const listeners = Object.create(null);
		const classes = new Set();
		return {
			hidden,
			attributes,
			listeners,
			classList: {
				add(name) { classes.add(name); },
				remove(name) { classes.delete(name); },
				contains(name) { return classes.has(name); }
			},
			parentElement: { removeChild() {} },
			setAttribute(name, value) { attributes[name] = value; },
			removeAttribute(name) { delete attributes[name]; },
			addEventListener(name, callback) { listeners[name] = callback; },
			removeEventListener(name, callback) {
				if (listeners[name] === callback) {
					delete listeners[name];
				}
			}
		};
	}
	const preload = makeElement(false);
	const ingame = makeElement(true);
	const consolePanel = makeElement(false);
	consolePanel.classList.add("console-idle");
	Object.assign(ingame.attributes, { class: "hidden", inert: "", "aria-hidden": "true" });
	const context = {
		document: {
			getElementById(id) {
				return id === "preload" ? preload : id === "ingame" ? ingame : id === "console" ? consolePanel : null;
			}
		},
		setTimeout(callback, delay) {
			const timer = { callback, delay, canceled: false };
			timers.push(timer);
			return timer;
		},
		clearTimeout(timer) { timer.canceled = true; }
	};
	vm.runInNewContext(html.slice(start, end), context);

	context.fadeOut("preload", "ingame");
	assert.equal(consolePanel.classList.contains("console-idle"), false, "starting a game restores the full-size console");
	assert.equal(preload.attributes.inert, "");
	assert.equal(preload.attributes["aria-hidden"], "true");
	assert.equal(ingame.hidden, true, "the destination stays hidden during the fade");

	preload.listeners.transitionend({ target: {} });
	assert.equal(preload.hidden, false, "a child transition must not hide the whole panel");
	preload.listeners.transitionend({ target: preload });
	assert.equal(preload.hidden, true);
	assert.equal(preload.attributes.class, "dead");
	assert.equal(ingame.hidden, false);
	assert.equal(ingame.attributes.inert, "", "the destination stays inert until it is visible");
	timers.filter((timer) => !timer.canceled && timer.delay === 0).forEach((timer) => timer.callback());
	assert.equal(ingame.attributes.inert, undefined);
	assert.equal(ingame.attributes["aria-hidden"], undefined);

	context.fadeOut("ingame", null);
	const fallback = timers.find((timer) => !timer.canceled && timer.delay === 250);
	assert.ok(fallback, "a fallback should finish a transition without a browser event");
	fallback.callback();
	assert.equal(ingame.hidden, true);
	assert.equal(ingame.attributes.inert, "");
	context.fadeOut("ingame", "preload");
	assert.equal(consolePanel.classList.contains("console-idle"), true, "returning to game selection uses the compact console");
});

test("save confirmations use the accessible in-page dialog", () => {
	const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
	const confirmationScript = html.indexOf('src="resources/confirm-dialog.js"');
	const slotScript = html.indexOf('src="resources/state-slots-ui.js"');
	assert.ok(confirmationScript >= 0, "the confirmation service should load");
	assert.ok(slotScript > confirmationScript, "the service should load before save handlers");
	assert.match(html, /<dialog id="confirm-dialog"[^>]*aria-labelledby="confirm-dialog-title"/);
	assert.match(html, /id="confirm-dialog-cancel" type="button">取消/);
	assert.match(html, /id="confirm-dialog-confirm"[^>]*>继续/);
	assert.doesNotMatch(html, /window\.confirm\(/);
});

test("main page applies the software-renderer query before creating the emulator", () => {
	const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
	const rendererSetting = html.indexOf("window.GBA_FORCE_SOFTWARE_RENDERER");
	const emulatorCreation = html.indexOf("gba = new GameBoyAdvance()");
	const rendererScript = Array.from(
		html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)
	).find((match) => match[1].includes("GBA_FORCE_SOFTWARE_RENDERER"));
	assert.ok(rendererSetting >= 0, "page should expose the renderer comparison switch");
	assert.ok(emulatorCreation > rendererSetting, "renderer must be selected before core creation");
	assert.match(html, /get\('renderer'\) === 'software'/);
	assert.ok(rendererScript, "renderer configuration should be in an inline startup script");
	const pageContext = vm.createContext({
		window: {},
		location: { search: "?renderer=software" },
		URLSearchParams,
		document: { createElement() {}, head: { appendChild() {} } }
	});
	vm.runInContext(rendererScript[1], pageContext);
	assert.equal(pageContext.window.GBA_FORCE_SOFTWARE_RENDERER, true);
	pageContext.location.search = "?renderer=worker";
	vm.runInContext(rendererScript[1], pageContext);
	assert.equal(pageContext.window.GBA_FORCE_SOFTWARE_RENDERER, false);
});

test("gamepad dead zone control is labelled, adjustable, and saved by the keypad", () => {
	const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
	assert.match(html, /<label for="gamepad-deadzone"><span id="gamepad-deadzone-label">默认摇杆死区<\/span>/);
	assert.match(
		html,
		/<input id="gamepad-deadzone" type="range" min="0\.1" max="0\.5" step="0\.05" value="0\.25"[^>]*oninput="setGamepadAxisThreshold\(this\.value\)"/s
	);
	assert.match(html, /deadzoneValue\.textContent = Math\.round\(threshold \* 100\) \+ '%'/);
	assert.match(html, /deadzoneLabel\.textContent = selectedGamepad && hasStableSelectedProfile/);
	assert.match(
		fs.readFileSync(path.join(root, "js/keypad.js"), "utf8"),
		/gamepadAxisThreshold: this\.GAMEPAD_AXIS_THRESHOLD/
	);
	assert.match(
		fs.readFileSync(path.join(root, "js/keypad.js"), "utf8"),
		/gamepadAxisThresholds: gamepadAxisThresholds/
	);
});

test("portable gamepad profile import validates and confirms before applying", async () => {
	const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
	assert.match(html, /id="export-gamepad-profile"[^>]*>导出所选手柄配置/);
	assert.match(html, /id="import-gamepad-profile"[^>]*>导入手柄配置/);
	assert.match(html, /id="gamepad-profile-file" type="file" accept="\.gbapad\.json,application\/json"/);
	const start = html.indexOf("function downloadSelectedGamepadProfile()");
	const end = html.indexOf("function restoreDefaultMappings()", start);
	assert.ok(end > start, "the portable profile handlers should be bounded");
	const events = [];
	const keypad = {
		selectedGamepadProfileId: "id:target-pad",
		getGamepadByProfileId(id) { return id === "id:target-pad"; },
		decodeGamepadProfile(value) {
			events.push("decode:" + value);
			return { mappings: { A: { type: "button", index: 3 } }, axisThreshold: 0.35 };
		},
		applyGamepadProfile(profile, id) {
			events.push("apply:" + id + ":" + profile.axisThreshold);
			return true;
		}
	};
	const status = { textContent: "" };
	const context = {
		gba: { keypad },
		document: { getElementById(id) { return id === "gamepad-profile-status" ? status : null; } },
		setGamepadProfileStatus(message) { status.textContent = message; },
		window: {
			gbajs2Confirm(message, title) {
				events.push("confirm:" + title);
				assert.match(message, /替换当前选中手柄/);
				return Promise.resolve(true);
			}
		},
		setTimeout
	};
	vm.runInNewContext(html.slice(start, end), context);

	assert.equal(await context.restoreGamepadProfileFile({
		size: 10,
		text() { return Promise.resolve("portable-profile"); }
	}), true);
	assert.deepEqual(events, [
		"decode:portable-profile",
		"confirm:导入手柄配置",
		"apply:id:target-pad:0.35"
	]);
	assert.match(status.textContent, /已应用配置/);
});

test("portable gamepad profile import refuses to target a changed controller", async () => {
	const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
	const start = html.indexOf("function downloadSelectedGamepadProfile()");
	const end = html.indexOf("function restoreDefaultMappings()", start);
	assert.ok(end > start, "the portable profile handlers should be bounded");
	const events = [];
	const keypad = {
		selectedGamepadProfileId: "id:target-pad",
		getGamepadByProfileId() { return true; },
		decodeGamepadProfile() { events.push("decode"); return { mappings: {}, axisThreshold: 0.25 }; },
		applyGamepadProfile() { events.push("apply"); return true; }
	};
	const status = { textContent: "" };
	const context = {
		gba: { keypad },
		document: { getElementById(id) { return id === "gamepad-profile-status" ? status : null; } },
		window: {
			gbajs2Confirm() {
				keypad.selectedGamepadProfileId = "id:other-pad";
				return Promise.resolve(true);
			}
		},
		setTimeout
	};
	vm.runInNewContext(html.slice(start, end), context);

	assert.equal(await context.restoreGamepadProfileFile({
		size: 10,
		text() { return Promise.resolve("portable-profile"); }
	}), false);
	assert.deepEqual(events, ["decode"]);
	assert.match(status.textContent, /所选手柄已变化/);
});

test("resetting a gamepad profile confirms and changes only the selected controller", async () => {
	const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
	assert.match(html, /id="reset-gamepad-profile"[^>]*onclick="resetSelectedGamepadProfile\(\)"[^>]*>恢复所选手柄默认/);
	const start = html.indexOf("function resetSelectedGamepadProfile()");
	const end = html.indexOf("function restoreDefaultMappings()", start);
	assert.ok(end > start, "the selected-controller reset handler should be bounded");
	const events = [];
	const keypad = {
		selectedGamepadProfileId: "id:target-pad",
		getGamepadByProfileId(id) { return id === "id:target-pad"; },
		resetGamepadProfile(id) { events.push("reset:" + id); return true; }
	};
	const status = { textContent: "" };
	const context = {
		gba: { keypad },
		document: { getElementById(id) { return id === "gamepad-profile-status" ? status : null; } },
		setGamepadProfileStatus(message) { status.textContent = message; },
		window: {
			gbajs2Confirm(message, title) {
				events.push("confirm:" + title);
				assert.match(message, /键盘和其他手柄配置不变/);
				return Promise.resolve(true);
			}
		},
		setTimeout
	};
	vm.runInNewContext(html.slice(start, end), context);

	assert.equal(await context.resetSelectedGamepadProfile(), true);
	assert.deepEqual(events, ["confirm:恢复所选手柄", "reset:id:target-pad"]);
	assert.match(status.textContent, /已恢复所选手柄默认状态/);
});

test("gamepad profile reset cancellation or a changed selection leaves mappings untouched", async () => {
	const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
	const start = html.indexOf("function resetSelectedGamepadProfile()");
	const end = html.indexOf("function restoreDefaultMappings()", start);
	assert.ok(end > start, "the selected-controller reset handler should be bounded");
	for (const scenario of ["cancel", "changed"]) {
		const events = [];
		const keypad = {
			selectedGamepadProfileId: "id:target-pad",
			getGamepadByProfileId(id) { return id === "id:target-pad"; },
			resetGamepadProfile(id) { events.push("reset:" + id); return true; }
		};
		const status = { textContent: "" };
		const context = {
			gba: { keypad },
			document: { getElementById(id) { return id === "gamepad-profile-status" ? status : null; } },
			setGamepadProfileStatus(message) { status.textContent = message; },
			window: {
				gbajs2Confirm() {
					if (scenario === "changed") {
						keypad.selectedGamepadProfileId = "id:other-pad";
						return Promise.resolve(true);
					}
					return Promise.resolve(false);
				}
			},
			setTimeout
		};
		vm.runInNewContext(html.slice(start, end), context);

		assert.equal(await context.resetSelectedGamepadProfile(), false);
		assert.deepEqual(events, []);
		assert.match(status.textContent, scenario === "cancel" ? /已取消恢复/ : /所选手柄已变化/);
	}
});

test("input remapping stays available inside a collapsed settings disclosure", () => {
	const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
	assert.match(html, /<details id="input-settings-panel">\s*<summary>[\s\S]*?按键设置[\s\S]*?<\/summary>/);
	assert.match(html, /id="input-settings-panel"[\s\S]*?id="gamepad-connection-status"/);
	assert.match(html, /id="input-settings-panel"[\s\S]*?id="gamepad-binding-A"/);
	assert.match(html, /id="input-settings-panel"[\s\S]*?id="gamepad-deadzone"/);
	assert.match(html, /id="gamepad-device-select" onchange="selectGamepadProfile\(this\.value\)"/);
	assert.doesNotMatch(html.match(/<details id="input-settings-panel"([^>]*)>/)[1], /\bopen\b/);
});

test("paused gamepad remapping polls at a bounded rate and stops after capture", () => {
	const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
	const start = html.indexOf("function beginGamepadRemap(keyId) {");
	const end = html.indexOf("\n\t\t\tfunction setGamepadAxisThreshold", start);
	assert.ok(end > start, "gamepad remapping helper should be bounded");
	let pollCount = 0;
	let scheduled;
	const keypad = {
		remappingGamepadId: "",
		initGamepadRemap(keyId) {
			this.remappingGamepadId = keyId;
			return true;
		},
		pollGamepads() { ++pollCount; }
	};
	const context = {
		gba: { keypad },
		window: {
			setTimeout(callback, delay) {
				scheduled = { callback, delay };
				return scheduled;
			}
		}
	};
	vm.runInNewContext(html.slice(start, end), context);

	context.beginGamepadRemap("A");
	assert.equal(pollCount, 1, "capture starts immediately");
	assert.equal(scheduled.delay, 50, "paused capture does not poll every animation frame");
	scheduled.callback();
	assert.equal(pollCount, 2);
	assert.equal(scheduled.delay, 50);
	keypad.remappingGamepadId = "";
	scheduled.callback();
	assert.equal(pollCount, 2, "the pending poll exits after mapping completes");
});

test("mixed standard and unknown gamepads show unmapped bindings", () => {
	const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
	const start = html.indexOf("function renderInputMappings() {");
	const end = html.indexOf("\n\t\t\tfunction renderGamepadStatus", start);
	assert.ok(end > start, "input mapping renderer should be bounded");
	const ids = ["UP", "DOWN", "LEFT", "RIGHT", "A", "B", "L", "R", "START", "SELECT"];
	const elements = Object.create(null);
	for (const id of ids) {
		for (const prefix of ["keyboard-binding-", "gamepad-binding-"]) {
			elements[prefix + id] = {
				textContent: "",
				setAttribute() {}
			};
		}
	}
	elements["gamepad-deadzone"] = { value: "" };
	elements["gamepad-deadzone-value"] = { textContent: "" };
	elements["mapping-status"] = { textContent: "" };
	const keypad = {
		gamepads: [
			{ connected: true, mapping: "standard", index: 0 },
			{ connected: true, mapping: "", index: 1 }
		],
		selectedGamepadProfileId: "index:1",
		remappingKeyId: "",
		remappingGamepadId: "",
		gamepadManualMappings: {},
		gamepadMappings: Object.fromEntries(ids.map((id) => [
			id,
			{ type: "button", index: 0 }
		])),
		GAMEPAD_AXIS_THRESHOLD: 0.25,
		getGamepadAxisThresholdForProfile(profileId) { return profileId === "index:1" ? 0.4 : this.GAMEPAD_AXIS_THRESHOLD; },
		getKeycode() { return 90; },
		getGamepadProfileId(gamepad) { return "index:" + gamepad.index; },
		getGamepadByProfileId(profileId) {
			return this.gamepads.find((gamepad) => this.getGamepadProfileId(gamepad) === profileId);
		},
		hasGamepadProfileMapping() { return false; },
		getGamepadMappingForProfile(profileId, keyId) {
			return this.gamepadMappings[keyId];
		}
	};
	const context = {
		gba: { keypad },
		document: { getElementById(id) { return elements[id]; } },
		keyboardMappingLabel() { return "Z"; },
		gamepadMappingLabel() { return "映射按键"; }
	};
	vm.runInNewContext(
		html.slice(start, end) + "\nrenderInputMappings();",
		context
	);
	assert.equal(elements["gamepad-binding-A"].textContent, "未映射");
	assert.equal(elements["gamepad-deadzone"].value, "0.25");
	assert.equal(elements["gamepad-deadzone-value"].textContent, "25%");
});

test("controller selector lists connected pads as text and reflects the selected profile", () => {
	const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
	const start = html.indexOf("function renderInputMappings() {");
	const end = html.indexOf("\n\t\t\tfunction renderGamepadStatus", start);
	assert.ok(end > start, "input mapping renderer should be bounded");
	const ids = ["UP", "DOWN", "LEFT", "RIGHT", "A", "B", "L", "R", "START", "SELECT"];
	const elements = Object.create(null);
	for (const id of ids) {
		for (const prefix of ["keyboard-binding-", "gamepad-binding-"]) {
			elements[prefix + id] = { textContent: "", setAttribute() {} };
		}
	}
	elements["gamepad-deadzone"] = { value: "" };
	elements["gamepad-deadzone-value"] = { textContent: "" };
	elements["mapping-status"] = { textContent: "" };
	elements["export-gamepad-profile"] = { disabled: true };
	elements["import-gamepad-profile"] = { disabled: true };
	const deviceSelect = {
		children: [],
		value: "",
		disabled: true,
		get firstChild() { return this.children[0] || null; },
		appendChild(option) { this.children.push(option); },
		removeChild(option) { this.children.splice(this.children.indexOf(option), 1); }
	};
	const keypad = {
		gamepads: [
			{ id: "<img src=x>", index: 0, connected: true, mapping: "standard" },
			{ id: "custom-pad", index: 1, connected: true, mapping: "" }
		],
		selectedGamepadProfileId: "id:custom-pad",
		remappingGamepadId: "",
		remappingKeyId: "",
		gamepadManualMappings: {},
		gamepadMappings: Object.fromEntries(ids.map((id) => [id, { type: "button", index: 0 }])),
		GAMEPAD_AXIS_THRESHOLD: 0.25,
		getGamepadAxisThresholdForProfile(profileId) { return profileId === "id:custom-pad" ? 0.35 : this.GAMEPAD_AXIS_THRESHOLD; },
		getKeycode() { return 90; },
		getGamepadProfileId(gamepad) { return "id:" + gamepad.id; },
		getGamepadByProfileId(profileId) {
			return this.gamepads.find((gamepad) => this.getGamepadProfileId(gamepad) === profileId);
		},
		hasGamepadProfileMapping() { return false; },
		getGamepadMappingForProfile(profileId, keyId) { return this.gamepadMappings[keyId]; }
	};
	const context = {
		gba: { keypad },
		document: {
			getElementById(id) {
				return id === "gamepad-device-select" ? deviceSelect : elements[id];
			},
			createElement(tagName) { return { tagName, value: "", textContent: "" }; }
		},
		keyboardMappingLabel() { return "Z"; },
		gamepadMappingLabel() { return "映射按键"; }
	};
	vm.runInNewContext(html.slice(start, end) + "\nrenderInputMappings();", context);

	assert.equal(deviceSelect.children.length, 2);
	assert.equal(deviceSelect.value, "id:custom-pad");
	assert.equal(elements["gamepad-deadzone"].value, "0.35");
	assert.equal(deviceSelect.disabled, false);
	assert.match(deviceSelect.children[0].textContent, /<img src=x>/);
	assert.equal(deviceSelect.children[0].innerHTML, undefined);
	assert.equal(elements["gamepad-binding-A"].textContent, "未映射");
	assert.equal(elements["export-gamepad-profile"].disabled, false);
	assert.equal(elements["import-gamepad-profile"].disabled, false);

	keypad.gamepads = [];
	keypad.selectedGamepadProfileId = "";
	vm.runInNewContext(html.slice(start, end) + "\nrenderInputMappings();", context);
	assert.equal(elements["export-gamepad-profile"].disabled, true);
	assert.equal(elements["import-gamepad-profile"].disabled, true);
});

test("sound toggle uses the optional-audio guard instead of dereferencing a missing context", () => {
	const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
	assert.match(html, /onchange="setSoundEnabled\(this\.checked\)"/);
	assert.match(html, /function setSoundEnabled\(enabled\)[\s\S]*gba\.audio\.setEnabled\(enabled\)/);
	assert.doesNotMatch(html, /gba\.audio\.context\.state/);
});

test("screenshot downloads a PNG without opening a popup and reports failures", () => {
	const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
	const start = html.indexOf("function screenshot() {");
	const end = html.indexOf("function lcdFade(", start);
	assert.ok(end > start, "the screenshot handler should be bounded");
	const events = [];
	const status = { hidden: true, textContent: "" };
	let shouldFail = false;
	const canvas = {
		toDataURL(type) {
			assert.equal(type, "image/png");
			if (shouldFail) {
				throw new Error("canvas export failed");
			}
			return "data:image/png;base64,AA==";
		}
	};
	const anchor = {
		style: {},
		click() { events.push("click"); }
	};
	const parent = {
		appendChild(node) { events.push("append"); assert.equal(node, anchor); },
		removeChild(node) { events.push("remove"); assert.equal(node, anchor); }
	};
	const context = {
		gba: { indirectCanvas: canvas },
		document: {
			body: parent,
			getElementById(id) { return id === "screenshot-status" ? status : null; },
			createElement(tag) { assert.equal(tag, "a"); return anchor; }
		}
	};
	vm.runInNewContext(html.slice(start, end), context);

	assert.equal(context.screenshot(), true);
	assert.equal(anchor.href, "data:image/png;base64,AA==");
	assert.equal(anchor.download, "gbajs2-screenshot.png");
	assert.deepEqual(events, ["append", "click", "remove"]);
	assert.equal(status.hidden, false);
	assert.match(status.textContent, /开始下载 PNG/);

	shouldFail = true;
	assert.equal(context.screenshot(), false);
	assert.equal(status.hidden, false);
	assert.match(status.textContent, /无法导出截图/);
});

test("oversized GBA ROMs show a clear message before the file is read", () => {
	const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
	assert.match(html, /error\.code === 'GBA_ROM_TOO_LARGE'/);
	assert.match(html, /超过 GBA 卡带的 32 MiB 容量上限，未读取/);
});

test("in-game battery save imports commit through the pending-save state machine", () => {
	const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
	const pendingStart = html.indexOf("function uploadSavedataPending(");
	const currentStart = html.indexOf("function uploadSavedataCurrent(");
	const end = html.indexOf("function setSavedataStatus(", currentStart);
	assert.notEqual(pendingStart, -1, "the pre-game import handler should exist");
	assert.ok(currentStart > pendingStart, "the current-game import handler should exist");
	assert.ok(end > currentStart, "the current-game import handler should be bounded");
	const pendingHandler = html.slice(pendingStart, currentStart);
	const currentHandler = html.slice(currentStart, end);
	assert.match(pendingHandler, /gba\.flushPendingSavedata\(\)/);
	assert.match(currentHandler, /gba\.flushPendingSavedata\(\)/);
	assert.doesNotMatch(currentHandler, /gba\.storeSavedata\(\)/);
	assert.match(html, /本机存档写入失败\|存档已载入，但本机自动保存失败\|无法切换游戏/);
	assert.match(html, /这份存档已在另一个标签页更新/);
});

test("canceling an in-game battery save import leaves the current save untouched", async () => {
	const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
	const start = html.indexOf("function uploadSavedataCurrent(");
	const end = html.indexOf("function setSavedataStatus(", start);
	assert.ok(end > start, "the current save import handler should be bounded");
	const status = [];
	let reads = 0;
	let confirmationMessage = "";
	const fileInput = { value: "old file" };
	const context = {
		window: {
			gbajs2Confirm(message, label) {
				confirmationMessage = message + " " + label;
				return Promise.resolve(false);
			}
		},
		document: {
			getElementById(id) { return id === "saveloader-ingame" ? fileInput : null; }
		},
		gba: {
			hasRom() { return true; },
			loadSavedataFromFile() { ++reads; return Promise.resolve(true); }
		},
		stateSlotBusy: false,
		setSavedataStatus(message) { status.push(message); }
	};
	vm.runInNewContext(html.slice(start, end), context);

	assert.equal(await context.uploadSavedataCurrent({ name: "backup.sav" }), false);
	assert.equal(fileInput.value, "", "the file picker can select the same file again");
	assert.equal(reads, 0);
	assert.match(confirmationMessage, /导入并覆盖/);
	assert.equal(status.at(-1), "已取消导入；当前游戏存档未更改。");
});

test("pre-game save imports persist after the selected file is applied", async () => {
	const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
	const start = html.indexOf("function uploadSavedataPending(");
	const end = html.indexOf("function uploadSavedataCurrent(", start);
	const helperStart = html.indexOf("function savedataImportFailureMessage(");
	const helperEnd = html.indexOf("function setIodineSaveStatus(", helperStart);
	assert.ok(end > start, "the pre-game import handler should be bounded");
	assert.ok(helperEnd > helperStart, "the import size helper should be bounded");
	const events = [];
	const loader = { value: "selected.sav" };
	let shouldPersist = true;
	let shouldLoad = true;
	let loadError = new Error(
		"Savedata is too small for this cartridge's 32768 byte save memory"
	);
	const context = {
		document: {
			getElementById(id) {
				assert.equal(id, "saveloader");
				return loader;
			}
		},
		gba: {
			loadSavedataFromFile(file, onFailure) {
				events.push("load:" + file.name);
				if (!shouldLoad && onFailure) {
					onFailure(loadError);
				}
				return Promise.resolve(shouldLoad);
			},
			flushPendingSavedata() {
				events.push("persist");
				return shouldPersist;
			},
			getSavedataView() {
				return { byteLength: 512 };
			}
		},
		runCommands: [],
		setSavedataStatus(message) {
			events.push("status:" + message);
		}
	};
	vm.runInNewContext(
		html.slice(start, end) + html.slice(helperStart, helperEnd),
		context
	);

	context.uploadSavedataPending({ name: "backup.sav", size: 1024 });
	assert.equal(loader.value, "");
	assert.equal(await context.runCommands[0](), true);
	assert.deepEqual(events, [
		"status:存档已选中，选择游戏后会自动导入。",
		"status:正在导入存档…",
		"load:backup.sav",
		"persist",
		"status:存档已导入并保存到本机。（文件 1024 字节，当前游戏存档容量为 512 字节；多余部分未导入，原始文件未修改。）"
	]);

	events.length = 0;
	shouldPersist = false;
	context.uploadSavedataPending({ name: "backup.sav", size: 1024 });
	assert.equal(await context.runCommands[1](), true);
	assert.deepEqual(events.slice(-3), [
		"load:backup.sav",
		"persist",
		"status:存档已载入，但本机自动保存失败；请导出 .sav 备份。（文件 1024 字节，当前游戏存档容量为 512 字节；多余部分未导入，原始文件未修改。）"
	]);

	events.length = 0;
	shouldLoad = false;
	context.uploadSavedataPending({ name: "invalid.sav", size: 1024 });
	assert.equal(await context.runCommands[2](), false);
	assert.deepEqual(events.slice(-2), [
		"load:invalid.sav",
		"status:存档文件太小：当前游戏需要 32768 字节，所选文件为 1024 字节。原存档未更改。"
	]);
});

test("save import failures explain common causes without exposing internal errors", () => {
	const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
	const start = html.indexOf("function savedataImportFailureMessage(");
	const end = html.indexOf("function setIodineSaveStatus(", start);
	assert.ok(end > start, "the save import failure helper should be bounded");
	const context = vm.createContext({});
	vm.runInContext(html.slice(start, end), context);

	assert.equal(
		context.savedataImportFailureMessage(
			{ size: 256 },
			new Error("Savedata is too small for this cartridge's 8192 byte save memory")
		),
		"存档文件太小：当前游戏需要 8192 字节，所选文件为 256 字节。原存档未更改。"
	);
	assert.equal(
		context.savedataImportFailureMessage({}, new Error("Could not read savedata file")),
		"无法读取存档文件，请检查文件后重试；原存档未更改。"
	);
	assert.equal(
		context.savedataImportFailureMessage({}, new Error("the cartridge changed while reading")),
		"载入游戏已切换，未导入此存档；原存档未更改。"
	);
	assert.equal(
		context.savedataImportFailureMessage({}, new Error("internal detail")),
		"存档导入失败，请检查游戏与存档文件；原存档未更改。"
	);
});

test("deleting the active game's battery save warns before clearing live data", async () => {
	const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
	const start = html.indexOf("function removeBatterySave(");
	const end = html.indexOf("function refreshBatterySaveList(", start);
	assert.ok(end > start, "the battery save removal handler should be bounded");
	const events = [];
	let confirmationMessage = "";
	let allowDelete = false;
	const identity = "gbajs2-v1:TEST:4:" + "a".repeat(64);
	const save = {
		buffer: Uint8Array.of(1, 2, 3, 4).buffer,
		writePending: true,
		replaceData(data) {
			this.buffer = data;
			events.push("replace-data");
		}
	};
	const context = {
		batterySaveStore: {
			remove(code, romIdentity) {
				events.push("remove:" + code + ":" + romIdentity);
			}
		},
		stateSlotBusy: false,
		gba: {
			mmu: {
				cart: { code: "TEST" },
				save,
				flushSave() { events.push("flush"); }
			},
			saveRomIdentity: identity,
			savedataSource: "rom",
			seenSave: true
		},
		window: {
			gbajs2Confirm(message) {
				confirmationMessage = message;
				return Promise.resolve(allowDelete);
			}
		},
		stateSlotExecutionController() {
			return { isRunning() { return false; } };
		},
		setSavedataStatus() {},
		setBatterySaveStatus(message) { events.push("status:" + message); },
		refreshBatterySaveList() { events.push("refresh"); }
	};
	vm.runInNewContext(html.slice(start, end), context);

	assert.equal(await context.removeBatterySave("TEST", identity), false);
	assert.match(confirmationMessage, /当前游戏中的电池存档数据也会被清空/);
	assert.deepEqual(events, ["status:已取消删除；本机电池存档未更改。"]);
	assert.deepEqual(Array.from(new Uint8Array(save.buffer)), [1, 2, 3, 4]);

	allowDelete = true;
	events.length = 0;
	assert.equal(await context.removeBatterySave("TEST", identity), true);
	assert.deepEqual(events.slice(0, 3), [
		"remove:TEST:" + identity,
		"replace-data",
		"flush"
	]);
	assert.deepEqual(Array.from(new Uint8Array(save.buffer)), [255, 255, 255, 255]);
	assert.equal(save.writePending, false);
	assert.equal(context.gba.seenSave, false);
	assert.equal(context.gba.saveStorageBaseline, null);
	assert.equal(context.gba.hasSaveStorageBaseline, true);
});

test("deleting an unreadable active save releases the overwrite protection", async () => {
	const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
	const start = html.indexOf("function removeBatterySave(");
	const end = html.indexOf("function refreshBatterySaveList(", start);
	assert.ok(end > start, "the battery save removal handler should be bounded");
	const events = [];
	const identity = "gbajs2-v1:TEST:4:" + "b".repeat(64);
	const failure = {
		code: "TEST",
		identity,
		legacy: false,
		unknown: false,
		message: "Stored battery save is damaged"
	};
	const gba = {
		mmu: {
			cart: { code: "TEST" },
			save: {
				buffer: Uint8Array.of(7, 8, 9, 10).buffer,
				writePending: true,
				replaceData(data) { this.buffer = data; }
			},
			flushSave() { events.push("flush"); }
		},
		savedataRestoreFailure: failure,
		clearSavedataRestoreFailure() {
			this.savedataRestoreFailure = null;
			events.push("clear-protection");
		},
		seenSave: true
	};
	const context = {
		batterySaveStore: { remove(code, romIdentity) { events.push(`remove:${code}:${romIdentity}`); } },
		stateSlotBusy: false,
		gba,
		window: { gbajs2Confirm() { return Promise.resolve(true); } },
		stateSlotExecutionController() { return { isRunning() { return false; } }; },
		setSavedataStatus(message) { events.push("save-status:" + message); },
		setBatterySaveStatus(message) { events.push("status:" + message); },
		refreshBatterySaveList() { events.push("refresh"); }
	};
	vm.runInNewContext(html.slice(start, end), context);

	assert.equal(await context.removeBatterySave("TEST", identity), true);
	assert.deepEqual(events.slice(0, 4), [
		"remove:TEST:" + identity,
		"clear-protection",
		"save-status:",
		"flush"
	]);
	assert.equal(gba.savedataRestoreFailure, null);
	assert.equal(gba.seenSave, false);
});

test("battery-save restore warnings explain storage and ROM identity failures", () => {
	const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
	const start = html.indexOf("function savedataRestoreFailureMessage()");
	const end = html.indexOf("function savedataImportFailureMessage(", start);
	assert.ok(end > start, "the restore warning helper should be bounded");
	const context = vm.createContext({
		gba: {
			savedataRestoreFailure: { unknown: true, reason: "storage" }
		}
	});
	vm.runInContext(html.slice(start, end), context);
	assert.match(context.savedataRestoreFailureMessage(), /浏览器本机存储当前不可用/);

	context.gba.savedataRestoreFailure = { unknown: true, reason: "unknown" };
	assert.match(context.savedataRestoreFailureMessage(), /无法安全定位/);

	context.gba.savedataRestoreFailure = { unknown: false, reason: "unreadable" };
	assert.match(context.savedataRestoreFailureMessage(), /展开“本机电池存档”处理损坏记录/);
});

test("battery-save backup recovery refuses a game loaded while confirmation is open", async () => {
	const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
	assert.match(html, /导出全部存档备份/);
	assert.match(html, /恢复存档备份/);
	assert.match(html, /id="battery-save-backup-file" type="file"/);
	const start = html.indexOf("function readBackupFileText(");
	const end = html.indexOf("function removeBatterySave(", start);
	assert.ok(end > start, "the battery-save backup handlers should be bounded");
	const events = [];
	const gba = { loaded: false, hasRom() { return this.loaded; } };
	const context = {
		batterySaveStore: {
			decodeBackup() { return [{ code: "TEST" }]; },
			restoreBackup() { events.push("restore"); return { restored: 1, unchanged: 0, skipped: 0 }; }
		},
		stateSlotBusy: false,
		gbajs2StateRestoreInProgress: false,
		gba,
		window: {
			gbajs2Confirm() {
				gba.loaded = true;
				return Promise.resolve(true);
			}
		},
		setBatterySaveStatus(message) { events.push("status:" + message); },
		refreshBatterySaveList() { events.push("refresh"); }
	};
	vm.runInNewContext(html.slice(start, end), context);

	const restored = await context.restoreBatterySaveBackup({
		size: 6,
		text() { return Promise.resolve("backup"); }
	});
	assert.equal(restored, false);
	assert.equal(events.some((event) => event === "restore"), false);
	assert.match(events.join("\n"), /请先退出当前游戏/);
});

test("battery-save backup recovery restores only after the user confirms", async () => {
	const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
	const start = html.indexOf("function readBackupFileText(");
	const end = html.indexOf("function removeBatterySave(", start);
	assert.ok(end > start, "the battery-save backup handlers should be bounded");
	const events = [];
	const context = {
		batterySaveStore: {
			decodeBackup() { events.push("validate"); return [{ code: "TEST" }]; },
			restoreBackup() {
				events.push("restore");
				return { restored: 1, unchanged: 1, skipped: 0 };
			}
		},
		stateSlotBusy: false,
		gbajs2StateRestoreInProgress: false,
		gba: { hasRom() { return false; } },
		window: { gbajs2Confirm() { events.push("confirm"); return Promise.resolve(true); } },
		setBatterySaveStatus(message) { events.push("status:" + message); },
		refreshBatterySaveList() { events.push("refresh"); }
	};
	vm.runInNewContext(html.slice(start, end), context);

	assert.equal(await context.restoreBatterySaveBackup({
		size: 6,
		text() { return Promise.resolve("backup"); }
	}), true);
	assert.deepEqual(events.slice(0, 3), ["validate", "confirm", "restore"]);
	assert.equal(events.at(-1), "refresh");
	assert.match(events.find((event) => event.startsWith("status:")), /已恢复 1 份/);
});

test("current-game save export reports whether a browser download was started", () => {
	const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
	const start = html.indexOf("function downloadCurrentSavedata(");
	const end = html.indexOf("function savedataImportSizeNote(", start);
	assert.ok(end > start, "the current-game export handler should be bounded");
	const events = [];
	let canDownload = true;
	const context = {
		gba: {
			downloadSavedata() {
				events.push("download");
				return canDownload;
			}
		},
		setSavedataStatus(message) {
			events.push("status:" + message);
		}
	};
	vm.runInNewContext(html.slice(start, end), context);

	assert.equal(context.downloadCurrentSavedata(), true);
	assert.deepEqual(events, [
		"download",
		"status:已开始导出 .sav 文件，请在浏览器下载列表中确认。"
	]);

	events.length = 0;
	canDownload = false;
	assert.equal(context.downloadCurrentSavedata(), false);
	assert.deepEqual(events, [
		"download",
		"status:未能开始导出 .sav 文件；当前游戏可能还没有电池存档。"
	]);
});

test("BattleChip Gate controls persist a validated model and 16-bit chip ID", () => {
	const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
	assert.match(html, /<details id="battlechip-controls"[^>]*>/);
	assert.match(html, /option value="beast-us">Beast Link Gate（EXE 6 美版）/);
	assert.match(html, /id="battlechip-id" type="text"[^>]*maxlength="6"/);
	const start = html.indexOf("function configureBattleChipControls()");
	const end = html.indexOf("function queueEReaderCardFile(", start);
	assert.ok(end > start, "the BattleChip Gate controls should be bounded");
	const values = new Map([
		["gbajs2.battleChipGate", "beast-us"],
		["gbajs2.battleChipId", "0x1a2b"]
	]);
	const options = [
		{ value: "off", text: "关闭" },
		{ value: "battlechip", text: "BattleChip Gate" },
		{ value: "progress", text: "Progress Gate" },
		{ value: "beast", text: "Beast Link Gate" },
		{ value: "beast-us", text: "Beast Link Gate (US)" }
	];
	const flavorSelect = {
		options,
		selectedIndex: 0,
		_value: "off",
		get value() { return this._value; },
		set value(value) {
			this._value = value;
			this.selectedIndex = options.findIndex((option) => option.value === value);
		}
	};
	const chipInput = { value: "0000" };
	const status = { textContent: "" };
	const elements = new Map([
		["battlechip-flavor", flavorSelect],
		["battlechip-id", chipInput],
		["battlechip-status", status]
	]);
	const calls = [];
	const context = {
		window: {
			localStorage: {
				getItem(key) { return values.has(key) ? values.get(key) : null; },
				setItem(key, value) { values.set(key, String(value)); }
			}
		},
		document: { getElementById(id) { return elements.get(id) || null; } },
		gba: {
			sio: {
				setBattleChipGate(value) { calls.push(["flavor", value]); return true; },
				setBattleChipId(value) { calls.push(["chip", value]); return value >= 0 && value <= 0xffff; }
			},
			mmu: { cart: null }
		}
	};
	vm.runInNewContext(html.slice(start, end), context);

	assert.equal(context.configureBattleChipControls(), true);
	assert.equal(flavorSelect.value, "beast-us");
	assert.equal(chipInput.value, "1A2B");
	assert.deepEqual(calls.slice(0, 2), [["flavor", "beast-us"], ["chip", 0x1a2b]]);
	assert.equal(context.setBattleChipGateFlavor("progress"), true);
	assert.equal(values.get("gbajs2.battleChipGate"), "progress");
	chipInput.value = "0xA12";
	assert.equal(context.setBattleChipIdFromInput(), true);
	assert.equal(chipInput.value, "0A12");
	assert.equal(values.get("gbajs2.battleChipId"), "0A12");
	chipInput.value = "chip";
	assert.equal(context.setBattleChipIdFromInput(), false);
});
