const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const context = vm.createContext({ console, Blob });
const indexHtmlSource = fs.readFileSync(path.join(root, "index.html"), "utf8");
const fullscreenStatusFunctionMatch = indexHtmlSource.match(
	/\t\t\tfunction reportFullscreenStatus\(message\) \{[\s\S]*?\n\t\t\t\}/
);
const fullscreenFunctionMatch = indexHtmlSource.match(
	/\t\t\tfunction fullScreen\(\) \{[\s\S]*?\n\t\t\t\}/
);
const exitFullscreenFunctionMatch = indexHtmlSource.match(
	/\t\t\tfunction exitFullScreen\(\) \{[\s\S]*?\n\t\t\t\}/
);
const fullscreenChangeFunctionMatch = indexHtmlSource.match(
	/\t\t\tfunction handleFullscreenChange\(\) \{[\s\S]*?\n\t\t\t\}/
);
const fullscreenListenerFunctionMatch = indexHtmlSource.match(
	/\t\t\tfunction registerFullscreenChangeListeners\(\) \{[\s\S]*?\n\t\t\t\}/
);
if (
	!fullscreenStatusFunctionMatch ||
	!fullscreenFunctionMatch ||
	!exitFullscreenFunctionMatch ||
	!fullscreenChangeFunctionMatch ||
	!fullscreenListenerFunctionMatch
) {
	throw new Error("A fullscreen handler is missing from index.html");
}
const fullscreenCssSource = fs.readFileSync(
	path.join(root, "resources/main.css"),
	"utf8"
);

function makeFullscreenHarness(target, exitMethods = {}) {
	const status = { textContent: "", hidden: true };
	const screen = { width: 480, height: 320 };
	const listeners = Object.create(null);
	let document;
	const originalFocus = {
		focused: false,
		focus() {
			this.focused = true;
			document.activeElement = this;
		}
	};
	const exitButton = {
		focused: false,
		focus() {
			this.focused = true;
			document.activeElement = this;
		}
	};
	document = {
		activeElement: originalFocus,
		getElementById(id) {
			if (id === "console") {
				return target;
			}
			if (id === "screen") {
				return screen;
			}
			if (id === "fullscreen-status") {
				return status;
			}
			if (id === "fullscreen-exit") {
				return exitButton;
			}
			return null;
		},
		addEventListener(name, callback) {
			listeners[name] = callback;
		}
	};
	Object.assign(document, exitMethods);
	const handlers = vm.runInNewContext(
		"let fullscreenReturnFocus = null;\n" +
			`${fullscreenStatusFunctionMatch[0]}\n` +
			`${fullscreenFunctionMatch[0]}\n` +
			`${exitFullscreenFunctionMatch[0]}\n` +
			`${fullscreenChangeFunctionMatch[0]}\n` +
			`${fullscreenListenerFunctionMatch[0]}\n` +
			"registerFullscreenChangeListeners();\n" +
			"({ fullScreen, exitFullScreen, handleFullscreenChange })",
		{ document }
	);
	return {
		...handlers,
		document,
		exitButton,
		listeners,
		originalFocus,
		screen,
		status,
		target,
		dispatchFullscreenChange(eventName) {
			listeners[eventName]();
		}
	};
}

const mmuSource = fs.readFileSync(path.join(root, "js/mmu.js"), "utf8");
const videoSource = fs.readFileSync(
	path.join(root, "js/video/software.js"),
	"utf8"
);
const proxySource = fs.readFileSync(
	path.join(root, "js/video/proxy.js"),
	"utf8"
);
const gbaVideoSource = fs.readFileSync(path.join(root, "js/video.js"), "utf8");
const irqSource = fs.readFileSync(path.join(root, "js/irq.js"), "utf8");
const ioSource = fs.readFileSync(path.join(root, "js/io.js"), "utf8");
const keypadSource = fs.readFileSync(path.join(root, "js/keypad.js"), "utf8");
const sioSource = fs.readFileSync(path.join(root, "js/sio.js"), "utf8");
const linkSource = fs.readFileSync(path.join(root, "js/link.js"), "utf8");
const audioSource = fs.readFileSync(path.join(root, "js/audio.js"), "utf8");
const gpioSource = fs.readFileSync(path.join(root, "js/gpio.js"), "utf8");
const armSource = fs.readFileSync(path.join(root, "js/arm.js"), "utf8");
const thumbSource = fs.readFileSync(path.join(root, "js/thumb.js"), "utf8");
const coreSource = fs.readFileSync(path.join(root, "js/core.js"), "utf8");
const gbaSource = fs.readFileSync(path.join(root, "js/gba.js"), "utf8");

vm.runInContext(
	`${mmuSource}\n` +
		"globalThis.MMUTest = GameBoyAdvanceMMU;\n" +
		"globalThis.BadMemoryTest = BadMemory;\n" +
		"globalThis.MemoryBlockTest = MemoryBlock;\n" +
		"globalThis.MemoryViewTest = MemoryView;\n" +
		"globalThis.BIOSViewTest = BIOSView;",
	context
);
vm.runInContext(
	`${fs.readFileSync(path.join(root, "js/savedata.js"), "utf8")}\n` +
		"globalThis.SRAMSavedataTest = SRAMSavedata;\n" +
		"globalThis.FlashSavedataTest = FlashSavedata;\n" +
		"globalThis.EEPROMSavedataTest = EEPROMSavedata;",
	context
);
vm.runInContext(
	`globalThis.MemoryAligned16 = class MemoryAligned16 {
		constructor(size) { this.buffer = new Uint16Array(size >> 1); }
		loadU8(offset) { return (this.buffer[offset >> 1] >> ((offset & 1) * 8)) & 0xff; }
		loadU16(offset) { return this.buffer[offset >> 1]; }
		load32(offset) { return this.buffer[(offset >> 1) & ~1] | (this.buffer[(offset >> 1) | 1] << 16); }
		store16(offset, value) { this.buffer[offset >> 1] = value; }
		store32(offset, value) { this.store16(offset, value); this.store16(offset + 2, value >>> 16); }
	};\n${videoSource}\n` +
	"globalThis.RendererTest = GameBoyAdvanceSoftwareRenderer;\n" +
	"globalThis.PaletteTest = GameBoyAdvancePalette;\n" +
	"globalThis.OAMTest = GameBoyAdvanceOAM;\n" +
	"globalThis.GameBoyAdvanceVRAMTest = GameBoyAdvanceVRAM;\n" +
	"globalThis.OBJTest = GameBoyAdvanceOBJ;",
	context
);
vm.runInContext(
	`${proxySource}\n` +
		"globalThis.MemoryProxyTest = MemoryProxy;\n" +
		"globalThis.RenderProxyTest = GameBoyAdvanceRenderProxy;",
	context
);
vm.runInContext(
	`${gbaVideoSource}\n` + "globalThis.VideoTest = GameBoyAdvanceVideo;",
	context
);
vm.runInContext(
	`${irqSource}\n` + "globalThis.IRQTest = GameBoyAdvanceInterruptHandler;",
	context
);
vm.runInContext(
	`${ioSource}\n` + "globalThis.IOTest = GameBoyAdvanceIO;",
	context
);
vm.runInContext(
	`${keypadSource}\n` + "globalThis.KeypadTest = GameBoyAdvanceKeypad;",
	context
);
vm.runInContext(
	`${fs.readFileSync(path.join(root, "js/util.js"), "utf8")}\n` +
		"globalThis.SerializerTest = Serializer;\n" +
		"globalThis.PointerTest = Pointer;\n" +
		`${sioSource}\n` +
		"globalThis.BattleChipGateTest = GameBoyAdvanceBattleChipGate;\n" +
		"globalThis.SIOTest = GameBoyAdvanceSIO;\n" +
		`${linkSource}\n` +
		"globalThis.LocalLinkTest = GameBoyAdvanceLocalLink;",
	context
);
vm.runInContext(
	`globalThis.window = {};\n${audioSource}\n` +
		"globalThis.AudioTest = GameBoyAdvanceAudio;",
	context
);
vm.runInContext(
	`${gpioSource}\n` +
		"globalThis.GPIOTest = GameBoyAdvanceGPIO;\n" +
		"globalThis.RTCTest = GameBoyAdvanceRTC;\n" +
		"globalThis.WarioGPIOTest = GameBoyAdvanceWarioWareGPIO;\n" +
		"globalThis.RumbleGPIOTest = GameBoyAdvanceCartridgeRumble;\n" +
		"globalThis.BoktaiGPIOTest = GameBoyAdvanceBoktaiGPIO;\n" +
		"globalThis.LightSensorTest = GameBoyAdvanceLightSensor;\n" +
		"globalThis.TiltSensorTest = GameBoyAdvanceTiltSensor;",
	context
);
vm.runInContext(
	`${armSource}\n${thumbSource}\n${coreSource}\n` +
		"globalThis.CPUTest = ARMCore;",
	context
);
vm.runInContext(
	fs.readFileSync(path.join(root, "js/state-store.js"), "utf8"),
	context
);
context.GameBoyAdvanceStateSlots = context.window.GameBoyAdvanceStateSlots;
vm.runInContext(
	`${gbaSource}\n` + "globalThis.GBATest = GameBoyAdvance;",
	context
);

const MMU = context.MMUTest;
const BadMemory = context.BadMemoryTest;
const MemoryBlock = context.MemoryBlockTest;
const BIOSView = context.BIOSViewTest;
const SRAMSavedata = context.SRAMSavedataTest;
const FlashSavedata = context.FlashSavedataTest;
const EEPROMSavedata = context.EEPROMSavedataTest;
const Renderer = context.RendererTest;
const Palette = context.PaletteTest;
const OAM = context.OAMTest;
const VRAM = context.GameBoyAdvanceVRAMTest;
const OBJ = context.OBJTest;
const MemoryProxy = context.MemoryProxyTest;
const RenderProxy = context.RenderProxyTest;
const Video = context.VideoTest;
const IRQ = context.IRQTest;
const IO = context.IOTest;
const Keypad = context.KeypadTest;
const WarioGPIO = context.WarioGPIOTest;
const CartridgeRumble = context.RumbleGPIOTest;
const BoktaiGPIO = context.BoktaiGPIOTest;
const LightSensor = context.LightSensorTest;
const TiltSensor = context.TiltSensorTest;
const SIO = context.SIOTest;
const BattleChipGate = context.BattleChipGateTest;
const LocalLink = context.LocalLinkTest;
const Audio = context.AudioTest;
const GPIO = context.GPIOTest;
const RTC = context.RTCTest;
const Serializer = context.SerializerTest;
const Pointer = context.PointerTest;
const CPU = context.CPUTest;
const GBA = context.GBATest;

test("video uses software rendering when Web Workers are unavailable", () => {
	const originalWarn = context.console.warn;
	const warnings = [];
	context.console.warn = (...args) => warnings.push(args);
	try {
		const video = new Video();
		assert.ok(video.renderPath instanceof Renderer);
		assert.match(warnings[0][0], /Web Worker renderer unavailable/);
	} finally {
		context.console.warn = originalWarn;
	}
});

test("video can force software rendering for repeatable browser comparisons", () => {
	const previousSetting = context.GBA_FORCE_SOFTWARE_RENDERER;
	const originalWarn = context.console.warn;
	const warnings = [];
	context.GBA_FORCE_SOFTWARE_RENDERER = true;
	context.console.warn = (...args) => warnings.push(args);
	try {
		const video = new Video();
		assert.ok(video.renderPath instanceof Renderer);
		assert.equal(video.renderPath.worker, undefined);
		assert.deepEqual(warnings, []);
	} finally {
		context.GBA_FORCE_SOFTWARE_RENDERER = previousSetting;
		context.console.warn = originalWarn;
	}
});

test("fullscreen uses the standard API without changing canvas resolution", async () => {
	let calledOn;
	const target = {
		requestFullscreen() {
			calledOn = this;
			return Promise.resolve();
		}
	};
	const { fullScreen, exitButton, screen, status } = makeFullscreenHarness(target);

	assert.equal(await fullScreen(), true);
	assert.equal(calledOn, target);
	assert.equal(screen.width, 480);
	assert.equal(screen.height, 320);
	assert.equal(status.hidden, true);
	assert.equal(exitButton.focused, true);
});

for (const method of [
	"webkitRequestFullscreen",
	"webkitRequestFullScreen",
	"mozRequestFullScreen",
	"msRequestFullscreen"
]) {
	test(`fullscreen supports the ${method} browser API`, async () => {
		let calledOn;
		const target = {
			[method]() {
				calledOn = this;
			}
		};
		const { fullScreen, status } = makeFullscreenHarness(target);

		assert.equal(await fullScreen(), true);
		assert.equal(calledOn, target);
		assert.equal(status.hidden, true);
	});
}

test("fullscreen reports unsupported browsers and rejected requests", async () => {
	const unsupported = makeFullscreenHarness({});
	assert.equal(await unsupported.fullScreen(), false);
	assert.equal(unsupported.status.hidden, false);
	assert.match(unsupported.status.textContent, /不支持全屏/);

	const denied = makeFullscreenHarness({
		requestFullscreen() {
			return Promise.reject(new Error("permission denied"));
		}
	});
	assert.equal(await denied.fullScreen(), false);
	assert.equal(denied.status.hidden, false);
	assert.match(denied.status.textContent, /全屏启动失败/);

	const threw = makeFullscreenHarness({
		requestFullscreen() {
			throw new Error("fullscreen unavailable");
		}
	});
	assert.equal(await threw.fullScreen(), false);
	assert.equal(threw.status.hidden, false);
	assert.match(threw.status.textContent, /全屏启动失败/);
});

test("fullscreen exit uses the standard and prefixed document APIs", async () => {
	for (const method of [
		"exitFullscreen",
		"webkitExitFullscreen",
		"webkitCancelFullScreen",
		"mozCancelFullScreen",
		"msExitFullscreen"
	]) {
		let calledOn;
		const harness = makeFullscreenHarness({}, {
			[method]() {
				calledOn = this;
			}
		});
		assert.equal(await harness.exitFullScreen(), true);
		assert.equal(calledOn, harness.document);
		assert.equal(harness.status.hidden, true);
	}
});

test("fullscreen exit reports missing and rejected browser APIs", async () => {
	const unsupported = makeFullscreenHarness({});
	assert.equal(await unsupported.exitFullScreen(), false);
	assert.equal(unsupported.status.hidden, false);
	assert.match(unsupported.status.textContent, /无法退出全屏/);

	const denied = makeFullscreenHarness({}, {
		exitFullscreen() {
			return Promise.reject(new Error("permission denied"));
		}
	});
	assert.equal(await denied.exitFullScreen(), false);
	assert.equal(denied.status.hidden, false);
	assert.match(denied.status.textContent, /无法退出全屏/);
});

test("fullscreen moves focus to its exit control and restores it on exit", async () => {
	const harness = makeFullscreenHarness(
		{ requestFullscreen() {} },
		{ exitFullscreen() {} }
	);

	assert.equal(await harness.fullScreen(), true);
	assert.equal(harness.document.activeElement, harness.exitButton);
	assert.equal(await harness.exitFullScreen(), true);
	assert.equal(harness.document.activeElement, harness.originalFocus);
	assert.equal(harness.originalFocus.focused, true);
});

test("browser fullscreen change events restore focus after Escape exit", async () => {
	for (const eventName of [
		"fullscreenchange",
		"webkitfullscreenchange",
		"mozfullscreenchange",
		"MSFullscreenChange"
	]) {
		const harness = makeFullscreenHarness({ requestFullscreen() {} });
		assert.equal(await harness.fullScreen(), true);
		harness.document.fullscreenElement = harness.target;
		harness.dispatchFullscreenChange(eventName);
		assert.equal(harness.document.activeElement, harness.exitButton);

		harness.document.fullscreenElement = null;
		harness.dispatchFullscreenChange(eventName);
		assert.equal(harness.document.activeElement, harness.originalFocus);
	}
});

test("fullscreen layout preserves the game ratio and provides an exit control", () => {
	for (const prefix of [
		":fullscreen",
		":-webkit-full-screen",
		":-moz-full-screen",
		":-ms-fullscreen"
	]) {
		const containerSelector = `#console${prefix}`;
		const containerIndex = fullscreenCssSource.indexOf(containerSelector);
		assert.notEqual(containerIndex, -1, `${containerSelector} rule should exist`);
		const containerOpen = fullscreenCssSource.indexOf("{", containerIndex);
		const containerClose = fullscreenCssSource.indexOf("}", containerOpen);
		const containerRule = fullscreenCssSource.slice(containerOpen, containerClose);
		assert.match(containerRule, /width:\s*100vw/);
		assert.match(containerRule, /height:\s*100vh/);
		assert.notEqual(
			fullscreenCssSource.indexOf(`${containerSelector} .fullscreen-exit`),
			-1,
			`${containerSelector} should reveal the exit control`
		);

		const screenSelector = `${containerSelector} #screen`;
		const screenIndex = fullscreenCssSource.indexOf(screenSelector);
		assert.notEqual(screenIndex, -1, `${screenSelector} rule should exist`);
		const screenOpen = fullscreenCssSource.indexOf("{", screenIndex);
		const screenClose = fullscreenCssSource.indexOf("}", screenOpen);
		const screenRule = fullscreenCssSource.slice(screenOpen, screenClose);
		assert.match(screenRule, /width:\s*100%/);
		assert.match(screenRule, /height:\s*100%/);
		assert.match(screenRule, /object-fit:\s*contain/);
	}
	assert.match(indexHtmlSource, /<canvas id="screen" width="480" height="320"/);
	assert.match(indexHtmlSource, /onclick="exitFullScreen\(\)"/);
});

test("pausing persists cartridge writes that have not reached local storage", () => {
	for (const state of [
		{ seenSave: true, writePending: false, expectedStores: 1 },
		{ seenSave: false, writePending: true, expectedStores: 1 },
		{ seenSave: false, writePending: false, expectedStores: 0 }
	]) {
		const gba = Object.create(GBA.prototype);
		let stores = 0;
		let flushes = 0;
		gba.paused = false;
		gba.queue = null;
		gba.seenSave = state.seenSave;
		gba.audio = { pause() {} };
		gba.mmu = {
			save: { writePending: state.writePending },
			saveNeedsFlush() { return this.save.writePending; },
			flushSave() {
				this.save.writePending = false;
				++flushes;
			}
		};
		gba.storeSavedata = () => { ++stores; return true; };

		gba.pause();

		assert.equal(stores, state.expectedStores);
		assert.equal(gba.seenSave, false);
		assert.equal(gba.mmu.save.writePending, false);
		assert.equal(flushes, state.expectedStores);
	}
});

test("failed save-state restoration rolls the emulator back to its prior state", () => {
	const gba = Object.create(GBA.prototype);
	const original = { value: 42 };
	const restoreError = new Error("invalid state data");
	gba.freeze = () => ({ value: original.value });
	gba.defrost = (state) => {
		original.value = state.value;
		if (state.fail) {
			throw restoreError;
		}
	};

	assert.throws(
		() => gba.restoreState({ value: 99, fail: true }),
		(error) => error === restoreError
	);
	assert.equal(original.value, 42);
});

test("failed battery writes stay dirty and retry after a short delay", () => {
	const gba = Object.create(GBA.prototype);
	let stores = 0;
	let allowStore = false;
	let warnings = 0;
	let failures = 0;
	let recoveries = 0;
	Object.assign(gba, {
		keypad: null,
		step() {},
		audio: { flushWorkletSamples() {} },
		irq: { stopped: false },
		seenSave: true,
		savedataRetryFrames: 0,
		savedataStoreFailed: false,
		mmu: {
			save: { writePending: false },
			saveNeedsFlush() { return this.save.writePending; },
			flushSave() { this.save.writePending = false; }
		},
		WARN() { ++warnings; },
		storeSavedata() {
			++stores;
			return allowStore;
		},
		onSavedataStoreError() { ++failures; },
		onSavedataStoreRecovered() { ++recoveries; }
	});

	assert.doesNotThrow(() => gba.advanceFrame());
	assert.equal(stores, 1);
	assert.equal(gba.seenSave, true);
	assert.equal(gba.savedataRetryFrames, 60);
	assert.equal(gba.savedataStoreFailed, true);
	assert.equal(failures, 1);
	assert.equal(warnings, 0);

	for (let i = 0; i < 59; ++i) {
		gba.advanceFrame();
	}
	assert.equal(stores, 1, "storage failures should not be retried every frame");
	allowStore = true;
	gba.advanceFrame();
	assert.equal(stores, 2);
	assert.equal(gba.seenSave, false);
	assert.equal(gba.savedataRetryFrames, 0);
	assert.equal(gba.savedataStoreFailed, false);
	assert.equal(recoveries, 1);
});

test("reset and game replacement keep the current cartridge when battery storage fails", () => {
	const gba = Object.create(GBA.prototype);
	let clears = 0;
	let loads = 0;
	Object.assign(gba, {
		paused: false,
		running: true,
		runGeneration: 3,
		queue: null,
		audio: { pause() {} },
		seenSave: true,
		mmu: {
			save: { writePending: false },
			saveNeedsFlush() { return this.save.writePending; },
			flushSave() { this.save.writePending = false; },
			clear() { ++clears; },
			loadRom() { ++loads; return {}; }
		},
		storeSavedata() { return false; },
		WARN() {}
	});

	assert.equal(gba.reset(), false);
	assert.equal(gba.lastSavedataResetBlocked, true);
	assert.equal(clears, 0, "reset must not clear the active cartridge");
	assert.equal(gba.seenSave, true);
	assert.equal(gba.running, false);
	assert.equal(gba.setRom(new ArrayBuffer(4)), false);
	assert.equal(loads, 0, "replacement ROM must not load over an unpersisted save");
});

test("an invalid ROM is rejected before resetting the active cartridge", () => {
	const mmu = saveMemoryMmu("SRAM_V", "OLD1");
	const currentCart = mmu.cart;
	const gba = Object.create(GBA.prototype);
	let resetCalls = 0;
	Object.assign(gba, {
		mmu,
		rom: currentCart,
		lastSavedataResetBlocked: true,
		reset() {
			++resetCalls;
			return true;
		},
		retrieveSavedata() { return false; }
	});

	assert.equal(gba.setRom(new ArrayBuffer(0xbf)), false);
	const badHeader = new ArrayBuffer(0xc0);
	assert.equal(gba.setRom(badHeader), false);
	assert.equal(resetCalls, 0);
	assert.equal(
		gba.lastSavedataResetBlocked,
		true,
		"invalid ROMs must not clear an outstanding save-protection warning"
	);
	assert.equal(gba.rom, currentCart);
	assert.equal(mmu.cart, currentCart);
});

test("stable playback waits for the render worker instead of advancing past a pending frame", () => {
	const callbacks = [];
	const previousQueueFrame = context.queueFrame;
	const previousSetTimeout = context.window.setTimeout;
	context.queueFrame = (callback) => {
		callbacks.push(callback);
		return callbacks.length;
	};
	context.window.setTimeout = (callback) => {
		callbacks.push(callback);
		return callbacks.length;
	};
	try {
		let advanced = 0;
		const gba = {
			running: false,
			runGeneration: 0,
			paused: false,
			queue: null,
			reportFPS: null,
			throttle: 16,
			audio: { pause() {} },
			video: {
				renderPath: { worker: {}, workerFailed: false, delay: 1 }
			},
			advanceFrame() { ++advanced; }
		};

		GBA.prototype.runStable.call(gba);
		callbacks.shift()();
		assert.equal(advanced, 0);
		assert.equal(callbacks.length, 1);

		gba.video.renderPath.delay = 0;
		callbacks.shift()();
		assert.equal(advanced, 1);
		assert.equal(callbacks.length, 1);

		gba.paused = true;
		callbacks.shift()();
		assert.equal(callbacks.length, 0);
	} finally {
		if (previousQueueFrame === undefined) {
			delete context.queueFrame;
		} else {
			context.queueFrame = previousQueueFrame;
		}
		if (previousSetTimeout === undefined) {
			delete context.window.setTimeout;
		} else {
			context.window.setTimeout = previousSetTimeout;
		}
	}
});

test("frame pacing follows the GBA refresh period without millisecond drift", () => {
	const previousSetTimeout = context.window.setTimeout;
	const previousQueueFrame = context.window.queueFrame;
	const previousAddEventListener = context.window.addEventListener;
	const previousPerformance = context.window.performance;
	const delays = [];
	let now = 1000;
	context.window.setTimeout = (callback, delay) => {
		delays.push(delay);
		now += delay + 1;
		return delays.length;
	};
	context.window.performance = { now: () => now };
	context.window.addEventListener = () => {};
	try {
		const gba = new GBA();
		const framePeriod = (gba.video.TOTAL_LENGTH * 1000) / 16777216;
		assert.equal(gba.throttle, framePeriod);
		const startedAt = now;
		for (let i = 0; i < 6000; ++i) {
			context.window.queueFrame(() => {});
		}
		assert.ok(delays.every(delay => delay >= 0 && delay <= 17));
		assert.ok(Math.abs(now - startedAt - framePeriod * delays.length) < 2);
	} finally {
		if (previousSetTimeout === undefined) {
			delete context.window.setTimeout;
		} else {
			context.window.setTimeout = previousSetTimeout;
		}
		if (previousQueueFrame === undefined) {
			delete context.window.queueFrame;
		} else {
			context.window.queueFrame = previousQueueFrame;
		}
		if (previousAddEventListener === undefined) {
			delete context.window.addEventListener;
		} else {
			context.window.addEventListener = previousAddEventListener;
		}
		if (previousPerformance === undefined) {
			delete context.window.performance;
		} else {
			context.window.performance = previousPerformance;
		}
	}
});

test("frame pacing catches up without adding waits when emulation falls behind", () => {
	const previousSetTimeout = context.window.setTimeout;
	const previousPerformance = context.window.performance;
	const previousAddEventListener = context.window.addEventListener;
	const delays = [];
	let now = 1000;
	context.window.setTimeout = (callback, delay) => {
		delays.push(delay);
		now += delay + 1;
		return delays.length;
	};
	context.window.performance = { now: () => now };
	context.window.addEventListener = () => {};
	try {
		new GBA();
		for (let i = 0; i < 10; ++i) {
			context.window.queueFrame(() => {});
			now += 20;
		}
		assert.equal(delays[0], 17);
		assert.ok(delays.slice(1).every(delay => delay === 0));
	} finally {
		if (previousSetTimeout === undefined) {
			delete context.window.setTimeout;
		} else {
			context.window.setTimeout = previousSetTimeout;
		}
		if (previousPerformance === undefined) {
			delete context.window.performance;
		} else {
			context.window.performance = previousPerformance;
		}
		if (previousAddEventListener === undefined) {
			delete context.window.addEventListener;
		} else {
			context.window.addEventListener = previousAddEventListener;
		}
	}
});

test("stable playback prevents duplicate loops and stale callbacks after resume", () => {
	const callbacks = [];
	const previousQueueFrame = context.queueFrame;
	const previousSetTimeout = context.window.setTimeout;
	const previousClearTimeout = context.clearTimeout;
	context.queueFrame = (callback) => {
		const id = callbacks.length + 1;
		callbacks.push({ callback, id });
		return id;
	};
	context.window.setTimeout = (callback) => {
		const id = callbacks.length + 1;
		callbacks.push({ callback, id });
		return id;
	};
	context.clearTimeout = () => {};
	try {
		let advanced = 0;
		const gba = {
			running: false,
			runGeneration: 0,
			paused: false,
			queue: null,
			reportFPS: null,
			throttle: 16,
			audio: { pause() {} },
			mmu: { save: null },
			flushPendingSavedata() {},
			video: { renderPath: { worker: null } },
			advanceFrame() { ++advanced; }
		};

		GBA.prototype.runStable.call(gba);
		const staleCallback = callbacks.shift().callback;
		GBA.prototype.runStable.call(gba);
		assert.equal(callbacks.length, 0, "a second start must not queue another loop");

		GBA.prototype.pause.call(gba);
		GBA.prototype.runStable.call(gba);
		const resumedCallback = callbacks.shift().callback;
		staleCallback();
		assert.equal(advanced, 0, "the old loop must not resume with the new run");
		assert.equal(callbacks.length, 0);

		resumedCallback();
		assert.equal(advanced, 1);
		assert.equal(callbacks.length, 1);
		const nextCallback = callbacks.shift().callback;
		GBA.prototype.pause.call(gba);
		nextCallback();
		assert.equal(advanced, 1, "callbacks queued before pause must stay inert");
		assert.equal(callbacks.length, 0);
	} finally {
		if (previousQueueFrame === undefined) {
			delete context.queueFrame;
		} else {
			context.queueFrame = previousQueueFrame;
		}
		if (previousSetTimeout === undefined) {
			delete context.window.setTimeout;
		} else {
			context.window.setTimeout = previousSetTimeout;
		}
		if (previousClearTimeout === undefined) {
			delete context.clearTimeout;
		} else {
			context.clearTimeout = previousClearTimeout;
		}
	}
});

test("pagehide persists pending battery saves and beforeunload warns after storage failure", () => {
	const previousAddEventListener = context.window.addEventListener;
	const previousQueueFrame = context.window.queueFrame;
	const listeners = Object.create(null);
	context.window.addEventListener = (type, callback) => {
		listeners[type] = callback;
	};
	const events = [];
	try {
		const gba = new GBA();
		gba.mmu.save = { writePending: true };
		gba.mmu.saveNeedsFlush = () => gba.mmu.save.writePending;
		gba.mmu.flushSave = () => {
			events.push("flush");
			gba.mmu.save.writePending = false;
		};
		gba.seenSave = true;
		gba.storeSavedata = () => {
			events.push("store");
			return true;
		};

		assert.equal(typeof listeners.pagehide, "function");
		assert.equal(typeof listeners.beforeunload, "function");
		listeners.pagehide();
		assert.deepEqual(events, ["store", "flush"]);
		assert.equal(gba.seenSave, false);

		gba.mmu.save.writePending = true;
		gba.seenSave = true;
		gba.storeSavedata = () => false;
		let prevented = false;
		const beforeUnloadResult = listeners.beforeunload({
			preventDefault() { prevented = true; }
		});
		assert.equal(prevented, true);
		assert.equal(beforeUnloadResult, "");
		assert.equal(gba.seenSave, true, "failed persistence must remain pending");
	} finally {
		if (previousAddEventListener === undefined) {
			delete context.window.addEventListener;
		} else {
			context.window.addEventListener = previousAddEventListener;
		}
		if (previousQueueFrame === undefined) {
			delete context.window.queueFrame;
		} else {
			context.window.queueFrame = previousQueueFrame;
		}
	}
});

test("reported emulator FPS measures the latest sixty frame intervals", () => {
	const previousDate = context.Date;
	const previousPerformance = context.window.performance;
	const previousQueueFrame = context.queueFrame;
	let now = 1000;
	let wallClock = 5000;
	const callbacks = [];
	const reports = [];
	context.Date = { now: () => wallClock };
	context.window.performance = { now: () => now };
	context.queueFrame = (callback) => callbacks.push(callback);
	try {
		const gba = Object.create(GBA.prototype);
		gba.running = false;
		gba.paused = false;
		gba.runGeneration = 0;
		gba.audio = { pause() {} };
		gba.video = { renderPath: { worker: null } };
		gba.reportFPS = (fps) => reports.push(fps);
		gba.advanceFrame = () => {};

		gba.runStable();
		for (let frame = 0; frame < 60; ++frame) {
			now += 16;
			wallClock += frame % 2 ? -1000 : 5000;
			callbacks.shift()();
		}
		assert.equal(reports.length, 1);
		assert.equal(reports[0], 62.5);
	} finally {
		if (previousDate === undefined) {
			delete context.Date;
		} else {
			context.Date = previousDate;
		}
		if (previousPerformance === undefined) {
			delete context.window.performance;
		} else {
			context.window.performance = previousPerformance;
		}
		if (previousQueueFrame === undefined) {
			delete context.queueFrame;
		} else {
			context.queueFrame = previousQueueFrame;
		}
	}
});

test("reported emulator FPS stays finite when the clock does not advance", () => {
	const previousPerformance = context.window.performance;
	const previousQueueFrame = context.queueFrame;
	const callbacks = [];
	const reports = [];
	context.window.performance = { now: () => 1000 };
	context.queueFrame = (callback) => callbacks.push(callback);
	try {
		const gba = Object.create(GBA.prototype);
		gba.running = false;
		gba.paused = false;
		gba.runGeneration = 0;
		gba.audio = { pause() {} };
		gba.video = { renderPath: { worker: null } };
		gba.reportFPS = (fps) => reports.push(fps);
		gba.advanceFrame = () => {};

		gba.runStable();
		for (let frame = 0; frame < 60; ++frame) {
			callbacks.shift()();
		}
		assert.deepEqual(reports, [0]);
	} finally {
		if (previousPerformance === undefined) {
			delete context.window.performance;
		} else {
			context.window.performance = previousPerformance;
		}
		if (previousQueueFrame === undefined) {
			delete context.queueFrame;
		} else {
			context.queueFrame = previousQueueFrame;
		}
	}
});

test("reported emulator FPS falls back to the wall clock without performance.now", () => {
	const previousDate = context.Date;
	const previousPerformance = context.window.performance;
	const previousQueueFrame = context.queueFrame;
	let now = 0;
	const callbacks = [];
	const reports = [];
	context.Date = { now: () => now };
	delete context.window.performance;
	context.queueFrame = (callback) => callbacks.push(callback);
	try {
		const gba = Object.create(GBA.prototype);
		gba.running = false;
		gba.paused = false;
		gba.runGeneration = 0;
		gba.audio = { pause() {} };
		gba.video = { renderPath: { worker: null } };
		gba.reportFPS = (fps) => reports.push(fps);
		gba.advanceFrame = () => {};

		gba.runStable();
		for (let frame = 0; frame < 60; ++frame) {
			now += 16;
			callbacks.shift()();
		}
		assert.equal(reports[0], 62.5);
	} finally {
		if (previousDate === undefined) {
			delete context.Date;
		} else {
			context.Date = previousDate;
		}
		if (previousPerformance === undefined) {
			delete context.window.performance;
		} else {
			context.window.performance = previousPerformance;
		}
		if (previousQueueFrame === undefined) {
			delete context.queueFrame;
		} else {
			context.queueFrame = previousQueueFrame;
		}
	}
});

test("reset saves pending cartridge data before clearing the old cartridge", () => {
	for (const state of [
		{ seenSave: true, writePending: false, expectedStores: 1 },
		{ seenSave: false, writePending: true, expectedStores: 1 },
		{ seenSave: false, writePending: false, expectedStores: 0 }
	]) {
		const gba = Object.create(GBA.prototype);
		const order = [];
		let stores = 0;
		gba.paused = false;
		gba.running = true;
		gba.runGeneration = 3;
		gba.audio = { pause() {}, clear() {} };
		gba.io = { clear() {} };
		gba.video = {
			clear() {},
			renderPath: { palette: {}, vram: {}, oam: {} }
		};
		gba.sio = { clear() {} };
		gba.cpu = { resetCPU() {} };
		gba.mmu = {
			save: { writePending: state.writePending },
			saveNeedsFlush() { return this.save.writePending; },
			flushSave() {
				this.save.writePending = false;
				order.push("flush");
			},
			clear() {
				order.push("clear");
				this.save = null;
			},
			mmap() {}
		};
		gba.seenSave = state.seenSave;
		gba.storeSavedata = () => {
			++stores;
			order.push("store");
			return true;
		};

		gba.reset();

		assert.equal(stores, state.expectedStores);
		assert.deepEqual(
			order,
			state.expectedStores ? ["store", "flush", "clear"] : ["clear"]
		);
		assert.equal(gba.seenSave, false);
		assert.equal(gba.running, false, "reset must stop the old run loop");
		assert.equal(gba.runGeneration, 4, "reset must invalidate old callbacks");
	}
});

test("savedata file loading resolves only after applying or rejecting the file", async () => {
	const originalFileReader = context.FileReader;
	const file = new ArrayBuffer(32);
	let warnings = 0;
	context.FileReader = class FileReaderTest {
		readAsArrayBuffer(input) {
			assert.equal(input, file);
			this.onload({ target: { result: file } });
		}
	};
	try {
		const gba = Object.create(GBA.prototype);
		let loaded = null;
		gba.setSavedata = (data) => { loaded = data; };
		gba.WARN = () => { ++warnings; };
		assert.equal(await gba.loadSavedataFromFile(file), true);
		assert.equal(loaded, file);
		assert.equal(warnings, 0);

		gba.setSavedata = () => { throw new Error("invalid save"); };
		assert.equal(await gba.loadSavedataFromFile(file), false);
		assert.equal(warnings, 1);

		context.FileReader = class AbortedFileReader {
			readAsArrayBuffer() {
				this.onabort();
			}
		};
		assert.equal(await gba.loadSavedataFromFile(file), false);
		assert.equal(warnings, 2);
	} finally {
		context.FileReader = originalFileReader;
	}
});

test("save file imports apply the exact bytes and reject a wrong-size file atomically", async () => {
	const originalFileReader = context.FileReader;
	const mmu = saveMemoryMmu("SRAM_V");
	const gba = Object.create(GBA.prototype);
	let warnings = 0;
	let loadFailure = null;
	const validSave = new Uint8Array(mmu.SIZE_CART_SRAM);
	validSave[0] = 0x12;
	validSave[0x7fff] = 0xa7;
	const file = validSave.buffer;
	context.FileReader = class FileReaderTest {
		readAsArrayBuffer(input) {
			assert.equal(input, file);
			this.onload({ target: { result: file } });
		}
	};
	try {
		gba.mmu = mmu;
		gba.WARN = () => { ++warnings; };
		assert.equal(await gba.loadSavedataFromFile(file), true);
		assert.equal(mmu.save.loadU8(0), 0x12);
		assert.equal(mmu.save.loadU8(0x7fff), 0xa7);
		assert.equal(mmu.save.writePending, true);
		assert.equal(gba.saveStorageBaseline, null);
		assert.equal(gba.hasSaveStorageBaseline, false);
		assert.equal(gba.savedataStoreConflict, false);

		const shortFile = new ArrayBuffer(0x100);
		const existingBaseline = Uint8Array.of(0x5c);
		gba.saveStorageBaseline = existingBaseline;
		gba.hasSaveStorageBaseline = true;
		gba.savedataStoreConflict = true;
		context.FileReader = class ShortFileReader {
			readAsArrayBuffer() {
				this.onload({ target: { result: shortFile } });
			}
		};
		assert.equal(await gba.loadSavedataFromFile(shortFile, (error) => {
			loadFailure = error;
		}), false);
		assert.equal(loadFailure.name, "RangeError");
		assert.match(loadFailure.message, /too small/);
		assert.equal(mmu.save.loadU8(0), 0x12);
		assert.equal(mmu.save.loadU8(0x7fff), 0xa7);
		assert.equal(gba.saveStorageBaseline, existingBaseline);
		assert.equal(gba.hasSaveStorageBaseline, true);
		assert.equal(gba.savedataStoreConflict, true);
		assert.equal(warnings, 1);
	} finally {
		context.FileReader = originalFileReader;
	}
});

test("a save read cannot overwrite a cartridge selected while the read was pending", async () => {
	const originalFileReader = context.FileReader;
	const originalCart = {};
	const replacementCart = {};
	let reader = null;
	let warnings = 0;
	let applied = false;
	context.FileReader = class DelayedFileReader {
		readAsArrayBuffer() { reader = this; }
	};
	try {
		const gba = Object.create(GBA.prototype);
		gba.mmu = { cart: originalCart };
		gba.setSavedata = () => { applied = true; };
		gba.WARN = () => { ++warnings; };
		const load = gba.loadSavedataFromFile(new ArrayBuffer(32));
		assert.ok(reader);
		gba.mmu.cart = replacementCart;
		reader.onload({ target: { result: new ArrayBuffer(32) } });
		assert.equal(await load, false);
		assert.equal(applied, false);
		assert.equal(warnings, 1);
	} finally {
		context.FileReader = originalFileReader;
	}
});

test("ROM file read failures report failure exactly once", () => {
	const originalFileReader = context.FileReader;
	let reader;
	let setRomCalls = 0;
	context.FileReader = class FileReaderTest {
		constructor() {
			reader = this;
		}
		readAsArrayBuffer(input) {
			this.input = input;
		}
	};
	try {
		const gba = Object.create(GBA.prototype);
		gba.setRom = () => { ++setRomCalls; return true; };
		gba.WARN = () => {};
		const results = [];
		const file = new ArrayBuffer(0xc0);
		gba.loadRomFromFile(file, (result) => results.push(result));
		assert.equal(reader.input, file);
		reader.onerror();
		reader.onload({ target: { result: file } });
		assert.deepEqual(results, [false]);
		assert.equal(setRomCalls, 0, "a late load event must not apply a file after failure");

		gba.loadRomFromFile(null, (result) => results.push(result));
		assert.deepEqual(results, [false, false]);

		context.FileReader = class FailingFileReader {
			readAsArrayBuffer() {
				throw new Error("read failed");
			}
		};
		gba.loadRomFromFile(file, (result) => results.push(result));
		assert.deepEqual(results, [false, false, false]);

		context.FileReader = class ThrowingRomFileReader {
			readAsArrayBuffer(input) {
				this.onload({ target: { result: input } });
			}
		};
		gba.setRom = () => { throw new Error("ROM processing failed"); };
		gba.loadRomFromFile(file, (result) => results.push(result));
		assert.deepEqual(results, [false, false, false, false]);
		assert.equal(setRomCalls, 0);
	} finally {
		context.FileReader = originalFileReader;
	}
});

test("oversized ROM files are rejected before reading them into memory", () => {
	const originalFileReader = context.FileReader;
	let readCalls = 0;
	const results = [];
	context.FileReader = class FileReaderSpy {
		readAsArrayBuffer() { ++readCalls; }
	};
	try {
		const gba = Object.create(GBA.prototype);
		gba.mmu = { MAX_ROM_SIZE: 0x02000000 };
		gba.setRom = () => { throw new Error("oversized file must not reach the core"); };
		gba.WARN = () => {};
		gba.loadRomFromFile(
			{ name: "oversized.gba", size: 0x02000001 },
			(result, error) => results.push({ result, error })
		);

		assert.equal(readCalls, 0);
		assert.equal(results.length, 1);
		assert.equal(results[0].result, false);
		assert.equal(results[0].error.code, "GBA_ROM_TOO_LARGE");
	} finally {
		context.FileReader = originalFileReader;
	}
});

test("patched ROM buffers use the normal guarded game-loading path", async () => {
	const maximumRomSize = 0x02000000;
	const buffer = new ArrayBuffer(0xc0);
	let setRomInput = null;
	let setRomCalls = 0;
	const gba = Object.create(GBA.prototype);
	Object.assign(gba, {
		mmu: { MAX_ROM_SIZE: maximumRomSize },
		savedataReady: Promise.resolve(true),
		setRom(input) {
			++setRomCalls;
			setRomInput = input;
			return true;
		},
		WARN() {}
	});
	const result = await new Promise((resolve) => {
		gba.loadRomFromBuffer(buffer, (...args) => resolve(args));
	});
	assert.equal(result[0], true);
	assert.equal(result.length, 1, "successful loads preserve the one-argument callback");
	assert.equal(setRomInput, buffer);
	assert.equal(setRomCalls, 1);

	let oversizedResult;
	gba.loadRomFromBuffer(
		{ byteLength: maximumRomSize + 1 },
		(result, error) => { oversizedResult = { result, error }; }
	);
	assert.equal(oversizedResult.result, false);
	assert.equal(oversizedResult.error.code, "GBA_ROM_TOO_LARGE");
	assert.equal(setRomCalls, 1, "oversized patched ROMs must fail before replacing the game");
});

test("real BIOS images must have the full 16 KiB address space", () => {
	const gba = Object.create(GBA.prototype);
	const loaded = [];
	 gba.mmu = {
		SIZE_BIOS: 0x4000,
		loadBios(...args) { loaded.push(args); }
	};

	assert.throws(
		() => gba.setBios(new ArrayBuffer(0x3fff), true),
		{ name: "RangeError", message: /exactly 16384 bytes/ }
	);
	assert.equal(loaded.length, 0);

	const bios = new ArrayBuffer(0x4000);
	assert.doesNotThrow(() => gba.setBios(bios, true));
	const stub = new ArrayBuffer(165);
	assert.doesNotThrow(() => gba.setBios(stub));
	assert.deepEqual(loaded, [[bios, true], [stub, undefined]]);
});

test("Serializer round-trips nested save-state data through its public API", async () => {
	const blob = Serializer.serialize({
		version: 2,
		enabled: true,
		cpu: { cycles: 123456, mode: "ARM", bankedRegisters: [[1, 2], []] }
	});
	const state = Serializer.deserealizeStream(
		new DataView(await blob.arrayBuffer()),
		new Pointer()
	);

	assert.equal(Serializer.TYPE, "application/octet-stream");
	assert.ok(blob.size > 0);
	assert.equal(state.version, 2);
	assert.equal(state.enabled, true);
	assert.equal(state.cpu.cycles, 123456);
	assert.equal(state.cpu.mode, "ARM");
	assert.deepEqual(
		Array.from(state.cpu.bankedRegisters, (registers) => Array.from(registers)),
		[[1, 2], []]
	);
});

test("Serializer preserves nulls and binary blobs when imported states are saved again", async () => {
	const source = Object.create(null);
	Object.defineProperty(source, "__proto__", {
		configurable: true,
		enumerable: true,
		value: { polluted: true },
		writable: true
	});
	source.sio = { uart: { txShift: null, optional: undefined } };
	source.timing = {
		cycles: 0x100000001,
		signedRegister: -123456789,
		fractional: -0.25,
		negativeZero: -0
	};
	source.mmu = {
		ram: Serializer.prefix(Uint8Array.of(0xaa, 0x55).buffer),
		iram: Serializer.prefix(Uint8Array.of(0x12, 0x34).buffer),
		view: new Uint8Array([0x78, 0x9a])
	};

	const decode = async (blob) =>
		Serializer.deserealizeStream(
			new DataView(await blob.arrayBuffer()),
			new Pointer()
		);
	const importedState = await decode(Serializer.serialize(source));
	assert.equal(importedState.sio.uart.txShift, null);
	assert.equal(importedState.sio.uart.optional, undefined);
	assert.equal(importedState.timing.cycles, 0x100000001);
	assert.equal(importedState.timing.signedRegister, -123456789);
	assert.equal(importedState.timing.fractional, -0.25);
	assert.equal(Object.is(importedState.timing.negativeZero, -0), true);
	assert.equal(Object.prototype.polluted, undefined);
	assert.equal(Object.getPrototypeOf(importedState).polluted, undefined);
	assert.equal(Object.prototype.hasOwnProperty.call(importedState, "__proto__"), true);
	assert.equal(importedState.__proto__.polluted, true);
	assert.equal(new Uint8Array(importedState.mmu.ram)[0], 0xaa);

	const savedAgain = await decode(Serializer.serialize(importedState));
	assert.deepEqual(Array.from(new Uint8Array(savedAgain.mmu.ram)), [0xaa, 0x55]);
	assert.deepEqual(Array.from(new Uint8Array(savedAgain.mmu.iram)), [0x12, 0x34]);
	assert.deepEqual(Array.from(new Uint8Array(savedAgain.mmu.view)), [0x78, 0x9a]);
	assert.equal(savedAgain.sio.uart.txShift, null);
});

test("oversized save-state blobs are rejected before file reads", () => {
	const previousReader = context.FileReader;
	let reads = 0;
	context.FileReader = class FileReaderTest {
		readAsArrayBuffer() { ++reads; }
		readAsDataURL() { ++reads; }
	};
	try {
		const errors = [];
		const tooLarge = { size: Serializer.MAX_STATE_FILE_BYTES + 1 };
		Serializer.deserialize(tooLarge, (_result, error) => errors.push(error));
		Serializer.deserializePNG(tooLarge, (_result, error) => errors.push(error));

		assert.equal(reads, 0);
		assert.equal(errors.length, 2);
		assert.ok(errors.every((error) => error && error.name === "RangeError"));
		assert.ok(errors.every((error) => /16 MiB safety limit/.test(error.message)));
	} finally {
		context.FileReader = previousReader;
	}
});

test("PNG save-state decoding rejects oversized dimensions before canvas allocation", () => {
	const previousReader = context.FileReader;
	const previousDocument = context.document;
	let canvasAllocations = 0;
	context.FileReader = class FileReaderTest {
		readAsDataURL() {
			this.onload({ target: { result: "data:image/png;base64,large" } });
		}
	};
	context.document = {
		createElement(name) {
			if (name === "img") {
				return {
					naturalWidth: Serializer.MAX_STATE_IMAGE_PIXELS + 1,
					naturalHeight: 1,
					setAttribute(_attribute, _value) { this.onload(); }
				};
			}
			++canvasAllocations;
			throw new Error("Canvas allocation should not be reached");
		}
	};
	try {
		let result;
		let error;
		Serializer.deserializePNG(new Blob(["png"]), (value, failure) => {
			result = value;
			error = failure;
		});

		assert.equal(result, null);
		assert.equal(canvasAllocations, 0);
		assert.equal(error && error.name, "RangeError");
		assert.match(error.message, /4 million pixel safety limit/);
	} finally {
		context.FileReader = previousReader;
		context.document = previousDocument;
	}
});

test("PNG save-state decoding waits until the image has loaded", async () => {
	const serialized = new Uint8Array(
		await Serializer.serialize({ version: 3, cpu: { cycles: 87 } }).arrayBuffer()
	);
	const pixelCount = Math.ceil(serialized.length / 3);
	const encodedPixels = new Uint8ClampedArray(pixelCount * 4);
	for (let pixel = 0; pixel < pixelCount; ++pixel) {
		const source = pixel * 3;
		const target = pixel * 4;
		encodedPixels[target] = serialized[source] || 0;
		encodedPixels[target + 1] = serialized[source + 1] || 0;
		encodedPixels[target + 2] = serialized[source + 2] || 0;
	}

	class FakeFileReader {
		readAsDataURL() {
			this.onload({ target: { result: "data:image/png;base64,test" } });
		}
		readAsArrayBuffer(blob) {
			blob.arrayBuffer().then((result) => {
				this.onload({ target: { result } });
			});
		}
	}
	class FakeImage {
		width = 0;
		height = 0;
		setAttribute(name) {
			if (name == "src") {
				this.width = pixelCount;
				this.height = 1;
				this.onload();
			}
		}
	}
	class FakeCanvas {
		width = 0;
		height = 0;
		setAttribute(name, value) {
			this[name] = Number(value);
		}
		getContext() {
			return {
				drawImage() {},
				getImageData: (_x, _y, width, height) => {
					assert.equal(width, pixelCount);
					assert.equal(height, 1);
					return { data: encodedPixels };
				}
			};
		}
	}

	const previousReader = context.FileReader;
	const previousDocument = context.document;
	context.FileReader = FakeFileReader;
	context.document = {
		createElement(name) {
			return name == "img" ? new FakeImage() : new FakeCanvas();
		}
	};
	try {
		const state = await new Promise((resolve, reject) => {
			try {
				Serializer.deserializePNG(new Blob(["png"]), resolve);
			} catch (error) {
				reject(error);
			}
		});
		assert.equal(state.version, 3);
		assert.equal(state.cpu.cycles, 87);
	} finally {
		context.FileReader = previousReader;
		context.document = previousDocument;
	}
});

test("PNG save-state encoding preserves nested emulator state", async () => {
	const imageUrl = "data:image/png;base64,saved-state";
	const encodedImages = new Map();
	const screenshot = new Uint8ClampedArray([
		12, 24, 36, 255, 48, 60, 72, 255,
		84, 96, 108, 255, 120, 132, 144, 255
	]);
	class FakeFileReader {
		readAsArrayBuffer(blob) {
			blob.arrayBuffer().then((result) => {
				this.onload({ target: { result } });
			});
		}
		readAsDataURL() {
			this.onload({ target: { result: imageUrl } });
		}
	}
	class FakeImage {
		setAttribute(name, value) {
			if (name == "src") {
				const stored = encodedImages.get(value);
				this.width = this.naturalWidth = stored.width;
				this.height = this.naturalHeight = stored.height;
				this.pixels = stored.pixels;
				this.onload();
			}
		}
	}
	class FakeCanvas {
		width = 0;
		height = 0;
		pixels = null;
		setAttribute(name, value) {
			this[name] = Number(value);
		}
		getContext() {
			const canvas = this;
			let image = null;
			return {
				createImageData(width, height) {
					return { data: new Uint8ClampedArray(width * height * 4) };
				},
				putImageData(imageData) {
					canvas.pixels = imageData.data.slice(
						0,
						canvas.width * canvas.height * 4
					);
				},
				drawImage(source) {
					image = source;
				},
				getImageData(_x, _y, width, height) {
					if (image) {
						assert.equal(image.width, width);
						assert.equal(image.height, height);
						return { data: image.pixels };
					}
					return { data: screenshot };
				}
			};
		}
		toDataURL() {
			encodedImages.set(imageUrl, {
				width: this.width,
				height: this.height,
				pixels: this.pixels
			});
			return imageUrl;
		}
	}

	const previousReader = context.FileReader;
	const previousDocument = context.document;
	context.FileReader = FakeFileReader;
	context.document = {
		createElement(name) {
			return name == "img" ? new FakeImage() : new FakeCanvas();
		}
	};
	try {
		const savedUrl = await new Promise((resolve) => {
			Serializer.serializePNG(
				Serializer.serialize({ version: 4, cpu: { cycles: 9901 } }),
				{
					width: 2,
					height: 2,
					getContext() {
						return { getImageData: () => ({ data: screenshot }) };
					}
				},
				resolve
			);
		});
		assert.equal(savedUrl, imageUrl);
		const state = await new Promise((resolve, reject) => {
			Serializer.deserializePNG(new Blob(["png"]), (result, error) => {
				if (error) {
					reject(error);
				} else {
					resolve(result);
				}
			});
		});
		assert.equal(state.version, 4);
		assert.equal(state.cpu.cycles, 9901);
	} finally {
		context.FileReader = previousReader;
		context.document = previousDocument;
	}
});

function softwareInterruptHarness() {
	const base = 0x02000000;
	const bytes = new Uint8Array(0x10000);
	const mmu = {
		SIZE_BIOS: 0x4000,
		HLE_BIOS_NOP_CALL: 0x00dc,
		SIZE_WORKING_RAM: 0x40000,
		SIZE_WORKING_IRAM: 0x8000,
		REGION_WORKING_RAM: 2,
		REGION_WORKING_IRAM: 3,
		BASE_OFFSET: 24,
		OFFSET_MASK: 0xffffff,
		bios: { real: false },
		loadU8(address) { return bytes[(address - base) & 0xffff]; },
		loadU16(address) {
			const offset = (address - base) & 0xffff;
			return bytes[offset] | (bytes[(offset + 1) & 0xffff] << 8);
		},
		load16(address) {
			return (this.loadU16(address) << 16) >> 16;
		},
		load32(address) {
			const offset = (address - base) & 0xffff;
			return (
				bytes[offset] |
				(bytes[(offset + 1) & 0xffff] << 8) |
				(bytes[(offset + 2) & 0xffff] << 16) |
				(bytes[(offset + 3) & 0xffff] << 24)
			);
		},
		store8(address, value) { bytes[(address - base) & 0xffff] = value; },
		store16(address, value) {
			const offset = (address - base) & 0xffff;
			bytes[offset] = value;
			bytes[(offset + 1) & 0xffff] = value >>> 8;
		},
		store32(address, value) {
			this.store16(address, value);
			this.store16(address + 2, value >>> 16);
		}
	};
	const cpu = {
		gprs: new Int32Array(16),
		mmu,
		SP: 13,
		MODE_SUPERVISOR: 0x13,
		MODE_IRQ: 0x12,
		MODE_SYSTEM: 0x1f,
		switchMode() {}
	};
	const warnings = [];
	const core = { mmu, WARN(message) { warnings.push(message); } };
	const irq = new IRQ();
	irq.cpu = cpu;
	irq.core = core;
	const io = {
		SOUNDBIAS: 0x88,
		DMA1CNT_HI: 0xc6,
		DMA2CNT_HI: 0xd2,
		registers: new Uint16Array(0x100),
		writes: [],
		loadU16(offset) { return this.registers[offset >> 1]; },
		store16(offset, value) {
			this.writes.push([offset, value]);
			this.registers[offset >> 1] = value;
		}
	};
	irq.io = io;
	return { irq, cpu, mmu, bytes, base, io, warnings };
}

function timedDivisionHarness(nextEvent) {
	const { irq, cpu } = softwareInterruptHarness();
	cpu.PC = 15;
	cpu.instructionWidth = 4;
	cpu.MODE_SYSTEM = 0x1f;
	cpu.MODE_IRQ = 0x12;
	cpu.MODE_ARM = 0;
	cpu.mode = cpu.MODE_SYSTEM;
	cpu.execMode = cpu.MODE_ARM;
	cpu.cycles = 0;
	cpu.gprs[cpu.PC] = 0x1008;
	cpu.raiseIRQ = function () {
		this.mode = this.MODE_IRQ;
		this.execMode = this.MODE_ARM;
		this.cpsrI = true;
		this.gprs[this.PC] = 0x1c;
	};
	irq.core.ASSERT = (condition, message) => assert.ok(condition, message);
	irq.dma = [0, 1, 2, 3].map(() => ({ doIrq: false, nextIRQ: 0 }));
	irq.timers = [0, 1, 2, 3].map(() => ({ enable: false, countUp: false }));
	irq.timersEnabled = 0;
	irq.enable = true;
	irq.enabledIRQs = irq.MASK_VBLANK;
	irq.video = {
		nextEvent,
		updateTimers() {
			if (cpu.cycles >= this.nextEvent && this.nextEvent !== Infinity) {
				this.nextEvent = Infinity;
				irq.raiseIRQ(irq.IRQ_VBLANK);
			}
		}
	};
	irq.audio = { enabled: false, updateTimers() {} };
	irq.nextEvent = nextEvent;
	return { irq, cpu };
}

function saveMemoryMmu(saveMarker, productCode, keypad, gpioMarker = "") {
	const mmu = new MMU();
	mmu.cpu = { gprs: [], PC: 15, instructionWidth: 4 };
	mmu.core = {
		io: {
			DMA0CNT_HI: 0,
			DMA1CNT_HI: 0,
			DMA2CNT_HI: 0,
			DMA3CNT_HI: 0
		},
		irq: { dma: [{}, {}, {}, { count: 0, enable: false }] }
	};
	if (keypad) {
		mmu.core.keypad = keypad;
	}
	mmu.clear();

	const rom = new ArrayBuffer(0x200);
	const view = new DataView(rom);
	view.setUint8(0xb2, 0x96);
	if (productCode) {
		for (let index = 0; index < productCode.length && index < 4; ++index) {
			view.setUint8(0xac + index, productCode.charCodeAt(index));
		}
	}
	for (let index = 0; index < saveMarker.length; ++index) {
		view.setUint8(0xe4 + index, saveMarker.charCodeAt(index));
	}
	for (let index = 0; index < gpioMarker.length; ++index) {
		view.setUint8(0x180 + index, gpioMarker.charCodeAt(index));
	}
	mmu.loadRom(rom, true);
	return mmu;
}

test("invalid save-state cartridge data is rejected before changing live memory", () => {
	const mmu = saveMemoryMmu("SRAM_V");
	const ram = mmu.memory[mmu.REGION_WORKING_RAM].buffer;
	const iram = mmu.memory[mmu.REGION_WORKING_IRAM].buffer;
	new Uint8Array(ram)[0] = 0xa1;
	new Uint8Array(iram)[0] = 0xb2;
	mmu.save.bytes[0] = 0xc3;

	const zeroRam = new ArrayBuffer(ram.byteLength);
	const zeroIram = new ArrayBuffer(iram.byteLength);
	const baseState = {
		ram: zeroRam,
		iram: zeroIram,
		savedata: { type: "flash", data: new ArrayBuffer(mmu.save.buffer.byteLength) }
	};
	assert.throws(() => mmu.defrost(baseState), /does not match/);
	assert.equal(new Uint8Array(mmu.memory[mmu.REGION_WORKING_RAM].buffer)[0], 0xa1);
	assert.equal(new Uint8Array(mmu.memory[mmu.REGION_WORKING_IRAM].buffer)[0], 0xb2);
	assert.equal(mmu.save.bytes[0], 0xc3);

	assert.throws(
		() => mmu.defrost({
			ram: zeroRam,
			iram: zeroIram,
			savedata: { type: "sram", data: new ArrayBuffer(1) }
		}),
		/unexpected size/
	);
	assert.equal(new Uint8Array(mmu.memory[mmu.REGION_WORKING_RAM].buffer)[0], 0xa1);
	assert.equal(mmu.save.bytes[0], 0xc3);

	const gba = Object.create(GBA.prototype);
	let froze = false;
	gba.mmu = mmu;
	gba.freeze = () => { froze = true; return {}; };
	gba.defrost = () => { throw new Error("invalid state reached defrost"); };
	assert.throws(() => gba.restoreState({ mmu: baseState }), /does not match/);
	assert.equal(froze, false);

	let cpuMutated = false;
	const directGba = Object.create(GBA.prototype);
	directGba.mmu = mmu;
	directGba.cpu = { defrost() { cpuMutated = true; } };
	assert.throws(
		() => directGba.defrost({ mmu: baseState }),
		/does not match/
	);
	assert.equal(cpuMutated, false);
});

test("a failed full restore rolls back RAM and battery data synchronously", () => {
	const mmu = saveMemoryMmu("SRAM_V");
	new Uint8Array(mmu.memory[mmu.REGION_WORKING_RAM].buffer)[0] = 0x21;
	mmu.save.bytes[0] = 0x43;
	const restoreError = new Error("video state rejected");
	const gba = Object.create(GBA.prototype);
	let cpuValue = 7;
	let videoValue = 11;
	Object.assign(gba, {
		mmu,
		cpu: {
			freeze() { return { value: cpuValue }; },
			defrost(state) { cpuValue = state.value; }
		},
		video: {
			freeze() { return { value: videoValue, fail: false }; },
			defrost(state) {
				videoValue = state.value;
				if (state.fail) {
					videoValue = -1;
					throw restoreError;
				}
			}
		},
		irq: {
			stopped: false,
			freeze() { return {}; },
			defrost() {},
			pollNextEvent() {}
		},
		io: {
			SOUNDBIAS: 0,
			registers: new Uint16Array(1),
			freeze() { return {}; },
			defrost() {}
		},
		sio: { freeze() { return {}; }, defrost() {} },
		audio: { freeze() { return {}; }, defrost() {}, pause() {} },
		running: false,
		paused: true
	});

	const target = gba.freeze(true);
	target.cpu.value = 99;
	target.mmu.ram = new ArrayBuffer(mmu.SIZE_WORKING_RAM);
	target.mmu.savedata.data = new ArrayBuffer(mmu.save.buffer.byteLength);
	target.video.value = 99;
	target.video.fail = true;
	assert.throws(() => gba.restoreState(target), (error) => error === restoreError);
	assert.equal(restoreError.stateRestoreRollbackFailed, undefined);
	assert.equal(cpuValue, 7);
	assert.equal(videoValue, 11);
	assert.equal(new Uint8Array(mmu.memory[mmu.REGION_WORKING_RAM].buffer)[0], 0x21);
	assert.equal(mmu.save.bytes[0], 0x43);
});

test("short cartridge images are rejected without throwing while reading the header", () => {
	const mmu = new MMU();
	for (const size of [0, 0xb2, 0xb3, 0xbf]) {
		const rom = new ArrayBuffer(size);
		if (size > 0xb2) {
			new DataView(rom).setUint8(0xb2, 0x96);
		}
		assert.doesNotThrow(() => {
			assert.equal(mmu.loadRom(rom, true), null);
		});
	}
	const invalid = new ArrayBuffer(0xc0);
	assert.equal(mmu.isValidRom(invalid), false);
	assert.equal(mmu.loadRom(invalid, true), null);
	assert.equal(mmu.isValidRom(new Uint8Array(0xc0)), false);
	new DataView(invalid).setUint8(0xb2, 0x96);
	assert.equal(mmu.isValidRom(invalid), true);
	const oversized = new ArrayBuffer(mmu.MAX_ROM_SIZE + 1);
	new DataView(oversized).setUint8(0xb2, 0x96);
	assert.equal(mmu.isValidRom(oversized), false);
});

test("cartridge ROM reads past the image return the open-bus address pattern", () => {
	const mmu = new MMU();
	mmu.cpu = { gprs: new Int32Array(16), PC: 15, instructionWidth: 4 };
	mmu.core = {
		io: {
			DMA0CNT_HI: 0,
			DMA1CNT_HI: 0,
			DMA2CNT_HI: 0,
			DMA3CNT_HI: 0
		},
		irq: { dma: [{}, {}, {}, { count: 0, enable: false }] }
	};
	mmu.clear();

	const romSize = 0x00200000;
	const rom = new ArrayBuffer(romSize);
	const romView = new DataView(rom);
	romView.setUint8(0xb2, 0x96);
	romView.setUint32(0x100, 0x89abcdef, true);
	mmu.loadRom(rom, false);

	const base = mmu.BASE_CART0;
	const address = base + romSize;
	const byteAddress = address + 0x100;
	const byteOffset = byteAddress & mmu.OFFSET_MASK;
	const expectedByte =
		((byteOffset >>> 1) >>> ((byteOffset & 1) << 3)) & 0xff;
	const halfwordAddress = address + 0x10000;
	const halfwordOffset = halfwordAddress & mmu.OFFSET_MASK;
	const expectedHalfword = (halfwordOffset >>> 1) & 0xffff;
	const alignedOffset = byteOffset & ~3;
	const expectedWord =
		((alignedOffset >>> 1) & 0xffff) |
		((((alignedOffset + 2) >>> 1) & 0xffff) << 16);

	assert.equal(mmu.loadU8(base + 0xb2), 0x96);
	assert.equal(mmu.load32(base + 0x100), 0x89abcdef | 0);
	assert.equal(
		mmu.load32(base + 0x101),
		((0x89abcdef >>> 8) | (0x89abcdef << 24)) | 0
	);
	assert.equal(mmu.loadU8(byteAddress), expectedByte);
	assert.equal(
		mmu.load8(byteAddress),
		expectedByte > 0x7f ? expectedByte - 0x100 : expectedByte
	);
	assert.equal(mmu.load16(halfwordAddress), -0x8000);
	assert.equal(mmu.loadU16(halfwordAddress), expectedHalfword);
	assert.equal(mmu.load16(halfwordAddress + 1), -0x80);
	assert.equal(mmu.load32(byteAddress), expectedWord | 0);
	assert.equal(
		mmu.load32(byteAddress + 1),
		((expectedWord >>> 8) | (expectedWord << 24)) | 0
	);
});

test("1 MiB cartridges mirror through the first 4 MiB of the ROM window", () => {
	const mmu = new MMU();
	mmu.cpu = { gprs: new Int32Array(16), PC: 15, instructionWidth: 4 };
	mmu.core = {
		io: {
			DMA0CNT_HI: 0,
			DMA1CNT_HI: 0,
			DMA2CNT_HI: 0,
			DMA3CNT_HI: 0
		},
		irq: { dma: [{}, {}, {}, { count: 0, enable: false }] }
	};
	mmu.clear();

	const rom = new ArrayBuffer(0x00100000);
	const view = new DataView(rom);
	view.setUint8(0xb2, 0x96);
	view.setUint32(0x100, 0x89abcdef, true);
	view.setUint8(0x000fffff, 0x7e);
	mmu.loadRom(rom, false);

	const base = mmu.BASE_CART0;
	for (const mirror of [0, 0x00100000, 0x00200000, 0x00300000]) {
		assert.equal(mmu.loadU8(base + mirror + 0xb2), 0x96);
		assert.equal(mmu.load32(base + mirror + 0x100), 0x89abcdef | 0);
	}
	assert.equal(mmu.loadU8(base + 0x003fffff), 0x7e);

	const beyondMirror = base + 0x00400000;
	const offset = beyondMirror & mmu.OFFSET_MASK;
	const openBusByte = ((offset >>> 1) >>> ((offset & 1) << 3)) & 0xff;
	assert.equal(mmu.loadU8(beyondMirror), openBusByte);
});

test("SRAM mirrors safely and emulates its 8-bit data bus", () => {
	const mmu = saveMemoryMmu("SRAM_V");
	const e = mmu.BASE_CART_SRAM;
	const f = mmu.BASE_CART_SRAM_MIRROR;

	assert.equal(mmu.memory[mmu.REGION_CART_SRAM_MIRROR], mmu.save);
	mmu.store8(e + 0x00ffff, 0x5a);
	assert.equal(mmu.loadU8(e + 0x007fff), 0x5a);
	assert.equal(mmu.loadU8(f + 0x00ffff), 0x5a);

	mmu.store16(f + 0x20, 0x1234);
	mmu.store16(e + 0x21, 0x1234);
	mmu.store32(f + 0x22, 0xa1b2c3d4);
	assert.equal(mmu.loadU8(e + 0x20), 0x34);
	assert.equal(mmu.loadU8(e + 0x21), 0x12);
	assert.equal(mmu.loadU8(e + 0x22), 0xb2);
	assert.equal(mmu.loadU8(e + 0x23), 0xff);
	assert.equal(mmu.loadU16(e + 0x22), 0xb2b2);
	assert.equal(mmu.load32(e + 0x22), 0xb2b2b2b2 | 0);
	assert.equal(mmu.load16(e + 0x22), 0xffffb2b2 | 0);

	mmu.adjustTimings(0x0003);
	assert.equal(mmu.waitstates[mmu.REGION_CART_SRAM_MIRROR], 8);
	assert.equal(
		mmu.waitstatesSeq32[mmu.REGION_CART_SRAM_MIRROR],
		mmu.waitstatesSeq32[mmu.REGION_CART_SRAM]
	);
});

test("forced no-save cartridges expose an open-bus save region", () => {
	const mmu = saveMemoryMmu("", "AI2E");
	assert.equal(mmu.save, null);
	for (const address of [mmu.BASE_CART_SRAM, mmu.BASE_CART_SRAM_MIRROR]) {
		assert.equal(mmu.loadU8(address), 0xff);
		assert.equal(mmu.loadU16(address), 0xffff);
		assert.equal(mmu.load32(address), -1);
		mmu.store8(address, 0x12);
		assert.equal(mmu.loadU8(address), 0xff);
	}
});

test("ROM save signature detection keeps the earliest complete marker", () => {
	assert.equal(saveMemoryMmu("EEPROM_V SRAM_V").cart.saveType, "EEPROM_V");
	assert.equal(saveMemoryMmu("SRAM_V EEPROM_V").cart.saveType, "SRAM_V");
	assert.equal(saveMemoryMmu("EEPROM_").cart.saveType, null);
});

test("unknown cartridges auto-detect SRAM, Flash, and EEPROM bus access", () => {
	const sram = saveMemoryMmu("", "ZZZZ");
	assert.equal(sram.cart.autoDetectSaveType, true);
	assert.equal(sram.save, null);
	assert.equal(sram.loadU8(sram.BASE_CART_SRAM), 0xff);
	assert.ok(sram.save instanceof SRAMSavedata);
	assert.equal(sram.cart.saveType, "SRAM_V");
	assert.equal(sram.memory[sram.REGION_CART_SRAM_MIRROR], sram.save);

	const flash = saveMemoryMmu("", "ZZZZ");
	flash.store8(0x0e005555, 0xaa);
	assert.ok(flash.save instanceof FlashSavedata);
	assert.equal(flash.cart.saveType, "FLASH512_V");
	assert.equal(flash.save.first, 0xaa);

	for (const address of [0x0e015555, 0x0f005555]) {
		const mirroredWrite = saveMemoryMmu("", "ZZZZ");
		mirroredWrite.store8(address, 0xaa);
		assert.ok(mirroredWrite.save instanceof SRAMSavedata);
		assert.equal(mirroredWrite.cart.saveType, "SRAM_V");
	}

	const eeprom = saveMemoryMmu("", "ZZZZ");
	eeprom.store16(0x0d000000, 1);
	assert.ok(eeprom.save instanceof EEPROMSavedata);
	assert.equal(eeprom.cart.saveType, "EEPROM_V");
	assert.equal(eeprom.save.command, eeprom.save.COMMAND_PENDING);
});

test("unknown cartridges keep forced no-save overrides disabled from autodetection", () => {
	const mmu = saveMemoryMmu("", "AI2E");
	assert.equal(mmu.cart.autoDetectSaveType, false);
	mmu.loadU8(mmu.BASE_CART_SRAM);
	mmu.store8(mmu.BASE_CART_SRAM, 0x42);
	assert.equal(mmu.save, null);
});

test("e-Reader serial writes are not mistaken for EEPROM detection", () => {
	const mmu = saveMemoryMmu("", "ZZZZ");
	const writes = [];
	mmu.cart.ereader = {
		write(address, value) { writes.push([address, value]); }
	};

	mmu.store16(0x0df80000, 0x1234);
	mmu.store32(0x0df80004, 0x56789abc);
	assert.equal(mmu.save, null);
	assert.deepEqual(writes, [
		[0x0df80000, 0x1234],
		[0x00f80004, 0x9abc],
		[0x00f80006, 0x5678]
	]);
});

test("unmarked cartridge save files can select a save type before gameplay", () => {
	for (const [size, expectedType, Savedata] of [
		[0x200, "EEPROM_V", EEPROMSavedata],
		[0x2000, "EEPROM_V", EEPROMSavedata],
		[0x8000, "SRAM_V", SRAMSavedata],
		[0x10000, "FLASH512_V", FlashSavedata],
		[0x20000, "FLASH1M_V", FlashSavedata]
	]) {
		const mmu = saveMemoryMmu("", "ZZZZ");
		assert.equal(mmu.detectCartridgeSaveTypeFromSize(size), true, size.toString(16));
		assert.equal(mmu.cart.autoDetectSaveType, false);
		assert.equal(mmu.cart.saveType, expectedType);
		assert.ok(mmu.save instanceof Savedata);
	}

	const rtc = saveMemoryMmu("", "ZZZZ", null, "SIIRTC_V");
	assert.equal(rtc.detectCartridgeSaveTypeFromSize(0x8010), true);
	assert.equal(rtc.cart.saveType, "SRAM_V");
});

test("known retail product codes override missing or conflicting save markers", () => {
	const overrides = [
		[
			"FLASH512_V",
			[
				"AWRE", "AWRP", "AW2E", "AW2P", "AFXE", "AGFE",
				"BLJJ", "BLJK", "BLVJ", "BR4J"
			]
		],
		[
			"FLASH1M_V",
			[
				"BFTJ", "BGWJ", "BPEJ", "BPEE", "BPEP", "BPEI", "BPES",
				"BPED", "BPEF", "AXVJ", "AXVE", "AXVP", "AXVI", "AXVS",
				"AXVD", "AXVF", "AXPJ", "AXPE", "AXPP", "AXPI", "AXPS",
				"AXPD", "AXPF", "B24E", "B24P", "BPRJ", "BPRE", "BPRP",
				"BPRI", "BPRS", "BPRD", "BPRF", "BPGJ", "BPGE", "BPGP",
				"BPGI", "BPGS", "BPGD", "BPGF", "BKAJ", "AX4J", "AX4E",
				"AX4P", "PEAJ", "PSAJ", "PSAE"
			]
		],
		[
			"EEPROM_V",
			[
				"U3IJ", "U3IE", "U3IP", "U32J", "U32E", "U32P", "U33J",
				"AC8J", "AC8E", "AC8P", "BDKJ", "ALGP", "ALFJ", "ALFE",
				"ALFP", "BDBE", "BDBP", "KHPJ", "BSME", "AR8E", "AROP",
				"AA2J", "AA2E", "A3AJ", "A3AE", "A3AP", "ALUE", "ALUP",
				"BUHJ", "KYGJ", "KYGE", "KYGP", "TCHK"
			]
		],
		[
			"SRAM_V",
			["V49J", "V49E", "V49P", "2GBP", "AREE", "AZCE", "RZWJ", "RZWE", "RZWP"]
		],
		["NONE", ["AI2E", "AI2P", "ASLE", "ASLF", "A2YE"]]
	];

	for (const [saveType, productCodes] of overrides) {
		for (const productCode of productCodes) {
			const mmu = saveMemoryMmu("SRAM_V", productCode);
			assert.equal(
				mmu.cart.saveType,
				saveType === "NONE" ? null : saveType,
				productCode
			);
			assert.equal(mmu.save !== null, saveType !== "NONE", productCode);
		}
	}

	assert.equal(saveMemoryMmu("", "F001").cart.saveType, "EEPROM_V");
	assert.ok(saveMemoryMmu("", "F001").save instanceof EEPROMSavedata);
});

test("versioned fast-SRAM markers map to standard 32 KiB SRAM", () => {
	for (const marker of ["SRAM_F_V", "SRAM_F_V103"]) {
		const mmu = saveMemoryMmu(marker);
		assert.equal(mmu.cart.saveType, "SRAM_F_V");
		assert.ok(mmu.save instanceof SRAMSavedata);
		assert.equal(mmu.save.buffer.byteLength, 0x8000);
	}
});

test("save-less cartridges can advance frames without save-state dereferences", () => {
	const gba = Object.create(GBA.prototype);
	const mmu = saveMemoryMmu("");
	let steps = 0;
	gba.mmu = mmu;
	gba.step = () => {
		++steps;
	};
	gba.seenSave = false;

	assert.doesNotThrow(() => gba.advanceFrame());
	assert.equal(steps, 1);
	assert.equal(mmu.saveNeedsFlush(), false);
	assert.doesNotThrow(() => mmu.flushSave());
	assert.doesNotThrow(() => gba.storeSavedata());
});

test("imported save data is normalized to the cartridge's mapped chip size", () => {
	const mmu = saveMemoryMmu("SRAM_V");
	const shortSave = new Uint8Array(0x100);
	shortSave[0] = 0x5a;
	assert.throws(
		() => mmu.loadSavedata(shortSave.buffer),
		{ name: "RangeError", message: /too small/ }
	);
	assert.equal(mmu.save.buffer.byteLength, mmu.SIZE_CART_SRAM);
	assert.equal(mmu.save.writePending, false);
	assert.doesNotThrow(() => mmu.save.loadU8(mmu.SIZE_CART_SRAM - 1));

	const oversizedSave = new Uint8Array(mmu.SIZE_CART_SRAM + 0x100);
	oversizedSave[mmu.SIZE_CART_SRAM - 1] = 0xa5;
	oversizedSave[mmu.SIZE_CART_SRAM] = 0x3c;
	mmu.loadSavedata(oversizedSave.buffer);
	assert.equal(mmu.save.buffer.byteLength, mmu.SIZE_CART_SRAM);
	assert.equal(mmu.save.loadU8(mmu.SIZE_CART_SRAM - 1), 0xa5);
});

test("512-byte EEPROM saves fit the full cartridge backing without out-of-bounds reads", () => {
	const mmu = saveMemoryMmu("EEPROM_V");
	const save = new Uint8Array(0x200);
	save[0x1ff] = 0x7e;
	mmu.loadSavedata(save.buffer);
	assert.equal(mmu.save.buffer.byteLength, mmu.SIZE_CART_EEPROM);
	assert.equal(mmu.save.exportSize, 0x200);
	assert.equal(mmu.save.view.getUint8(0x1ff), 0x7e);
	assert.equal(mmu.save.view.getUint8(0x200), 0xff);
	assert.equal(mmu.save.view.getUint8(0x1fff), 0xff);
	assert.doesNotThrow(() => mmu.save.view.getUint8(0x1fff));
	assert.equal(mmu.save.realSize, 0);
});

test("EEPROM read and write commands select the matching raw save export size", () => {
	for (const [dmaCount, commandBit, expectedSize, addressBits] of [
		[9, 1, 0x200, 6],
		[73, 0, 0x200, 6],
		[13, 1, 0x2000, 10],
		[77, 0, 0x2000, 10]
	]) {
		const mmu = saveMemoryMmu("EEPROM_V");
		const save = mmu.save;
		save.dma.count = dmaCount;
		save.store16(0, 1);
		save.store16(0, commandBit);
		assert.equal(save.realSize, expectedSize);
		assert.equal(save.addressBits, addressBits);
		assert.equal(save.exportSize, expectedSize);
	}
});

test("EEPROM DMA protocol round-trips the final block of both save sizes", () => {
	for (const [writeCount, readCount, addressBits, block] of [
		[73, 9, 6, 0x3f],
		[77, 13, 10, 0x3ff]
	]) {
		const eeprom = saveMemoryMmu("EEPROM_V").save;
		const payload = [0x12, 0x80, 0x00, 0xff, 0x5a, 0xc3, 0x01, 0x7e];
		const sendBits = (bits) => {
			for (const bit of bits) {
				eeprom.store16(0, bit);
			}
		};
		const address = Array.from({ length: addressBits }, (_, index) =>
			(block >>> (addressBits - index - 1)) & 1
		);
		const payloadBits = payload.flatMap((byte) =>
			Array.from({ length: 8 }, (_, index) => (byte >>> (7 - index)) & 1)
		);

		eeprom.dma.count = writeCount;
		sendBits([1, 0, ...address, ...payloadBits, 0]);
		assert.equal(eeprom.realSize, writeCount === 73 ? 0x200 : 0x2000);
		assert.deepEqual(
			Array.from(eeprom.bytes.slice(block * 8, block * 8 + 8)),
			payload
		);
		assert.equal(eeprom.writePending, true);

		eeprom.dma.count = readCount;
		sendBits([1, 1, ...address, 0]);
		assert.equal(eeprom.command, eeprom.COMMAND_READ);
		assert.equal(eeprom.loadU16(0), 1, "disabled DMA reads idle high");
		eeprom.dma.enable = true;
		const readBits = Array.from({ length: 68 }, () => eeprom.loadU16(0));
		assert.deepEqual(readBits.slice(0, 4), [0, 0, 0, 0]);
		assert.deepEqual(readBits.slice(4), payloadBits);
		assert.equal(eeprom.command, eeprom.COMMAND_NULL);
	}
});

test("EEPROM write settling reports busy and then ready", () => {
	const mmu = saveMemoryMmu("EEPROM_V");
	const eeprom = mmu.save;
	mmu.cpu.cycles = 100;
	eeprom.dma.count = 73;
	const payload = [0x12, 0x80, 0x00, 0xff, 0x5a, 0xc3, 0x01, 0x7e];
	const bits = [1, 0, 0, 0, 0, 0, 0];
	for (const byte of payload) {
		for (let bit = 7; bit >= 0; --bit) {
			bits.push((byte >>> bit) & 1);
		}
	}
	bits.push(0);
	for (const bit of bits) {
		eeprom.store16(0, bit);
	}

	assert.equal(eeprom.busyUntil, 100 + eeprom.SETTLE_CYCLES);
	assert.equal(eeprom.loadU16(0), 0);
	mmu.cpu.cycles = eeprom.busyUntil - 1;
	assert.equal(eeprom.loadU16(0), 0);
	mmu.cpu.cycles = eeprom.busyUntil;
	assert.equal(eeprom.loadU16(0), 1);
	assert.equal(eeprom.busyUntil, 0);
});

test("invalid EEPROM DMA lengths stay bounded to the largest supported chip", () => {
	const eeprom = saveMemoryMmu("EEPROM_V").save;
	eeprom.dma.count = 85;
	eeprom.store16(0, 1);
	eeprom.store16(0, 0);

	assert.equal(eeprom.realSize, 0x2000);
	assert.equal(eeprom.addressBits, 10);
	assert.equal(eeprom.exportSize, 0x2000);
	assert.doesNotThrow(() => {
		for (let bit = 0; bit < 10 + 64 + 1; ++bit) {
			eeprom.store16(0, 1);
		}
	});
	eeprom.command = eeprom.COMMAND_WRITE;
	eeprom.commandBitsRemaining = 2;
	eeprom.writeAddress = eeprom.buffer.byteLength * 8;
	assert.doesNotThrow(() => eeprom.store16(0, 1));
	eeprom.command = eeprom.COMMAND_READ;
	eeprom.readBitsRemaining = 64;
	eeprom.readAddress = eeprom.buffer.byteLength * 8;
	eeprom.dma.enable = true;
	assert.equal(eeprom.loadU16(0), 1, "out-of-range read bits stay idle-high");
});

test("EEPROM save imports respect the detected cartridge geometry", () => {
	const smallEEPROM = saveMemoryMmu("EEPROM_V");
	smallEEPROM.save.realSize = 0x200;
	smallEEPROM.save.addressBits = 6;
	smallEEPROM.loadSavedata(new ArrayBuffer(0x2000));
	assert.equal(smallEEPROM.save.exportSize, 0x200);
	assert.equal(smallEEPROM.save.realSize, 0x200);

	const largeEEPROM = saveMemoryMmu("EEPROM_V");
	largeEEPROM.save.realSize = 0x2000;
	largeEEPROM.save.addressBits = 10;
	largeEEPROM.save.view.setUint8(0, 0x5a);
	const priorBytes = largeEEPROM.save.bytes.slice();
	assert.throws(
		() => largeEEPROM.loadSavedata(new ArrayBuffer(0x200)),
		/too small for this cartridge's 8192 byte save memory/
	);
	assert.equal(largeEEPROM.save.exportSize, 0x2000);
	assert.equal(largeEEPROM.save.realSize, 0x2000);
	assert.deepEqual(largeEEPROM.save.bytes, priorBytes, "rejected imports leave the old save intact");
});

test("replacing Flash and EEPROM saves resets partial cartridge commands", () => {
	const flash = new FlashSavedata(0x20000);
	flash.bank = flash.bank1;
	flash.idMode = true;
	flash.first = 0xaa;
	flash.second = 0x55;
	flash.command = flash.COMMAND_WRITE;
	flash.pendingCommand = flash.COMMAND_ERASE;
	flash.replaceData(new ArrayBuffer(0x20000));
	assert.equal(flash.bank, flash.bank0);
	assert.equal(flash.idMode, false);
	assert.equal(flash.first, 0);
	assert.equal(flash.second, 0);
	assert.equal(flash.command, 0);
	assert.equal(flash.pendingCommand, 0);
	assert.equal(flash.pageWriteBytesRemaining, 0);

	const atmel = new FlashSavedata(0x10000, true);
	atmel.command = atmel.COMMAND_WRITE;
	atmel.pageWriteBytesRemaining = 0x7f;
	atmel.replaceData(new ArrayBuffer(0x10000));
	assert.equal(atmel.isAtmel, true);
	assert.equal(atmel.command, 0);
	assert.equal(atmel.pageWriteBytesRemaining, 0);

	const eeprom = new EEPROMSavedata(0x2000, {
		core: { irq: { dma: [{}, {}, {}, { count: 9, enable: false }] } }
	});
	eeprom.realSize = 0x200;
	eeprom.addressBits = 6;
	eeprom.writeAddress = 17;
	eeprom.readAddress = 32;
	eeprom.readBitsRemaining = 4;
	eeprom.command = eeprom.COMMAND_READ;
	eeprom.commandBitsRemaining = 3;
	eeprom.replaceData(new ArrayBuffer(0x2000));
	assert.equal(eeprom.realSize, 0x200);
	assert.equal(eeprom.addressBits, 6);
	assert.equal(eeprom.writeAddress, 0);
	assert.equal(eeprom.readAddress, 0);
	assert.equal(eeprom.readBitsRemaining, 0);
	assert.equal(eeprom.command, eeprom.COMMAND_NULL);
	assert.equal(eeprom.commandBitsRemaining, 0);
});

test("EEPROM browser persistence stores only the detected raw save size", () => {
	const originalWindow = context.window;
	const localStorage = {};
	context.window = { localStorage };
	try {
		const mmu = saveMemoryMmu("EEPROM_V");
		mmu.save.exportSize = 0x200;
		mmu.cart.code = "TEST";
		const gba = Object.create(GBA.prototype);
		gba.mmu = mmu;
		gba.SYS_ID = "test.emulator";
		let storedCode = null;
		gba.onSavedataStored = (code) => { storedCode = code; };
		gba.encodeBase64 = (view) => "bytes:" + view.byteLength;
		assert.equal(gba.storeSavedata(), true);
		assert.equal(storedCode, "TEST");
		assert.equal(localStorage["test.emulator.TEST"], "bytes:512");
	} finally {
		context.window = originalWindow;
	}
});

test("battery persistence delegates to the browser adapter using raw byte buffers", () => {
	const originalWindow = context.window;
	context.window = {
		get localStorage() {
			throw new Error("core must not access browser storage through the adapter");
		}
	};
	try {
		const mmu = saveMemoryMmu("SRAM_V", "TEST");
		const gba = Object.create(GBA.prototype);
		let storedCode = "";
		let storedBytes = null;
		gba.mmu = mmu;
		gba.savedataStorage = {
			write(code, bytes) {
				storedCode = code;
				storedBytes = Uint8Array.from(bytes);
			},
			read(code) {
				assert.equal(code, "TEST");
				return storedBytes;
			}
		};
		gba.WARN = () => {};
		mmu.save.view.setUint8(0, 0x42);
		mmu.save.view.setUint8(mmu.save.buffer.byteLength - 1, 0x24);

		assert.equal(gba.storeSavedata(), true);
		assert.equal(storedCode, "TEST");
		assert.equal(storedBytes.byteLength, mmu.SIZE_CART_SRAM);
		new Uint8Array(mmu.save.buffer).fill(0);
		assert.equal(gba.retrieveSavedata(), true);
		assert.equal(mmu.save.view.getUint8(0), 0x42);
		assert.equal(
			mmu.save.view.getUint8(mmu.save.buffer.byteLength - 1),
			0x24
		);
	} finally {
		context.window = originalWindow;
	}
});

test("ROM-aware battery persistence uses the resolved full ROM identity", async () => {
	const originalIdentifyRom = context.GameBoyAdvanceStateSlots.identifyRom;
	const cart = { code: "TEST", identity: "gbajs2-v1:TEST:1024:" + "a".repeat(64) };
	const reads = [];
	const mmu = { cart };
	const gba = Object.create(GBA.prototype);
	let applied = null;
	context.GameBoyAdvanceStateSlots.identifyRom = (input) => Promise.resolve(input.identity);
	try {
		gba.mmu = mmu;
		gba.WARN = () => {};
		gba.setSavedata = (bytes) => { applied = Array.from(bytes); };
		gba.savedataStorage = {
			readForRom(code, identity) {
				reads.push([code, identity]);
				return { data: Uint8Array.of(0x21, 0x22), legacy: false };
			}
		};

		assert.equal(await gba.retrieveSavedata(), true);
		assert.deepEqual(reads, [["TEST", cart.identity]]);
		assert.equal(gba.saveRomIdentity, cart.identity);
		assert.equal(gba.savedataSource, "rom");
		assert.deepEqual(applied, [0x21, 0x22]);
	} finally {
		context.GameBoyAdvanceStateSlots.identifyRom = originalIdentifyRom;
	}
});

test("unrecognized unmarked ROM battery saves fail safely after chip detection", async () => {
	const originalIdentifyRom = context.GameBoyAdvanceStateSlots.identifyRom;
	const mmu = saveMemoryMmu("", "ZZZZ");
	const gba = Object.create(GBA.prototype);
	const identity = "gbajs2-v1:ZZZZ:512:" + "d".repeat(64);
	const stored = new Uint8Array(0x400);
	stored[0] = 0x52;
	context.GameBoyAdvanceStateSlots.identifyRom = () => Promise.resolve(identity);
	try {
		gba.mmu = mmu;
		gba.WARN = () => {};
		mmu.core.WARN = () => {};
		mmu.core.onCartridgeSavedataDetected = (type) =>
			gba.onCartridgeSavedataDetected(type);
		gba.savedataStorage = {
			readForRom() { return { data: stored, legacy: false }; }
		};

		assert.equal(await gba.retrieveSavedata(), true);
		assert.equal(mmu.save, null, "an unfamiliar save size waits for bus detection");
		assert.equal(gba.pendingAutoSavedata.data.byteLength, stored.byteLength);
		assert.equal(mmu.loadU8(mmu.BASE_CART_SRAM), 0xff);
		assert.ok(mmu.save instanceof SRAMSavedata);
		assert.ok(gba.pendingAutoSavedata, "keep an unsupported save available for recovery");
		assert.equal(gba.saveStorageBaseline.byteLength, stored.byteLength);
		assert.ok(gba.savedataRestoreFailure);
	} finally {
		context.GameBoyAdvanceStateSlots.identifyRom = originalIdentifyRom;
	}
});

test("ROM-aware persistence compares and advances its battery-save baseline", async () => {
	const originalIdentifyRom = context.GameBoyAdvanceStateSlots.identifyRom;
	const identity = "gbajs2-v1:TEST:512:" + "9".repeat(64);
	const mmu = saveMemoryMmu("SRAM_V", "TEST");
	const gba = Object.create(GBA.prototype);
	const initial = new Uint8Array(mmu.save.buffer.byteLength);
	initial[0] = 0x21;
	const writes = [];
	context.GameBoyAdvanceStateSlots.identifyRom = () => Promise.resolve(identity);
	try {
		gba.mmu = mmu;
		gba.WARN = () => {};
		gba.savedataStorage = {
			readForRom() { return { data: initial, legacy: false }; },
			writeForRom(code, romIdentity, bytes, expected) {
				writes.push({
					code,
					identity: romIdentity,
					bytes: Uint8Array.from(bytes),
					expected: expected && Uint8Array.from(expected)
				});
			}
		};

		assert.equal(await gba.retrieveSavedata(), true);
		assert.deepEqual(Array.from(gba.saveStorageBaseline), Array.from(initial));
		mmu.save.view.setUint8(0, 0x42);
		assert.equal(gba.storeSavedata(), true);
		assert.equal(writes.length, 1);
		assert.equal(writes[0].code, "TEST");
		assert.equal(writes[0].identity, identity);
		assert.equal(writes[0].expected[0], 0x21);
		assert.equal(writes[0].bytes[0], 0x42);
		assert.equal(gba.saveStorageBaseline[0], 0x42);
	} finally {
		context.GameBoyAdvanceStateSlots.identifyRom = originalIdentifyRom;
	}
});

test("an identity lookup cannot load a save after its cartridge was replaced", async () => {
	const originalIdentifyRom = context.GameBoyAdvanceStateSlots.identifyRom;
	let resolveIdentity;
	const originalCart = { code: "TEST" };
	const replacementCart = { code: "TEST" };
	let reads = 0;
	let applied = false;
	const mmu = { cart: originalCart };
	const gba = Object.create(GBA.prototype);
	context.GameBoyAdvanceStateSlots.identifyRom = () => new Promise((resolve) => {
		resolveIdentity = resolve;
	});
	try {
		gba.mmu = mmu;
		gba.WARN = () => {};
		gba.setSavedata = () => { applied = true; };
		gba.savedataStorage = {
			readForRom() {
				++reads;
				return { data: Uint8Array.of(1), legacy: false };
			}
		};
		const retrieval = gba.retrieveSavedata();
		await Promise.resolve();
		mmu.cart = replacementCart;
		resolveIdentity("gbajs2-v1:TEST:1024:" + "a".repeat(64));

		assert.equal(await retrieval, false);
		assert.equal(reads, 0);
		assert.equal(applied, false);
	} finally {
		context.GameBoyAdvanceStateSlots.identifyRom = originalIdentifyRom;
	}
});

test("a failed battery-save restore blocks automatic overwrite until the user replaces it", async () => {
	const originalIdentifyRom = context.GameBoyAdvanceStateSlots.identifyRom;
	const identity = "gbajs2-v1:TEST:512:" + "c".repeat(64);
	const mmu = saveMemoryMmu("SRAM_V", "TEST");
	const gba = Object.create(GBA.prototype);
	let writes = 0;
	let notified = false;
	context.GameBoyAdvanceStateSlots.identifyRom = () => Promise.resolve(identity);
	try {
		gba.mmu = mmu;
		gba.WARN = () => {};
		gba.savedataStorage = {
			readForRom() {
				const error = new Error("Stored battery save is damaged");
				error.saveCode = "TEST";
				error.saveIdentity = identity;
				error.saveLegacy = false;
				throw error;
			},
			writeForRom() { ++writes; }
		};
		gba.onSavedataStoreError = () => { notified = true; };

		assert.equal(await gba.retrieveSavedata(), false);
		assert.equal(gba.savedataRestoreFailure.code, "TEST");
		assert.equal(gba.savedataRestoreFailure.identity, identity);
		assert.equal(gba.savedataRestoreFailure.legacy, false);
		assert.equal(gba.savedataRestoreFailure.unknown, false);
		assert.equal(gba.savedataRestoreFailure.message, "Stored battery save is damaged");
		mmu.save.store8(0, 0x42);
		gba.seenSave = true;
		assert.equal(gba.persistPendingSavedata(), false);
		assert.equal(gba.seenSave, true);
		assert.equal(notified, true);
		assert.equal(writes, 0, "an unreadable stored save must not be overwritten");

		const replacement = new Uint8Array(mmu.save.buffer.byteLength);
		replacement[0] = 0x77;
		gba.setSavedata(replacement.buffer);
		assert.equal(gba.saveStorageBaseline, null);
		assert.equal(gba.hasSaveStorageBaseline, false);
		assert.equal(gba.savedataStoreConflict, false);
		assert.equal(gba.savedataRestoreFailure, null);
		assert.equal(gba.storeSavedata(), true);
		assert.equal(writes, 1, "an explicitly imported save can be persisted");
	} finally {
		context.GameBoyAdvanceStateSlots.identifyRom = originalIdentifyRom;
	}
});

test("battery-save restore failures distinguish unavailable storage from damaged data", () => {
	const gba = Object.create(GBA.prototype);
	const unavailable = gba.markSavedataRestoreFailure(
		new Error("Browser storage for battery saves is unavailable")
	);
	assert.equal(unavailable.unknown, true);
	assert.equal(unavailable.reason, "storage");
	assert.equal(unavailable.identity, null);

	const unreadable = gba.markSavedataRestoreFailure(
		new Error("Stored battery save is damaged"),
		{ code: "TEST" },
		"gbajs2-v1:TEST:4:" + "d".repeat(64),
		false
	);
	assert.equal(unreadable.unknown, false);
	assert.equal(unreadable.reason, "unreadable");
	assert.equal(unreadable.code, "TEST");
});

test("battery writes wait for a ROM identity instead of claiming asynchronous success", async () => {
	const originalIdentifyRom = context.GameBoyAdvanceStateSlots.identifyRom;
	let resolveIdentity;
	const identity = "gbajs2-v1:TEST:1024:" + "a".repeat(64);
	const mmu = saveMemoryMmu("SRAM_V", "TEST");
	const oldCart = mmu.cart;
	const replacementCart = { code: "TEST" };
	const gba = Object.create(GBA.prototype);
	const writes = [];
	context.GameBoyAdvanceStateSlots.identifyRom = () => new Promise((resolve) => {
		resolveIdentity = resolve;
	});
	try {
		gba.mmu = mmu;
		gba.WARN = () => {};
		gba.savedataStorage = {
			readForRom() { return null; },
			writeForRom(code, romIdentity, bytes) {
				writes.push({ code, romIdentity, bytes: Array.from(bytes) });
			}
		};
		const retrieval = gba.retrieveSavedata();
		await Promise.resolve();
		mmu.save.view.setUint8(0, 0x41);
		gba.seenSave = true;
		assert.equal(gba.flushPendingSavedata(), false);
		assert.equal(gba.seenSave, true);
		mmu.save.view.setUint8(0, 0x99);
		mmu.cart = replacementCart;
		resolveIdentity(identity);
		assert.equal(await retrieval, false);
		await Promise.resolve();
		assert.equal(oldCart.code, "TEST");
		assert.equal(writes.length, 0, "a deferred write must not target a replaced cartridge");
		assert.equal(gba.seenSave, true);
	} finally {
		context.GameBoyAdvanceStateSlots.identifyRom = originalIdentifyRom;
	}
});

test("ROM loading waits for battery save retrieval before reporting ready", async () => {
	const originalFileReader = context.FileReader;
	let reader;
	let resolveSavedata;
	context.FileReader = class DelayedFileReader {
		constructor() { reader = this; }
		readAsArrayBuffer() {}
	};
	try {
		const gba = Object.create(GBA.prototype);
		const results = [];
		let complete;
		const completed = new Promise((resolve) => { complete = resolve; });
		gba.setRom = () => {
			gba.savedataReady = new Promise((resolve) => { resolveSavedata = resolve; });
			return true;
		};
		gba.loadRomFromFile(new ArrayBuffer(0xc0), (result) => {
			results.push(result);
			complete();
		});
		reader.onload({ target: { result: new ArrayBuffer(0xc0) } });
		assert.deepEqual(results, []);
		resolveSavedata(false);
		await completed;
		assert.deepEqual(results, [true]);
	} finally {
		context.FileReader = originalFileReader;
	}
});

test("EEPROM save data round-trips through browser storage without padding 512-byte files", () => {
	const originalWindow = context.window;
	const originalBtoa = context.btoa;
	const originalAtob = context.atob;
	const localStorage = {};
	context.window = { localStorage };
	context.btoa = globalThis.btoa;
	context.atob = globalThis.atob;
	try {
		const sourceMMU = saveMemoryMmu("EEPROM_V");
		sourceMMU.cart.code = "TEST";
		const input = new Uint8Array(0x200);
		input[0] = 0x13;
		input[0x1ff] = 0xa7;
		sourceMMU.loadSavedata(input.buffer);
		const sourceGBA = Object.create(GBA.prototype);
		sourceGBA.mmu = sourceMMU;
		sourceGBA.SYS_ID = "test.emulator";
		assert.equal(sourceGBA.storeSavedata(), true);
		assert.equal(localStorage["test.emulator.TEST"].length, 684);

		const destinationMMU = saveMemoryMmu("EEPROM_V");
		destinationMMU.cart.code = "TEST";
		const destinationGBA = Object.create(GBA.prototype);
		destinationGBA.mmu = destinationMMU;
		destinationGBA.SYS_ID = "test.emulator";
		destinationGBA.WARN = () => {};
		assert.equal(destinationGBA.retrieveSavedata(), true);
		assert.equal(destinationMMU.save.exportSize, 0x200);
		assert.equal(destinationMMU.save.view.getUint8(0), 0x13);
		assert.equal(destinationMMU.save.view.getUint8(0x1ff), 0xa7);
	} finally {
		context.window = originalWindow;
		if (originalBtoa === undefined) {
			delete context.btoa;
		} else {
			context.btoa = originalBtoa;
		}
		if (originalAtob === undefined) {
			delete context.atob;
		} else {
			context.atob = originalAtob;
		}
	}
});

test("battery save persistence reports disabled browser storage", () => {
	const originalWindow = context.window;
	context.window = {
		get localStorage() {
			throw new Error("storage denied");
		}
	};
	try {
		const gba = Object.create(GBA.prototype);
		gba.mmu = saveMemoryMmu("SRAM_V");
		gba.SYS_ID = "test.emulator";
		gba.WARN = () => {};
		assert.equal(gba.storeSavedata(), false);
	} finally {
		context.window = originalWindow;
	}
});

test("save export downloads a named .sav file with the exact EEPROM byte length", async () => {
	const originalWindow = context.window;
	const originalDocument = context.document;
	let createdBlob = null;
	let clickedLink = null;
	let revokedUrl = null;
	let releaseDownload = null;
	const children = [];
	const parent = {
		appendChild(link) { children.push(link); },
		removeChild(link) { children.splice(children.indexOf(link), 1); }
	};
	const link = {
		href: "",
		download: "",
		style: {},
		click() { clickedLink = { href: this.href, download: this.download }; }
	};
	context.window = {
		URL: {
			createObjectURL(blob) {
				createdBlob = blob;
				return "blob:save-test";
			},
			revokeObjectURL(url) { revokedUrl = url; }
		},
		setTimeout(callback, delay) {
			assert.equal(delay, 10000);
			releaseDownload = callback;
		}
	};
	context.document = {
		body: parent,
		createElement(name) {
			assert.equal(name, "a");
			return link;
		}
	};
	try {
		const eeprom = new EEPROMSavedata(0x2000, {
			core: { irq: { dma: [{}, {}, {}, {}] } }
		});
		eeprom.exportSize = 0x200;
		new Uint8Array(eeprom.buffer).fill(0xff);
		new Uint8Array(eeprom.buffer)[0] = 0x12;
		new Uint8Array(eeprom.buffer)[0x1ff] = 0xa7;
		const gba = Object.create(GBA.prototype);
		gba.mmu = { save: eeprom, cart: { code: "TEST" } };
		gba.WARN = () => {};

		assert.equal(gba.downloadSavedata(), true);
		assert.deepEqual(clickedLink, {
			href: "blob:save-test",
			download: "TEST.sav"
		});
		assert.equal(children.length, 0);
		assert.equal(createdBlob.size, 0x200);
		const exported = new Uint8Array(await createdBlob.arrayBuffer());
		assert.equal(exported[0], 0x12);
		assert.equal(exported[0x1ff], 0xa7);
		releaseDownload();
		assert.equal(revokedUrl, "blob:save-test");
	} finally {
		context.window = originalWindow;
		if (originalDocument === undefined) {
			delete context.document;
		} else {
			context.document = originalDocument;
		}
	}
});

test("save export uses a byte-exact data URL when object URLs are unavailable", () => {
	const originalWindow = context.window;
	const originalDocument = context.document;
	const originalBtoa = context.btoa;
	let clickedLink = null;
	const link = {
		href: "",
		download: "",
		style: {},
		click() { clickedLink = { href: this.href, download: this.download }; }
	};
	context.window = {};
	context.document = {
		body: { appendChild() {}, removeChild() {} },
		createElement() { return link; }
	};
	context.btoa = globalThis.btoa;
	try {
		const sram = new SRAMSavedata(4);
		new Uint8Array(sram.buffer).set([0, 1, 0xfe, 0xff]);
		const gba = Object.create(GBA.prototype);
		gba.mmu = { save: sram, cart: { code: "ALT" } };
		gba.WARN = () => {};
		assert.equal(gba.downloadSavedata(), true);
		assert.deepEqual(clickedLink, {
			href:
				"data:application/octet-stream;base64," +
				globalThis.btoa(String.fromCharCode(0, 1, 0xfe, 0xff)),
			download: "ALT.sav"
		});
	} finally {
		context.window = originalWindow;
		if (originalDocument === undefined) {
			delete context.document;
		} else {
			context.document = originalDocument;
		}
		if (originalBtoa === undefined) {
			delete context.btoa;
		} else {
			context.btoa = originalBtoa;
		}
	}
});

test("new SRAM, Flash, and EEPROM chips start in their erased 0xFF state", () => {
	const sram = new SRAMSavedata(16);
	const flash = new FlashSavedata(0x10000);
	const eeprom = new EEPROMSavedata(16, {
		core: { irq: { dma: [{}, {}, {}, {}] } }
	});
	for (const save of [sram, flash, eeprom]) {
		assert.equal(save.view.getUint8(0), 0xff);
		assert.equal(save.view.getUint8(save.view.byteLength - 1), 0xff);
	}
});

test("32-bit memory accesses charge VRAM and OAM waitstates to the right regions", () => {
	const mmu = new MMU();
	mmu.cpu = { cycles: 0 };
	mmu.waitstates32 = mmu.WAITSTATES_32;
	mmu.waitstatesSeq32 = mmu.WAITSTATES_SEQ_32;

	assert.equal(mmu.WAITSTATES_32[mmu.REGION_VRAM], 1);
	assert.equal(mmu.WAITSTATES_32[mmu.REGION_OAM], 0);
	assert.equal(mmu.WAITSTATES_SEQ_32[mmu.REGION_VRAM], 1);
	assert.equal(mmu.WAITSTATES_SEQ_32[mmu.REGION_OAM], 0);

	mmu.wait32(mmu.BASE_VRAM);
	mmu.wait32(mmu.BASE_OAM);
	assert.equal(mmu.cpu.cycles, 3);

	mmu.cpu.cycles = 0;
	mmu.waitSeq32(mmu.BASE_VRAM);
	mmu.waitSeq32(mmu.BASE_OAM);
	assert.equal(mmu.cpu.cycles, 3);
});

test("Flash byte commands remain safe through halfword and word cartridge writes", () => {
	const mmu = saveMemoryMmu("FLASH512_V");
	const base = mmu.BASE_CART_SRAM;
	const save = mmu.save;

	assert.ok(save instanceof FlashSavedata);
	mmu.store16(base + 0x5555, 0xaa00);
	mmu.store32(mmu.BASE_CART_SRAM_MIRROR + 0x102aaa, 0x00550000);
	mmu.store16(base + 0x5555, 0x9000);

	assert.equal(save.first, 0);
	assert.equal(save.second, 0);
	assert.equal(save.idMode, true);
	assert.equal(mmu.loadU16(base), ((save.id & 0xff) * 0x101) & 0xffff);
});

test("FLASH_V identifies the Atmel chip and performs 128-byte page programming", () => {
	const mmu = saveMemoryMmu("FLASH_V");
	const base = mmu.BASE_CART_SRAM;
	const save = mmu.save;
	assert.ok(save instanceof FlashSavedata);
	assert.equal(save.isAtmel, true);

	mmu.store8(base + 0x5555, 0xaa);
	mmu.store8(base + 0x2aaa, 0x55);
	mmu.store8(base + 0x5555, save.COMMAND_ID);
	assert.equal(mmu.loadU8(base), 0x1f);
	assert.equal(mmu.loadU8(base + 1), 0x3d);

	// Programming one byte clears the entire 128-byte Atmel page first.
	const pageStart = 0x1000;
	new Uint8Array(save.buffer).fill(0, pageStart, pageStart + 0x80);
	save.view.setUint8(pageStart - 1, 0x39);
	save.view.setUint8(pageStart + 0x80, 0x72);
	save.writePending = false;
	mmu.store8(base + 0x5555, 0xf0);
	mmu.store8(base + 0x5555, 0xaa);
	mmu.store8(base + 0x2aaa, 0x55);
	mmu.store8(base + 0x5555, save.COMMAND_WRITE);
	mmu.store8(base + pageStart, 0x5a);

	assert.equal(save.view.getUint8(pageStart), 0x5a);
	assert.equal(save.view.getUint8(pageStart + 1), 0xff);
	assert.equal(save.view.getUint8(pageStart + 0x7f), 0xff);
	assert.equal(save.view.getUint8(pageStart - 1), 0x39);
	assert.equal(save.view.getUint8(pageStart + 0x80), 0x72);
	assert.equal(save.pageWriteBytesRemaining, 0x7f);
	assert.equal(save.writePending, true);
	for (let index = 1; index < 0x80; ++index) {
		mmu.store8(base + pageStart + index, (index * 7) & 0xff);
	}
	assert.equal(save.view.getUint8(pageStart + 0x7f), (0x7f * 7) & 0xff);
	assert.equal(save.pageWriteBytesRemaining, 0);
	assert.equal(save.command, 0);
});

test("Flash chip and sector erases are marked for persistent save", () => {
	const mmu = saveMemoryMmu("FLASH1M_V");
	const base = mmu.BASE_CART_SRAM;
	const save = mmu.save;

	function erase(address, command) {
		mmu.store8(base + 0x5555, 0xaa);
		mmu.store8(base + 0x2aaa, 0x55);
		mmu.store8(base + 0x5555, 0x80);
		mmu.store8(base + 0x5555, 0xaa);
		mmu.store8(base + 0x2aaa, 0x55);
		mmu.store8(base + address, command);
	}

	save.view.setUint8(0, 0x12);
	save.view.setUint8(0x10000, 0x34);
	save.writePending = false;
	erase(0x5555, 0x10);
	assert.equal(save.view.getUint8(0), 0xff);
	assert.equal(save.view.getUint8(0x10000), 0xff);
	assert.equal(mmu.saveNeedsFlush(), true);
	mmu.flushSave();
	assert.equal(mmu.saveNeedsFlush(), false);

	save.view.setUint8(0x1000, 0x56);
	save.view.setUint8(0x2000, 0x78);
	save.view.setUint8(0x11000, 0x9a);
	save.writePending = false;
	erase(0x1000, 0x30);
	assert.equal(save.view.getUint8(0x1000), 0xff);
	assert.equal(save.view.getUint8(0x2000), 0x78);
	assert.equal(save.view.getUint8(0x11000), 0x9a);
	assert.equal(mmu.saveNeedsFlush(), true);

	const gba = Object.create(GBA.prototype);
	let persistedSectorByte = null;
	gba.mmu = mmu;
	gba.audio = { pause() {} };
	gba.queue = null;
	gba.seenSave = false;
	gba.storeSavedata = () => {
		persistedSectorByte = save.view.getUint8(0x1000);
		return true;
	};
	gba.pause();
	assert.equal(persistedSectorByte, 0xff);
	assert.equal(mmu.saveNeedsFlush(), false);
});

test("Flash byte programming keeps its timing window without DQ7 sector polling", () => {
	const mmu = saveMemoryMmu("FLASH1M_V");
	const base = mmu.BASE_CART_SRAM;
	const save = mmu.save;
	mmu.cpu.cycles = 100;
	save.busySector = 3;
	save.busyBank = 1;
	save.view.setUint8(0x1234, 0x05);
	save.view.setUint8(0x2234, 0x05);
	save.view.setUint8(0x1234 + 0x10000, 0x56);

	mmu.store8(base + 0x5555, 0xaa);
	mmu.store8(base + 0x2aaa, 0x55);
	mmu.store8(base + 0x5555, save.COMMAND_WRITE);
	mmu.store8(base + 0x1234, 0x25);

	assert.equal(save.busyUntil, 750);
	assert.equal(save.busySector, -1, "programming does not select an erase polling sector");
	assert.equal(mmu.loadU8(base + 0x1234), 0x25);
	assert.equal(mmu.load8(base + 0x1234), 0x25);
	assert.equal(mmu.loadU8(base + 0x2234), 0x05, "neighbor sector reads real data");
	mmu.store8(base + 0x5555, 0xaa);
	mmu.store8(base + 0x2aaa, 0x55);
	mmu.store8(base + 0x5555, save.COMMAND_SWITCH_BANK);
	mmu.store8(base, 1);
	assert.equal(mmu.loadU8(base + 0x1234), 0x56, "other bank reads its data");
	mmu.store8(base + 0x5555, 0xaa);
	mmu.store8(base + 0x2aaa, 0x55);
	mmu.store8(base + 0x5555, save.COMMAND_SWITCH_BANK);
	mmu.store8(base, 0);
	assert.equal(mmu.loadU8(base + 0x1234), 0x25, "returning to the programmed bank reads data");

	mmu.cpu.cycles = 749;
	assert.equal(mmu.loadU8(base + 0x1234), 0x25);
	mmu.cpu.cycles = 750;
	assert.equal(mmu.loadU8(base + 0x1234), 0x25);
	assert.equal(save.busyUntil, 0);
});

test("specific Flash save markers take precedence over a generic FLASH_V marker", () => {
	const mmu = saveMemoryMmu("FLASH_V FLASH512_V");
	assert.equal(mmu.cart.saveType, "FLASH512_V");
	assert.equal(mmu.save.isAtmel, false);

	const largerFlash = saveMemoryMmu("FLASH_V FLASH1M_V");
	assert.equal(largerFlash.cart.saveType, "FLASH1M_V");
	assert.equal(largerFlash.save.buffer.byteLength, 0x20000);

	const exactSize = saveMemoryMmu("FLASH512_V FLASH1M_V");
	assert.equal(exactSize.cart.saveType, "FLASH512_V");
});

test("Flash sector erase aligns arbitrary addresses and times only that sector", () => {
	const mmu = saveMemoryMmu("FLASH1M_V");
	const base = mmu.BASE_CART_SRAM;
	const save = mmu.save;
	mmu.cpu.cycles = 1000;
	save.view.setUint8(0x1000, 0x12);
	save.view.setUint8(0x1fff, 0x34);
	save.view.setUint8(0x2000, 0x56);
	save.view.setUint8(0x11000, 0x78);

	mmu.store8(base + 0x5555, 0xaa);
	mmu.store8(base + 0x2aaa, 0x55);
	mmu.store8(base + 0x5555, save.COMMAND_ERASE);
	mmu.store8(base + 0x5555, 0xaa);
	mmu.store8(base + 0x2aaa, 0x55);
	mmu.store8(base + 0x1a35, save.COMMAND_ERASE_SECTOR);

	assert.equal(save.view.getUint8(0x1000), 0xff);
	assert.equal(save.view.getUint8(0x1fff), 0xff);
	assert.equal(save.view.getUint8(0x2000), 0x56);
	assert.equal(save.view.getUint8(0x11000), 0x78);
	assert.equal(mmu.loadU8(base + 0x1000), 0x00);
	assert.equal(mmu.loadU8(base + 0x2000), 0x56, "neighbor sector is not busy");

	mmu.cpu.cycles = 30999;
	assert.equal(mmu.loadU8(base + 0x1000), 0x00);
	mmu.cpu.cycles = 31000;
	assert.equal(mmu.loadU8(base + 0x1000), 0xff);
});

test("Flash busy polling clears safely when CPU cycles move backwards", () => {
	const mmu = saveMemoryMmu("FLASH512_V");
	const base = mmu.BASE_CART_SRAM;
	const save = mmu.save;
	mmu.cpu.cycles = 1000;
	mmu.store8(base + 0x5555, 0xaa);
	mmu.store8(base + 0x2aaa, 0x55);
	mmu.store8(base + 0x5555, save.COMMAND_WRITE);
	mmu.store8(base + 0x1234, 0x21);
	assert.equal(mmu.loadU8(base + 0x1234), 0x21);

	mmu.cpu.cycles = 100;
	assert.equal(mmu.loadU8(base + 0x1234), 0x21);
	assert.equal(save.busyUntil, 0);
});

test("Flash busy polling does not leak across a save-state restore", () => {
	const mmu = saveMemoryMmu("FLASH512_V");
	const base = mmu.BASE_CART_SRAM;
	const save = mmu.save;
	mmu.cpu.cycles = 1000;
	mmu.store8(base + 0x5555, 0xaa);
	mmu.store8(base + 0x2aaa, 0x55);
	mmu.store8(base + 0x5555, save.COMMAND_WRITE);
	mmu.store8(base + 0x1234, 0x21);
	assert.equal(mmu.loadU8(base + 0x1234), 0x21);

	mmu.defrost({
		ram: new ArrayBuffer(mmu.SIZE_WORKING_RAM),
		iram: new ArrayBuffer(mmu.SIZE_WORKING_IRAM)
	});

	assert.equal(save.busyUntil, 0);
	assert.equal(mmu.loadU8(base + 0x1234), 0x21);
});

test("GPIO register windows accept word writes without aborting the game", () => {
	const mmu = saveMemoryMmu("SRAM_V", "TEST", null, "SIIRTC_V");
	const rom = mmu.memory[mmu.REGION_CART0];
	const base = mmu.BASE_CART0;

	assert.doesNotThrow(() => mmu.store32(base + 0xc4, 0x000f000a));
	assert.equal(rom.gpio.direction, 0x0f);
	assert.doesNotThrow(() => mmu.store32(base + 0xc8, 0x12340001));
	assert.equal(rom.gpio.readWrite, 1);
});

test("cartridge GPIO is limited to detected peripherals", () => {
	const ordinary = saveMemoryMmu("SRAM_V", "TEST");
	const ordinaryView = ordinary.memory[ordinary.REGION_CART0];
	const base = ordinary.BASE_CART0;
	new DataView(ordinary.cart.memory).setUint16(0xc8, 0x1234, true);

	ordinary.store16(base + 0xc8, 1);
	ordinary.store16(base + 0xc6, 0x000f);
	assert.equal(ordinary.cart.hasGPIO, false);
	assert.equal(ordinaryView.gpio, null);
	assert.equal(ordinary.loadU16(base + 0xc8), 0x1234);

	const rtcByMarker = saveMemoryMmu("SRAM_V", "TEST", null, "SIIRTC_V");
	rtcByMarker.store16(rtcByMarker.BASE_CART0 + 0xc8, 1);
	assert.equal(rtcByMarker.cart.hasGPIO, true);
	assert.ok(
		rtcByMarker.memory[rtcByMarker.REGION_CART0].gpio.device instanceof RTC
	);

	const rtcByProductCode = saveMemoryMmu("FLASH1M_V", "AXVE");
	rtcByProductCode.store16(rtcByProductCode.BASE_CART0 + 0xc8, 1);
	assert.equal(rtcByProductCode.cart.hasGPIO, true);
	assert.ok(
		rtcByProductCode.memory[rtcByProductCode.REGION_CART0].gpio.device instanceof RTC
	);

	// Keep the region variants listed by mGBA's cartridge hardware overrides
	// visible to the ROM GPIO window, even when their save marker is generic.
	for (const code of [
		"AXVJ", "AXVE", "AXVP", "AXVI", "AXVS", "AXVD", "AXVF",
		"AXPJ", "AXPE", "AXPP", "AXPI", "AXPS", "AXPD", "AXPF",
		"BPEJ", "BPEE", "BPEP", "BPEI", "BPES", "BPED", "BPEF",
		"BLJJ", "BLJK", "BLVJ", "BR4J", "BKAJ"
	]) {
		const regionalRTC = saveMemoryMmu("SRAM_V", code);
		regionalRTC.store16(regionalRTC.BASE_CART0 + 0xc8, 1);
		assert.equal(regionalRTC.cart.hasGPIO, true, code);
		assert.ok(
			regionalRTC.memory[regionalRTC.REGION_CART0].gpio.device instanceof RTC,
			code
		);
	}

	const boktai = saveMemoryMmu("EEPROM_V", "U3IE");
	boktai.store16(boktai.BASE_CART0 + 0xc8, 1);
	assert.ok(
		boktai.memory[boktai.REGION_CART0].gpio.device instanceof BoktaiGPIO
	);

	const gyro = saveMemoryMmu("SRAM_V", "RZWE");
	gyro.store16(gyro.BASE_CART0 + 0xc8, 1);
	assert.ok(gyro.memory[gyro.REGION_CART0].gpio.device instanceof WarioGPIO);

	const rumble = saveMemoryMmu("SRAM_V", "2GBP");
	rumble.store16(rumble.BASE_CART0 + 0xc8, 1);
	assert.ok(
		rumble.memory[rumble.REGION_CART0].gpio.device instanceof CartridgeRumble
	);
});

test("MMU save states recreate lazy GPIO and restore tilt cartridge samples", () => {
	const mmu = saveMemoryMmu("", "KYGE", {
		getGamepadAxis() {
			return 0.75;
		}
	}, "SIIRTC_V");
	const base = mmu.BASE_CART0;
	mmu.store16(base + 0xc6, 0x0f);
	mmu.store16(base + 0xc8, 1);
	mmu.store16(base + 0xc4, 5);
	const cartBuffer = mmu.cart.memory;
	const savedTilt = mmu.cart.tiltSensor;
	savedTilt.armed = true;
	savedTilt.x = 0x245;
	savedTilt.y = 0x3d1;
	const savedRtc = mmu.memory[mmu.REGION_CART0].gpio.device;
	savedRtc.transferStep = 2;
	savedRtc.command = 6;
	savedRtc.reading = 0x80;
	savedRtc.bitsRead = 3;
	savedRtc.bytesRemaining = 2;
	savedRtc.time = [0x24, 0x06, 0x15, 0x06, 0x10, 0x20, 0x30];
	const snapshot = mmu.freeze(true);
	snapshot.ram = new ArrayBuffer(mmu.SIZE_WORKING_RAM);
	snapshot.iram = new ArrayBuffer(mmu.SIZE_WORKING_IRAM);
	assert.ok(snapshot.cartridgeGPIO);
	assert.equal(snapshot.tiltSensor.type, "tilt");
	assert.equal(snapshot.tiltSensor.armed, true);
	assert.equal(snapshot.tiltSensor.x, 0x245);
	assert.equal(snapshot.tiltSensor.y, 0x3d1);

	mmu.clear();
	mmu.loadRom(cartBuffer, true);
	assert.equal(mmu.memory[mmu.REGION_CART0].gpio, undefined);
	mmu.defrost(snapshot);

	const restoredRtc = mmu.memory[mmu.REGION_CART0].gpio.device;
	assert.equal(restoredRtc.transferStep, 2);
	assert.equal(restoredRtc.command, 6);
	assert.equal(restoredRtc.reading, 0x80);
	assert.equal(restoredRtc.bitsRead, 3);
	assert.equal(restoredRtc.bytesRemaining, 2);
	assert.deepEqual(Array.from(restoredRtc.time), [0x24, 0x06, 0x15, 0x06, 0x10, 0x20, 0x30]);
	assert.equal(mmu.cart.tiltSensor.armed, true);
	assert.equal(mmu.cart.tiltSensor.x, 0x245);
	assert.equal(mmu.cart.tiltSensor.y, 0x3d1);
});

test("serialized MMU save states preserve the cartridge GPIO output latch", async () => {
	const mmu = saveMemoryMmu("SRAM_V", "AXPE", undefined, "SIIRTC_V");
	const base = mmu.BASE_CART0;
	mmu.store16(base + 0xc4, 0x5); // Preload while the pins are still inputs.

	const blob = Serializer.serialize(mmu.freeze());
	const snapshot = Serializer.deserealizeStream(
		new DataView(await blob.arrayBuffer()),
		new Pointer()
	);
	mmu.store16(base + 0xc4, 0);
	mmu.defrost(snapshot);

	const restoredGPIO = mmu.memory[mmu.REGION_CART0].gpio;
	assert.equal(restoredGPIO.writeLatch, 0x5);
	mmu.store16(base + 0xc6, 0x5);
	assert.equal(restoredGPIO.pinState, 0x5);
	assert.equal(restoredGPIO.device.pins, 0x5);
});

test("MMU save states restore SRAM, Flash, EEPROM, and chip progress", async () => {
	async function serializedSnapshot(mmu) {
		const blob = Serializer.serialize(mmu.freeze());
		return Serializer.deserealizeStream(
			new DataView(await blob.arrayBuffer()),
			new Pointer()
		);
	}

	const sramMMU = saveMemoryMmu("SRAM_V");
	sramMMU.save.bytes[0] = 0x35;
	sramMMU.save.bytes[0x1234] = 0xa7;
	const sramState = await serializedSnapshot(sramMMU);
	assert.equal(sramState.savedata.type, "sram");
	assert.equal(new Uint8Array(sramState.savedata.data)[0], 0x35);
	sramMMU.save.bytes.fill(0x11);
	sramMMU.defrost(sramState);
	assert.equal(sramMMU.save.bytes[0], 0x35);
	assert.equal(sramMMU.save.bytes[0x1234], 0xa7);
	assert.equal(sramMMU.save.writePending, true);
	const gba = Object.create(context.GBATest.prototype);
	let persistedSRAMByte = null;
	gba.mmu = sramMMU;
	gba.seenSave = false;
	gba.storeSavedata = () => {
		persistedSRAMByte = sramMMU.save.bytes[0];
		return true;
	};
	assert.equal(gba.flushPendingSavedata(), true);
	assert.equal(persistedSRAMByte, 0x35);
	assert.equal(sramMMU.save.writePending, false);

	const flashMMU = saveMemoryMmu("FLASH1M_V");
	const flash = flashMMU.save;
	flash.bank = flash.bank1;
	flash.bytes[0x10000] = 0x62;
	flash.idMode = true;
	flash.first = 0xaa;
	flash.command = flash.COMMAND_WRITE;
	const flashState = await serializedSnapshot(flashMMU);
	flash.bytes.fill(0x22);
	flash.bank = flash.bank0;
	flashMMU.defrost(flashState);
	assert.equal(flash.bytes[0x10000], 0x62);
	assert.equal(flash.bank, flash.bank1);
	assert.equal(flash.idMode, true);
	assert.equal(flash.first, 0xaa);
	assert.equal(flash.command, flash.COMMAND_WRITE);
	assert.equal(flash.writePending, true);

	const busyFlashMMU = saveMemoryMmu("FLASH512_V");
	const busyFlash = busyFlashMMU.save;
	const flashBase = busyFlashMMU.BASE_CART_SRAM;
	busyFlashMMU.cpu.cycles = 1000;
	busyFlash.view.setUint8(0x1000, 0x12);
	busyFlash.view.setUint8(0x2000, 0x27);
	busyFlashMMU.store8(flashBase + 0x5555, 0xaa);
	busyFlashMMU.store8(flashBase + 0x2aaa, 0x55);
	busyFlashMMU.store8(flashBase + 0x5555, busyFlash.COMMAND_ERASE);
	busyFlashMMU.store8(flashBase + 0x5555, 0xaa);
	busyFlashMMU.store8(flashBase + 0x2aaa, 0x55);
	busyFlashMMU.store8(
		flashBase + 0x1000,
		busyFlash.COMMAND_ERASE_SECTOR
	);
	const busyFlashState = await serializedSnapshot(busyFlashMMU);
	busyFlash.bytes.fill(0x33);
	busyFlash.clearFlashBusy();
	busyFlashMMU.cpu.cycles = 1000;
	busyFlashMMU.defrost(busyFlashState);
	assert.equal(busyFlash.busyUntil, 31000);
	assert.equal(busyFlash.busySector, 1);
	assert.equal(busyFlash.busyBank, 0);
	assert.equal(busyFlashMMU.loadU8(flashBase + 0x1000), 0);
	assert.equal(busyFlashMMU.loadU8(flashBase + 0x2000), 0x27);
	busyFlashMMU.cpu.cycles = 31000;
	assert.equal(busyFlashMMU.loadU8(flashBase + 0x1000), 0xff);
	assert.equal(busyFlash.busyUntil, 0);

	const eepromMMU = saveMemoryMmu("EEPROM_V");
	const eeprom = eepromMMU.save;
	eeprom.bytes[7] = 0xc4;
	eeprom.realSize = 0x200;
	eeprom.addressBits = 6;
	eeprom.exportSize = 0x200;
	eeprom.writeAddress = 73;
	eeprom.readBitsRemaining = 17;
	eeprom.readAddress = 91;
	eeprom.command = eeprom.COMMAND_READ;
	eeprom.commandBitsRemaining = 5;
	eepromMMU.cpu.cycles = 2000;
	eeprom.beginEEPROMBusy();
	const eepromState = await serializedSnapshot(eepromMMU);
	assert.equal(eepromState.savedata.busyRemaining, eeprom.SETTLE_CYCLES);
	eeprom.bytes.fill(0x33);
	eeprom.realSize = 0x2000;
	eeprom.exportSize = 0x2000;
	eeprom.clearEEPROMBusy();
	eepromMMU.cpu.cycles = 4000;
	eepromMMU.defrost(eepromState);
	assert.equal(eeprom.bytes[7], 0xc4);
	assert.equal(eeprom.realSize, 0x200);
	assert.equal(eeprom.addressBits, 6);
	assert.equal(eeprom.exportSize, 0x200);
	assert.equal(eeprom.writeAddress, 73);
	assert.equal(eeprom.readBitsRemaining, 17);
	assert.equal(eeprom.readAddress, 91);
	assert.equal(eeprom.command, eeprom.COMMAND_READ);
	assert.equal(eeprom.commandBitsRemaining, 5);
	assert.equal(eeprom.busyUntil, 4000 + eeprom.SETTLE_CYCLES);
	assert.equal(eeprom.writePending, true);
	eeprom.command = eeprom.COMMAND_NULL;
	assert.equal(eeprom.loadU16(0), 0);
	eepromMMU.cpu.cycles = eeprom.busyUntil;
	assert.equal(eeprom.loadU16(0), 1);
});

test("EEPROM bus-width accesses do not crash the emulator", () => {
	const mmu = saveMemoryMmu("EEPROM_V");
	const eepromAddress = 0x0d000000;

	assert.ok(mmu.save instanceof EEPROMSavedata);

	assert.equal(mmu.load8(eepromAddress), 1);
	assert.equal(mmu.loadU8(eepromAddress), 1);
	assert.equal(mmu.load32(eepromAddress), 0x00010001);
	assert.doesNotThrow(() => mmu.store8(eepromAddress, 1));
	assert.doesNotThrow(() => mmu.store32(eepromAddress, 0x00010001));
});

function keypadHarness() {
	const irq = new IRQ();
	const io = new IO();
	const keypad = new Keypad();
	const cpu = { irq, raiseIRQ() { this.irqRaised = (this.irqRaised || 0) + 1; } };
	io.cpu = cpu;
	io.keypad = keypad;
	io.core = { STUB_REG() {} };
	io.registers = new Uint16Array(0x200);
	irq.cpu = cpu;
	irq.io = io;
	irq.interruptFlags = 0;
	irq.enabledIRQs = irq.MASK_KEYPAD;
	irq.enable = true;
	keypad.core = { irq };
	return { irq, io, keypad, cpu };
}

function videoHarness(events) {
	const video = Object.create(Video.prototype);
	Object.assign(video, {
		HORIZONTAL_PIXELS: 240,
		HBLANK_PIXELS: 68,
		HDRAW_LENGTH: 1006,
		HBLANK_LENGTH: 226,
		HORIZONTAL_LENGTH: 1232,
		VERTICAL_PIXELS: 160,
		VBLANK_PIXELS: 68,
		VERTICAL_TOTAL_PIXELS: 228,
		TOTAL_LENGTH: 280896,
		vblankCallback() {},
		drawCallback() {},
		core: { encodeBase64() {}, decodeBase64() {} },
		cpu: {
			cycles: 0,
			mmu: {
				runHblankDmas() { events.push(["hblank-dma", video.vcount]); },
				runVblankDmas() { events.push(["vblank-dma", video.vcount]); },
				runDisplayStartDma(cycle, vcount) {
					events.push(["display-start-dma", vcount, cycle]);
				}
			},
			irq: {
				IRQ_VBLANK: 1,
				IRQ_HBLANK: 2,
				IRQ_VCOUNTER: 3,
				raiseIRQ(type) { events.push(["irq", type]); }
			}
		},
		renderPath: {
			clear() {},
			freeze() { return {}; },
			defrost() {},
			drawScanline(line) { events.push(["draw", line]); },
			primeObjOamForLineZero() { events.push(["oam-prime", video.vcount]); },
			finishDraw() { events.push(["finish", video.vcount]); },
			startDraw() { events.push(["start", video.vcount]); }
		}
	});
	video.clear();
	return { video, cpu: video.cpu };
}

function recordingMemory() {
	return {
		reads: [],
		writes: [],
		load8(offset) { this.reads.push(["load8", offset]); return offset; },
		load16(offset) { this.reads.push(["load16", offset]); return offset; },
		load32(offset) { this.reads.push(["load32", offset]); return offset; },
		loadU8(offset) { this.reads.push(["loadU8", offset]); return offset; },
		loadU16(offset) { this.reads.push(["loadU16", offset]); return offset; },
		store8(offset, value) { this.writes.push(["store8", offset, value]); },
		store16(offset, value) { this.writes.push(["store16", offset, value]); },
		store32(offset, value) { this.writes.push(["store32", offset, value]); },
		invalidatePage() {}
	};
}

test("VRAM mirror addresses wrap every 128 KiB and fold the upper 32 KiB", () => {
	const mmu = new MMU();
	const vram = recordingMemory();
	mmu.memory = [];
	mmu.memory[mmu.REGION_VRAM] = vram;

	assert.equal(mmu.loadU8(0x06018000), 0x10000);
	assert.equal(mmu.loadU8(0x0601ffff), 0x17fff);
	assert.equal(mmu.loadU8(0x06020000), 0);
	assert.equal(mmu.loadU8(0x06ffffff), 0x17fff);

	mmu.store16(0x06018000, 0x1234);
	assert.deepEqual(vram.writes[0], ["store16", 0x10000, 0x1234]);
});

test("OAM accesses mirror every 1 KiB", () => {
	const mmu = new MMU();
	const oam = recordingMemory();
	mmu.memory = [];
	mmu.memory[mmu.REGION_OAM] = oam;

	assert.equal(mmu.load16(0x07000402), 2);
	mmu.store16(0x07000402, 0xabcd);
	assert.deepEqual(oam.writes[0], ["store16", 2, 0xabcd]);
});

test("palette byte writes replicate the byte into the addressed halfword", () => {
	const palette = new Palette();
	palette.store8(0x003, 0x5a);
	palette.store8(0x203, 0xc3);

	assert.equal(palette.loadU16(0x002), 0x5a5a);
	assert.equal(palette.loadU16(0x202), 0xc3c3);
	assert.equal(palette.adjustedColors[0][1], palette.adjustColor(0x5a5a));
	assert.equal(palette.adjustedColors[1][1], palette.adjustColor(0xc3c3));
});

test("green swap exchanges final green channels in every software scanline path", () => {
	for (const scenario of [
		{ blendMode: 0, packed: true },
		{ blendMode: 0, packed: false },
		{ blendMode: 1, packed: false }
	]) {
		const renderer = new Renderer();
		renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
		renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
		renderer.writeDisplayControl(0);
		renderer.writeGreenSwap(1);
		renderer.blendMode = scenario.blendMode;
		if (!scenario.packed) {
			renderer.pixelData32 = null;
		}
		renderer.vcount = 0;
		renderer.scanline.color[0] = 0x001f;
		renderer.scanline.color[1] = 0x03e0;
		renderer.scanline.stencil[0] = renderer.WRITTEN_MASK;
		renderer.scanline.stencil[1] = renderer.WRITTEN_MASK;

		renderer.finishScanline(renderer.scanline);

		const pixels = renderer.pixelData.data;
		assert.equal(pixels[0], 248);
		assert.equal(pixels[1], 248);
		assert.equal(pixels[4], 0);
		assert.equal(pixels[5], 0);
	}
});

test("software RegisterRamReset clears every palette entry", () => {
	const renderer = Object.create(Renderer.prototype);
	renderer.palette = new Palette();
	for (let index = 0; index < 512; ++index) {
		renderer.palette.store16(index << 1, 0x7fff);
	}

	renderer.clearSubsets({ SIZE_PALETTE_RAM: 0x400 }, 0x04);

	assert.ok(renderer.palette.colors[0].every((color) => color === 0));
	assert.ok(renderer.palette.colors[1].every((color) => color === 0));
});

test("brightness effects start with the reset BLDY value of zero", () => {
	for (const scenario of [
		{ control: 0x0081, color: 0x0000 },
		{ control: 0x00c1, color: 0x7fff }
	]) {
		const renderer = new Renderer();
		renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
		renderer.palette.store16(0x002, scenario.color);
		renderer.writeBlendControl(scenario.control);

		assert.equal(
			renderer.palette.accessColor(renderer.LAYER_BG0, 1),
			scenario.color
		);

		renderer.writeBlendY(8);
		assert.equal(renderer.palette.accessColor(renderer.LAYER_BG0, 1), 0x3def);
	}
});

test("renderer snapshots skip unchanged palette and OAM decoding", () => {
	const palette = new Palette();
	const paletteSnapshot = new Uint16Array(512);
	paletteSnapshot[1] = 0x1234;
	const originalPaletteStore = palette.store16;
	let paletteStores = 0;
	palette.store16 = function(offset, value) {
		++paletteStores;
		return originalPaletteStore.call(this, offset, value);
	};

	palette.overwrite(paletteSnapshot);
	assert.equal(paletteStores, 512);
	palette.setBlendY(0.5);
	const adjustedColor = palette.adjustedColors[0][1];
	paletteStores = 0;
	palette.overwrite(paletteSnapshot);
	assert.equal(paletteStores, 0);
	assert.equal(palette.adjustedColors[0][1], adjustedColor);
	paletteSnapshot[1] = 0x4321;
	palette.overwrite(paletteSnapshot);
	assert.equal(paletteStores, 1);
	assert.equal(palette.colors[0][1], 0x4321);

	const oam = new OAM(0x400);
	const oamSnapshot = new Uint16Array(0x200);
	const originalOAMStore = oam.store16;
	let oamStores = 0;
	oam.store16 = function(offset, value) {
		++oamStores;
		return originalOAMStore.call(this, offset, value);
	};

	oam.overwrite(oamSnapshot);
	assert.equal(oamStores, 0x200);
	assert.equal(oam.objs[0].disable, 0);
	oamStores = 0;
	oam.overwrite(oamSnapshot);
	assert.equal(oamStores, 0);
	oamSnapshot[0] = 0x0200;
	oam.overwrite(oamSnapshot);
	assert.equal(oamStores, 1);
	assert.equal(oam.objs[0].disable, 0x0200);
});

test("VRAM byte writes mirror in BG memory and are ignored in OBJ memory", () => {
	const vram = new VRAM(0x18000);
	const video = { backgroundMode: 0 };
	vram.video = video;
	vram.store8(0x0001, 0x34);
	vram.store8(0x10000, 0x56);
	assert.equal(vram.loadU16(0x0000), 0x3434);
	assert.equal(vram.loadU16(0x10000), 0x0000);

	video.backgroundMode = 3;
	vram.store8(0x10000, 0x78);
	vram.store8(0x14000, 0x9a);
	assert.equal(vram.loadU16(0x10000), 0x7878);
	assert.equal(vram.loadU16(0x14000), 0x0000);
});

test("worker VRAM applies the current bitmap-mode OBJ byte-write boundary", () => {
	const proxy = Object.create(RenderProxy.prototype);
	proxy.worker = { postMessage() {} };
	proxy.clear({ SIZE_PALETTE_RAM: 0x400, SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	proxy.writeDisplayControl(0);
	proxy.vram.store8(0x10000, 0x12);
	assert.equal(proxy.vram.loadU16(0x10000), 0);

	proxy.writeDisplayControl(3);
	proxy.vram.store8(0x10000, 0x34);
	proxy.vram.store8(0x14000, 0x56);
	assert.equal(proxy.vram.loadU16(0x10000), 0x3434);
	assert.equal(proxy.vram.loadU16(0x14000), 0);
});

test("worker VRAM byte-write restrictions survive RegisterRamReset", () => {
	const proxy = Object.create(RenderProxy.prototype);
	proxy.worker = { postMessage() {} };
	const mmu = {
		SIZE_PALETTE_RAM: 0x400,
		SIZE_VRAM: 0x18000,
		SIZE_OAM: 0x400,
		REGION_VRAM: 0x06,
		mmap() {}
	};
	proxy.clear(mmu);
	proxy.writeDisplayControl(0);
	proxy.clearSubsets(mmu, 0x08);
	proxy.vram.store8(0x10000, 0x12);
	assert.equal(proxy.vram.loadU16(0x10000), 0);

	proxy.writeDisplayControl(3);
	proxy.clearSubsets(mmu, 0x08);
	proxy.vram.store8(0x10000, 0x34);
	proxy.vram.store8(0x14000, 0x56);
	assert.equal(proxy.vram.loadU16(0x10000), 0x3434);
	assert.equal(proxy.vram.loadU16(0x14000), 0);
});

test("RegisterRamReset drops prefetched code when worker VRAM is replaced", () => {
	const proxy = Object.create(RenderProxy.prototype);
	proxy.worker = { postMessage() {} };
	const mmu = {
		SIZE_PALETTE_RAM: 0x400,
		SIZE_VRAM: 0x18000,
		SIZE_OAM: 0x400,
		REGION_PALETTE_RAM: 5,
		REGION_VRAM: 6,
		REGION_OAM: 7,
		memory: [],
		mmap(region, memory) { this.memory[region] = memory; }
	};
	proxy.clear(mmu);
	const previousVram = proxy.vram;
	const irq = new IRQ();
	irq.core = { mmu };
	irq.video = { renderPath: proxy };
	irq.io = {
		DISPCNT: 0,
		DEFAULT_DISPCNT: 0x80,
		store16() {}
	};
	irq.cpu = {
		instruction: function staleVramInstruction() {},
		page: { invalid: false },
		pageRegion: mmu.REGION_VRAM
	};

	irq.registerRamReset(0x08);

	assert.notEqual(proxy.vram, previousVram);
	assert.equal(mmu.memory[mmu.REGION_VRAM], proxy.vram);
	assert.equal(irq.cpu.instruction, null);
	assert.equal(irq.cpu.page, null);
	assert.equal(irq.cpu.pageRegion, -1);
});

test("renderer transfers immutable memory snapshots to its worker without duplicate buffers", () => {
	const proxy = Object.create(RenderProxy.prototype);
	const messages = [];
	const livePalette = new ArrayBuffer(8);
	const liveOam = new ArrayBuffer(8);
	const liveVram = new ArrayBuffer(16);
	const palette = livePalette.slice(0);
	const oam = liveOam.slice(0);
	const vram = liveVram.slice(0);
	proxy.worker = {
		postMessage(message, transferables) {
			messages.push({
				message: structuredClone(message, { transfer: transferables }),
				transferables
			});
		}
	};
	proxy.skipFrame = false;
	proxy.delay = 1;
	proxy.currentFrame = 3;
	proxy.scanlineQueue = [
		{
			y: 4,
			dirty: { memory: { palette, oam, vram: [vram] } }
		},
		{
			y: 9,
			dirty: { memory: { palette, vram: [vram] } }
		}
	];

	proxy.finishDraw({});

	assert.equal(messages.length, 1);
	assert.equal(messages[0].message.type, "finish");
	assert.equal(messages[0].message.frame, 3);
	assert.equal(messages[0].transferables.length, 3);
	assert.equal(messages[0].transferables[0], palette);
	assert.equal(messages[0].transferables[1], oam);
	assert.equal(messages[0].transferables[2], vram);
	assert.equal(palette.byteLength, 0);
	assert.equal(oam.byteLength, 0);
	assert.equal(vram.byteLength, 0);
	assert.equal(livePalette.byteLength, 8);
	assert.equal(liveOam.byteLength, 8);
	assert.equal(liveVram.byteLength, 16);
	assert.equal(
		messages[0].message.scanlines[0].dirty.memory.palette.byteLength,
		8
	);
	assert.equal(proxy.scanlineQueue.length, 0);
});

test("render proxy returns a transferred frame buffer after the canvas consumes it", () => {
	const postedMessages = [];
	class WorkerStub {
		postMessage(message, transferables) {
			postedMessages.push({ message, transferables });
		}
		terminate() {}
	}
	context.Worker = WorkerStub;
	context.window.location = { search: "" };
	context.ImageData = class ImageDataStub {
		constructor(data, width, height) {
			this.data = data;
			this.width = width;
			this.height = height;
		}
	};
	const proxy = new RenderProxy();
	const frameBuffer = vm.runInContext("new ArrayBuffer(240 * 160 * 4)", context);
	let drawnImage;
	proxy.caller = {
		HORIZONTAL_PIXELS: 240,
		VERTICAL_PIXELS: 160,
		finishDraw(image) {
			drawnImage = image;
			assert.equal(image.data.buffer, frameBuffer);
		}
	};
	proxy.delay = 1;
	proxy.worker.onmessage({
		data: { type: "finish", backing: frameBuffer, frame: 1 }
	});

	assert.equal(drawnImage.width, 240);
	assert.equal(drawnImage.height, 160);
	assert.equal(postedMessages.length, 1);
	assert.equal(postedMessages[0].message.type, "backing");
	assert.equal(postedMessages[0].message.backing, frameBuffer);
	assert.equal(postedMessages[0].transferables.length, 1);
	assert.equal(postedMessages[0].transferables[0], frameBuffer);
	assert.equal(proxy.backing, null);
	assert.equal(proxy.delay, 0);
});

test("renderer worker transfers its frame buffer and accepts it back for reuse", () => {
	const workerContext = vm.createContext({ console, Blob });
	workerContext.importScripts = () => {};
	workerContext.self = {
		messages: [],
		postMessage(message, transferables) {
			this.messages.push({ message, transferables });
		}
	};
	vm.runInContext(videoSource, workerContext);
	vm.runInContext(
		fs.readFileSync(path.join(root, "js/video/worker.js"), "utf8"),
		workerContext
	);
	const frameBuffer = vm.runInContext(
		"new Uint8ClampedArray(240 * 160 * 4).buffer",
		workerContext
	);
	workerContext.self.onmessage({
		data: { type: "clear", SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 }
	});
	workerContext.self.onmessage({
		data: { type: "start", backing: { data: new Uint8ClampedArray(frameBuffer) } }
	});
	workerContext.self.finishDraw({ data: new Uint8ClampedArray(frameBuffer) });
	const response = workerContext.self.messages[0];
	assert.equal(response.message.type, "finish");
	assert.equal(response.message.backing, frameBuffer);
	assert.equal(response.transferables.length, 1);
	assert.equal(response.transferables[0], frameBuffer);

	const returnedBuffer = vm.runInContext(
		"new ArrayBuffer(240 * 160 * 4)",
		workerContext
	);
	workerContext.self.onmessage({
		data: { type: "backing", backing: returnedBuffer }
	});
	assert.equal(workerContext.video.pixelData.data.buffer, returnedBuffer);
	assert.equal(workerContext.video.pixelData32.buffer, returnedBuffer);
	assert.doesNotThrow(() => workerContext.self.onmessage({
		data: { type: "finish", frame: 2, scanlines: [] }
	}));
});

test("render proxy and worker pass green swap changes at scanline boundaries", () => {
	const proxy = Object.create(RenderProxy.prototype);
	proxy.writeGreenSwap(0xffff);
	assert.equal(proxy.dirty.GREEN_SWAP, 1);
	proxy.writeGreenSwap(0);
	assert.equal(proxy.dirty.GREEN_SWAP, 0);

	const workerContext = vm.createContext({ console, Blob });
	workerContext.importScripts = () => {};
	workerContext.self = { postMessage() {} };
	vm.runInContext(videoSource, workerContext);
	vm.runInContext(
		fs.readFileSync(path.join(root, "js/video/worker.js"), "utf8"),
		workerContext
	);
	workerContext.video.drawScanline = () => {};
	workerContext.self.onmessage({
		data: { type: "scanline", y: 0, dirty: { GREEN_SWAP: 1 } }
	});
	assert.equal(workerContext.video.greenSwap, 1);
});

test("renderer worker reports render time only while profiling is enabled", () => {
	let now = 0;
	const workerContext = vm.createContext({
		console,
		Blob,
		performance: { now: () => ++now }
	});
	workerContext.importScripts = () => {};
	workerContext.self = {
		messages: [],
		postMessage(message, transferables) {
			this.messages.push({ message, transferables });
		}
	};
	vm.runInContext(videoSource, workerContext);
	vm.runInContext(
		fs.readFileSync(path.join(root, "js/video/worker.js"), "utf8"),
		workerContext
	);
	workerContext.self.onmessage({
		data: { type: "clear", SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 }
	});
	workerContext.self.onmessage({
		data: {
			type: "start",
			backing: { data: new Uint8ClampedArray(240 * 160 * 4) }
		}
	});
	workerContext.self.onmessage({
		data: { type: "finish", frame: 1, scanlines: [] }
	});
	const unprofiled = workerContext.self.messages.find(
		(entry) => entry.message.type === "finish"
	);
	assert.equal(Object.hasOwn(unprofiled.message, "renderMs"), false);

	workerContext.self.onmessage({
		data: { type: "profile", enabled: true }
	});
	workerContext.self.onmessage({
		data: { type: "finish", frame: 2, scanlines: [] }
	});
	const profiled = workerContext.self.messages
		.filter((entry) => entry.message.type === "finish")
		.at(-1);
	assert.equal(profiled.message.frame, 2);
	assert.ok(profiled.message.renderMs > 0);
});

test("worker VRAM snapshots copy only changed pages and preserve full resets", () => {
	const proxy = Object.create(RenderProxy.prototype);
	const messages = [];
	proxy.worker = {
		postMessage(message, transferables) {
			messages.push(structuredClone(message, { transfer: transferables }));
		}
	};
	const mmu = {
		SIZE_PALETTE_RAM: 0x400,
		SIZE_VRAM: 0x18000,
		SIZE_OAM: 0x400,
		REGION_PALETTE_RAM: 5,
		REGION_VRAM: 6,
		REGION_OAM: 7,
		mmap() {}
	};
	proxy.clear(mmu);
	messages.length = 0;
	proxy.dirty = null;
	proxy.skipFrame = false;
	proxy.workerFailed = false;
	proxy.vram.store16(0x0030, 0x1111);
	proxy.vram.store16(0x0040, 0x2222);
	proxy.vram.store16(0x0100, 0x3333);
	proxy.drawScanline(8);

	const updates = proxy.scanlineQueue[0].dirty.memory.vram[0].patches;
	assert.deepEqual(Array.from(updates, ({ offset }) => offset), [0, 0x100]);
	assert.deepEqual(Array.from(updates, ({ buffer }) => buffer.byteLength), [0x100, 0x100]);
	assert.equal(new Uint16Array(updates[0].buffer)[0x30 >> 1], 0x1111);
	proxy.vram.store16(0x0030, 0xaaaa);
	assert.equal(new Uint16Array(updates[0].buffer)[0x30 >> 1], 0x1111);

	for (let page = 0; page < 16; ++page) {
		proxy.vram.store16(page * 0x100, page + 1);
	}
	proxy.drawScanline(9);
	assert.equal(proxy.scanlineQueue[1].dirty.memory.vram[0].byteLength, 0x2000);

	proxy.clearSubsets(mmu, 0x08);
	proxy.drawScanline(10);
	assert.equal(proxy.scanlineQueue[2].dirty.memory.vram[0].byteLength, 0x2000);
	proxy.finishDraw({});
	assert.equal(messages.length, 1);
	assert.equal(
		new Uint16Array(
			messages[0].scanlines[0].dirty.memory.vram[0].patches[0].buffer
		)[0x30 >> 1],
		0x1111
	);
	assert.equal(messages[0].scanlines[1].dirty.memory.vram[0].byteLength, 0x2000);
	assert.equal(messages[0].scanlines[2].dirty.memory.vram[0].byteLength, 0x2000);
});

test("worker applies sparse VRAM pages at their original addresses", () => {
	const workerContext = vm.createContext({ console, Blob });
	workerContext.importScripts = () => {};
	workerContext.self = { postMessage() {} };
	vm.runInContext(videoSource, workerContext);
	vm.runInContext(
		fs.readFileSync(path.join(root, "js/video/worker.js"), "utf8"),
		workerContext
	);
	const send = (data) => workerContext.self.onmessage({ data });
	send({ type: "clear", SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	send({ type: "start", backing: { data: new Uint8ClampedArray(240 * 160 * 4) } });
	const firstPage = new Uint16Array(0x80);
	const secondPage = new Uint16Array(0x80);
	const thirdPage = new Uint16Array(0x80);
	firstPage[3] = 0x1234;
	secondPage[4] = 0x5678;
	thirdPage[5] = 0x9abc;
	send({
		type: "finish",
		frame: 1,
		scanlines: [
			{
				y: 0,
				dirty: {
					memory: {
						vram: [
							{
								patches: [
									{ offset: 0, buffer: firstPage.buffer },
									{ offset: 0x100, buffer: secondPage.buffer }
								]
							},
							{ patches: [{ offset: 0x200, buffer: thirdPage.buffer }] }
						]
					}
				}
			}
		]
	});

	assert.equal(workerContext.video.vram.loadU16(6), 0x1234);
	assert.equal(workerContext.video.vram.loadU16(0x108), 0x5678);
	assert.equal(workerContext.video.vram.loadU16(0x220a), 0x9abc);
});

test("worker applies a sparse VRAM update on its captured scanline", () => {
	const workerContext = vm.createContext({ console, Blob });
	workerContext.importScripts = () => {};
	workerContext.self = { postMessage() {} };
	vm.runInContext(videoSource, workerContext);
	vm.runInContext(
		fs.readFileSync(path.join(root, "js/video/worker.js"), "utf8"),
		workerContext
	);
	const send = (data) => workerContext.self.onmessage({ data });
	const backing = { data: new Uint8ClampedArray(240 * 160 * 4) };
	send({ type: "clear", SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	send({ type: "start", backing });
	const initialVram = new Uint16Array(0x18000 >> 1);
	initialVram[0] = 0x001f;
	const lineOnePage = new Uint16Array(0x80);
	lineOnePage[(0x1e0 - 0x100) >> 1] = 0x7c00;
	send({
		type: "finish",
		frame: 1,
		scanlines: [
			{
				y: 0,
				dirty: {
					DISPCNT: 0x0403,
					memory: { vram: [initialVram.buffer] }
				}
			},
			{
				y: 1,
				dirty: {
					memory: {
						vram: [
							{
								patches: [
									{ offset: 0x100, buffer: lineOnePage.buffer }
								]
							}
						]
					}
				}
			}
		]
	});

	assert.deepEqual(Array.from(backing.data.slice(0, 3)), [248, 0, 0]);
	assert.deepEqual(Array.from(backing.data.slice(240 * 4, 240 * 4 + 3)), [0, 0, 248]);
});

test("render proxy keeps and transfers the line-zero OAM prime snapshot", async () => {
	const messages = [];
	const proxy = Object.create(RenderProxy.prototype);
	proxy.worker = {
		postMessage(message, transferables) {
			messages.push(structuredClone(message, { transfer: transferables }));
		}
	};
	proxy.clear({ SIZE_PALETTE_RAM: 0x400, SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	messages.length = 0;
	proxy.skipFrame = false;
	proxy.workerFailed = false;
	proxy.delay = 0;
	proxy.currentFrame = 1;

	proxy.oam.store16(0, 0x0200);
	proxy.primeObjOamForLineZero();
	proxy.oam.store16(0, 1);
	const liveOam = proxy.oam.blocks[0].buffer;
	proxy.drawScanline(0);

	assert.equal(proxy.scanlineQueue.length, 1);
	assert.equal(new Uint16Array(proxy.scanlineQueue[0].oamPrime)[0], 0x0200);
	assert.equal(new Uint16Array(proxy.scanlineQueue[0].dirty.memory.oam)[0], 1);
	proxy.finishDraw({});
	assert.equal(messages.length, 1);
	assert.equal(messages[0].scanlines[0].oamPrime.byteLength, 0x400);
	assert.equal(new Uint16Array(messages[0].scanlines[0].oamPrime)[0], 0x0200);
	assert.equal(liveOam.byteLength, 0x400);
});

test("render proxy save states preserve a pending line-zero OAM prime", async () => {
	const proxy = Object.create(RenderProxy.prototype);
	proxy.worker = { postMessage() {} };
	proxy.clear({ SIZE_PALETTE_RAM: 0x400, SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	proxy.oam.store16(0, 0x0200);
	proxy.primeObjOamForLineZero();
	const restoreSnapshot = proxy.freeze(undefined, true);
	assert.equal(Object.prototype.toString.call(restoreSnapshot.palette), "[object ArrayBuffer]");
	assert.equal(
		Object.prototype.toString.call(restoreSnapshot.pendingOamPrime),
		"[object ArrayBuffer]"
	);
	const synchronousRestore = Object.create(RenderProxy.prototype);
	synchronousRestore.worker = { postMessage() {} };
	synchronousRestore.clear({ SIZE_PALETTE_RAM: 0x400, SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	synchronousRestore.defrost(restoreSnapshot);
	assert.equal(new Uint16Array(synchronousRestore.pendingOamPrime)[0], 0x0200);

	const frozen = proxy.freeze();
	const bytes = new Uint8Array(await frozen.pendingOamPrime.arrayBuffer());
	assert.equal(new DataView(bytes.buffer).getUint32(0, true), 0x400);
	assert.equal(new Uint16Array(bytes.buffer, 4)[0], 0x0200);

	const payload = async (blob) => {
		const serialized = new Uint8Array(await blob.arrayBuffer());
		return serialized.slice(4).buffer;
	};
	const restored = Object.create(RenderProxy.prototype);
	restored.worker = { postMessage() {} };
	restored.clear({ SIZE_PALETTE_RAM: 0x400, SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	restored.defrost({
		palette: await payload(frozen.palette),
		vram: await payload(frozen.vram),
		oam: await payload(frozen.oam),
		pendingOamPrime: await payload(frozen.pendingOamPrime)
	});
	assert.equal(new Uint16Array(restored.pendingOamPrime)[0], 0x0200);
});

test("render proxy delay counts posted frames and releases playback on worker failure", () => {
	const messages = [];
	const proxy = Object.create(RenderProxy.prototype);
	proxy.worker = {
		postMessage(message) { messages.push(message); }
	};
	proxy.delay = 0;
	proxy.skipFrame = false;
	proxy.workerFailed = false;
	proxy.currentFrame = 0;
	proxy.scanlineQueue = [];

	proxy.startDraw();
	assert.equal(proxy.currentFrame, 1);
	assert.equal(proxy.delay, 0);
	proxy.finishDraw({});
	assert.equal(proxy.delay, 1);
	assert.equal(messages.length, 1);

	const error = new Error("worker failed");
	let reportedError = null;
	proxy.onWorkerError = (reported) => { reportedError = reported; };
	proxy.failWorker(error);
	assert.equal(proxy.workerFailed, true);
	assert.equal(proxy.skipFrame, true);
	assert.equal(proxy.delay, 0);
	assert.equal(reportedError, error);
});

test("video falls back to software rendering with current worker state", () => {
	const originalWorker = context.Worker;
	class MockWorker {
		constructor() { this.terminated = false; }
		postMessage() {}
		terminate() { this.terminated = true; }
	}
	context.Worker = MockWorker;
	try {
		const video = new Video();
		const io = new IO();
		io.registers = new Uint16Array(0x200);
		io.registers[io.DISPCNT >> 1] = 0x0404;
		io.registers[io.BG2PA >> 1] = 0x0100;
		const mmu = {
			SIZE_VRAM: 0x18000,
			SIZE_OAM: 0x400,
			SIZE_PALETTE_RAM: 0x400,
			REGION_PALETTE_RAM: 5,
			REGION_VRAM: 6,
			REGION_OAM: 7,
			memory: [],
			mmap(region, memory) { this.memory[region] = memory; }
		};
		const warnings = [];
		video.cpu = { mmu, instruction: () => {}, page: {}, pageRegion: 6 };
		video.core = { io, WARN(message) { warnings.push(message); } };
		video.vcount = 7;
		video.renderPath.clear(mmu);
		const proxy = video.renderPath;
		proxy.palette.store16(2, 0x1234);
		proxy.vram.store16(0, 0x5678);
		proxy.oam.store16(0, 0x0200);
		proxy.backing = { data: new Uint8ClampedArray(240 * 160 * 4) };

		proxy.failWorker(new Error("worker failed"));

		assert.ok(video.renderPath instanceof Renderer);
		assert.equal(video.renderPath.palette.colors[0][1], 0x1234);
		assert.equal(video.renderPath.vram.loadU16(0), 0x5678);
		assert.equal(video.renderPath.backgroundMode, 4);
		assert.equal(video.renderPath.bg[2].dx, 1);
		assert.equal(video.renderPath.vcount, 7);
		assert.equal(video.renderPath.pixelData, proxy.backing);
		assert.equal(video.cpu.instruction, null);
		assert.equal(video.cpu.page, null);
		assert.equal(video.cpu.pageRegion, -1);
		assert.equal(mmu.memory[mmu.REGION_PALETTE_RAM], video.renderPath.palette);
		assert.equal(mmu.memory[mmu.REGION_VRAM], video.renderPath.vram);
		assert.equal(mmu.memory[mmu.REGION_OAM], video.renderPath.oam);
		assert.equal(proxy.worker.terminated, true);
		assert.equal(warnings.length, 1);
	} finally {
		if (originalWorker === undefined) {
			delete context.Worker;
		} else {
			context.Worker = originalWorker;
		}
	}
});

test("worker memory does not dirty snapshots for unchanged values", () => {
	const writes = [];
	const owner = {
		memoryDirtied(memory, block) { writes.push([memory, block]); }
	};
	const memory = new MemoryProxy(owner, 0x2000, 12);

	memory.store8(0x0008, 0x5a);
	memory.store8(0x0008, 0x5a);
	memory.store16(0x0000, 0x1234);
	memory.store16(0x0000, 0x1234);
	memory.store32(0x0004, 0x89abcdef);
	memory.store32(0x0004, 0x89abcdef);
	memory.store16(0x1000, 0x4321);
	memory.store16(0x1000, 0x4321);

	assert.equal(writes.length, 4);
	assert.deepEqual(writes.map((write) => write[1]), [0, 0, 0, 1]);
	assert.equal(memory.loadU16(0x0008), 0x5a5a);
	assert.equal(memory.loadU16(0x0000), 0x1234);
	assert.equal(memory.load32(0x0004), 0x89abcdef | 0);
	assert.equal(memory.loadU16(0x1000), 0x4321);
});

test("memory views keep little-endian signed and rotated access semantics", () => {
	const memory = new MemoryBlock(32, 3);
	memory.store32(4, 0x89abcdef | 0);

	assert.equal(memory.load8(4), -17);
	assert.equal(memory.loadU8(4), 0xef);
	assert.equal(memory.load16(4), -0x3211);
	assert.equal(memory.loadU16(4), 0xcdef);
	assert.equal(memory.load32(4), 0x89abcdef | 0);
	assert.equal(memory.load32(5), 0xef89abcd | 0);

	memory.store8(9, 0x34);
	memory.store8(10, 0x12);
	assert.equal(memory.loadU16(9), 0x1234);

	const replacement = new ArrayBuffer(32);
	memory.replaceData(replacement);
	memory.store32(0, 0x76543210);
	assert.equal(memory.load32(0), 0x76543210);
});

test("worker renderer applies OAM writes one scanline after they are received", () => {
	const workerContext = vm.createContext({ console, Blob });
	workerContext.importScripts = () => {};
	workerContext.self = {
		messages: [],
		postMessage(message) { this.messages.push(message); }
	};
	vm.runInContext(videoSource, workerContext);
	vm.runInContext(
		fs.readFileSync(path.join(root, "js/video/worker.js"), "utf8"),
		workerContext
	);
	const send = (data) => workerContext.self.onmessage({ data });
	const backing = { data: new Uint8ClampedArray(240 * 160 * 4) };
	send({ type: "clear", SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	send({ type: "start", backing });

	const palette = new Uint16Array(512);
	palette[257] = 0x001f;
	const vram = new Uint16Array(0x1000);
	const vram32 = new Uint32Array(vram.buffer);
	for (let row = 0; row < 8; ++row) {
		vram32[8 + row] = 0x11111111;
	}
	const firstOam = new Uint16Array(0x200);
	firstOam[0] = 0x0200;
	firstOam[2] = 1;
	const secondOam = firstOam.slice();
	secondOam[0] = 1;
	const vramBlocks = new Array(12);
	vramBlocks[8] = vram.buffer;
	send({
		type: "finish",
		frame: 1,
		scanlines: [
			{
				y: 0,
				dirty: {
					DISPCNT: 0x1000,
					memory: {
						palette: palette.buffer,
						oam: firstOam.buffer,
						vram: vramBlocks
					}
				}
			},
			{
				y: 1,
				dirty: { memory: { oam: secondOam.buffer } }
			}
		]
	});

	assert.equal(backing.data[240 * 4], 0);
	assert.equal(backing.data[240 * 2 * 4], 248);
	assert.equal(workerContext.self.messages.length, 1);
});

test("worker renderer preserves the line-zero OAM snapshot across V-Blank writes", () => {
	const workerContext = vm.createContext({ console, Blob });
	workerContext.importScripts = () => {};
	workerContext.self = {
		messages: [],
		postMessage(message) { this.messages.push(message); }
	};
	vm.runInContext(videoSource, workerContext);
	vm.runInContext(
		fs.readFileSync(path.join(root, "js/video/worker.js"), "utf8"),
		workerContext
	);
	const send = (data) => workerContext.self.onmessage({ data });
	const backing = { data: new Uint8ClampedArray(240 * 160 * 4) };
	send({ type: "clear", SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	send({ type: "start", backing });

	const palette = new Uint16Array(512);
	palette[257] = 0x001f;
	const vram = new Uint16Array(0x1000);
	const vram32 = new Uint32Array(vram.buffer);
	for (let row = 0; row < 8; ++row) {
		vram32[8 + row] = 0x11111111;
	}
	const lineZeroOam = new Uint16Array(0x200);
	lineZeroOam[0] = 0x0200;
	lineZeroOam[2] = 1;
	const currentOam = lineZeroOam.slice();
	currentOam[0] = 1;
	const vramBlocks = new Array(12);
	vramBlocks[8] = vram.buffer;
	send({
		type: "finish",
		frame: 1,
		scanlines: [
			{
				y: 0,
				oamPrime: lineZeroOam.buffer,
				dirty: {
					DISPCNT: 0x1000,
					memory: {
						palette: palette.buffer,
						oam: currentOam.buffer,
						vram: vramBlocks
					}
				}
			}
		]
	});

	assert.equal(backing.data[0], 0);
	assert.equal(backing.data[240 * 4], 248);
	assert.equal(workerContext.self.messages.length, 1);
});

test("video timing starts at VCOUNT 0 and draws visible lines before Hblank DMA", () => {
	const events = [];
	const { video, cpu } = videoHarness(events);
	assert.equal(video.vcount, 0);

	cpu.cycles = video.nextEvent;
	video.updateTimers(cpu);
	assert.deepEqual(events.slice(0, 2), [["draw", 0], ["hblank-dma", 0]]);
	assert.equal(video.vcount, 0);

	cpu.cycles = video.nextEvent;
	video.updateTimers(cpu);
	assert.equal(video.vcount, 1);
	assert.equal(events.filter(([kind]) => kind === "draw").length, 1);

	while (video.vcount < video.VERTICAL_PIXELS) {
		cpu.cycles = video.nextEvent;
		video.updateTimers(cpu);
		cpu.cycles = video.nextEvent;
		video.updateTimers(cpu);
	}
	assert.equal(video.vcount, 160);
	assert.equal(events.filter(([kind]) => kind === "draw").length, 160);
	assert.deepEqual(events.filter(([kind]) => kind === "finish"), [["finish", 160]]);

	while (video.vcount !== 0 || video.inVblank) {
		cpu.cycles = video.nextEvent;
		video.updateTimers(cpu);
		cpu.cycles = video.nextEvent;
		video.updateTimers(cpu);
	}
	assert.equal(cpu.cycles, video.TOTAL_LENGTH);
	assert.equal(events.filter(([kind]) => kind === "start").length, 1);
	const hblankDmaLines = events
		.filter(([kind]) => kind === "hblank-dma")
		.map(([, line]) => line);
	assert.equal(hblankDmaLines.length, video.VERTICAL_PIXELS);
	assert.ok(hblankDmaLines.every((line) => line < video.VERTICAL_PIXELS));
	const captureDmaLines = events
		.filter(([kind]) => kind === "display-start-dma")
		.map(([, line]) => line);
	assert.deepEqual(
		captureDmaLines,
		Array.from({ length: 160 }, (_, index) => index + 2),
		"DMA3 display capture starts at line 2 and includes line 161"
	);
});

test("HBlank DMA OAM updates enter the latched OBJ pipeline on the following scanline", () => {
	const events = [];
	const { video, cpu } = videoHarness(events);
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
	renderer.writeDisplayControl(0x1000);
	renderer.palette.store16(0x202, 0x001f);
	for (let row = 0; row < 8; ++row) {
		renderer.vram.store32(0x10020 + row * 4, 0x11111111);
	}
	renderer.oam.store16(0, 0x0200);
	renderer.oam.store16(2, 0);
	renderer.oam.store16(4, 1);
	const drawScanline = renderer.drawScanline.bind(renderer);
	renderer.drawScanline = (line) => {
		events.push(["draw", line]);
		drawScanline(line);
	};
	video.renderPath = renderer;
	cpu.mmu.runHblankDmas = () => {
		if (video.vcount === 0) {
			// HBlank DMA enables the sprite after line 0 was drawn.
			renderer.oam.store16(0, 1);
		}
	};

	while (events.filter(([kind]) => kind === "draw").length < 3) {
		cpu.cycles = video.nextEvent;
		video.updateTimers(cpu);
	}

	assert.equal(renderer.pixelData.data[240 * 4], 0);
	assert.equal(renderer.pixelData.data[240 * 2 * 4], 248);
});

test("VBlank status stays set through line 227 and clears at line 0", () => {
	const events = [];
	const { video, cpu } = videoHarness(events);
	const advanceScanline = () => {
		const startingVcount = video.vcount;
		while (video.vcount === startingVcount) {
			cpu.cycles = video.nextEvent;
			video.updateTimers(cpu);
		}
	};

	while (video.vcount < video.VERTICAL_PIXELS) {
		advanceScanline();
	}
	assert.equal(video.vcount, 160);
	assert.equal(video.inVblank, true);
	const vblankStart = cpu.cycles;

	while (video.vcount < video.VERTICAL_TOTAL_PIXELS - 1) {
		advanceScanline();
	}
	assert.equal(video.vcount, 227);
	assert.equal(video.inVblank, true);
	assert.deepEqual(events.filter(([kind]) => kind === "oam-prime"), [
		["oam-prime", 227]
	]);

	advanceScanline();
	assert.equal(video.vcount, 0);
	assert.equal(video.inVblank, false);
	assert.equal(cpu.cycles - vblankStart, video.VBLANK_PIXELS * video.HORIZONTAL_LENGTH);
});

test("video catches up every scanline event crossed by a long CPU stall", () => {
	const events = [];
	const { video, cpu } = videoHarness(events);
	cpu.cycles = 2500;

	video.updateTimers(cpu);

	assert.deepEqual(
		events.filter(([kind]) => kind === "draw"),
		[["draw", 0], ["draw", 1]]
	);
	assert.equal(video.vcount, 2);
	assert.equal(video.inHblank, false);
});

test("video restore migrates states written with the old one-line VCOUNT offset", () => {
	const { video } = videoHarness([]);
	const legacyState = video.freeze();
	delete legacyState.timingVersion;
	legacyState.vcount = 159;
	legacyState.vcountSetting = 160;
	legacyState.inVblank = false;
	legacyState.vcounter = false;
	video.defrost(legacyState);

	assert.equal(video.vcount, 160);
	assert.equal(video.inVblank, true);
	assert.equal(video.vcounter, true);
});

test("video restore reconstructs the line-zero OAM latch for older line-227 states", () => {
	const events = [];
	const { video } = videoHarness(events);
	const state = video.freeze();
	state.vcount = video.VERTICAL_TOTAL_PIXELS - 1;
	state.inVblank = true;
	state.renderPath = {};

	video.defrost(state);

	assert.deepEqual(events.filter(([kind]) => kind === "oam-prime"), [
		["oam-prime", 227]
	]);
});

test("DISPSTAT VCOUNT match flag updates when its comparator changes mid-scanline", () => {
	const video = Object.create(Video.prototype);
	Object.assign(video, {
		vcount: 37,
		vcountSetting: 0,
		vcounter: false,
		nextHblank: 1006,
		nextEvent: 0,
		HBLANK_LENGTH: 226,
		HORIZONTAL_LENGTH: 1232,
		TOTAL_LENGTH: 280896
	});

	video.writeDisplayStat(37 << 8);
	assert.equal(video.vcounter, true);
	assert.equal(video.readDisplayStat() & 0x0004, 0x0004);

	video.writeDisplayStat(38 << 8);
	assert.equal(video.vcounter, false);
	assert.equal(video.readDisplayStat() & 0x0004, 0);
});

test("DISPSTAT comparator writes raise VCOUNT IRQ only on a new match edge", () => {
	const events = [];
	const { video } = videoHarness(events);
	const io = new IO();
	io.video = video;
	io.registers = new Uint16Array(0x200);
	video.vcount = 37;

	io.store16(io.DISPSTAT, 0x0020 | (37 << 8));
	io.store16(io.DISPSTAT, 0x0020 | (37 << 8));
	assert.equal(io.loadU16(io.DISPSTAT) & 0xff04, (37 << 8) | 0x0004);
	assert.deepEqual(
		events.filter(([kind]) => kind === "irq"),
		[["irq", video.cpu.irq.IRQ_VCOUNTER]]
	);

	io.store16(io.DISPSTAT, 0x0020 | (38 << 8));
	assert.equal(video.vcounter, false);
	io.store16(io.DISPSTAT, 0x0020 | (37 << 8));
	assert.deepEqual(
		events.filter(([kind]) => kind === "irq"),
		[
			["irq", video.cpu.irq.IRQ_VCOUNTER],
			["irq", video.cpu.irq.IRQ_VCOUNTER]
		]
	);

	const matchedBeforeEnableEvents = [];
	const { video: matchedBeforeEnable } = videoHarness(matchedBeforeEnableEvents);
	const matchedBeforeEnableIO = new IO();
	matchedBeforeEnableIO.video = matchedBeforeEnable;
	matchedBeforeEnableIO.registers = new Uint16Array(0x200);
	matchedBeforeEnable.vcount = 37;
	matchedBeforeEnableIO.store16(matchedBeforeEnableIO.DISPSTAT, 37 << 8);
	matchedBeforeEnableIO.store16(
		matchedBeforeEnableIO.DISPSTAT,
		0x0020 | (37 << 8)
	);
	assert.equal(matchedBeforeEnable.vcounter, true);
	assert.deepEqual(
		matchedBeforeEnableEvents.filter(([kind]) => kind === "irq"),
		[]
	);
});

test("VCOUNT IRQ deadlines follow the current H-Blank phase", () => {
	const events = [];
	const { video, cpu } = videoHarness(events);
	video.vcount = 37;
	video.nextEvent = video.HDRAW_LENGTH;
	video.writeDisplayStat(0x0020 | (38 << 8));
	assert.equal(
		video.nextVcounterIRQ,
		video.HDRAW_LENGTH + video.HBLANK_LENGTH
	);

	video.inHblank = true;
	video.nextEvent = video.HDRAW_LENGTH + video.HBLANK_LENGTH;
	video.nextHblank = video.nextEvent + video.HDRAW_LENGTH;
	video.writeDisplayStat(0x0020 | (39 << 8));
	assert.equal(
		video.nextVcounterIRQ,
		video.nextEvent + video.HORIZONTAL_LENGTH
	);

	video.writeDisplayStat(0x0020 | (38 << 8));
	assert.equal(video.nextVcounterIRQ, video.nextEvent);
	cpu.cycles = video.nextEvent;
	video.updateTimers(cpu);
	assert.equal(video.vcount, 38);
	assert.deepEqual(
		events.filter(([kind]) => kind === "irq"),
		[["irq", video.cpu.irq.IRQ_VCOUNTER]]
	);

	video.writeDisplayStat(0x0020 | (250 << 8));
	assert.equal(video.vcounter, false);
	assert.equal(video.nextVcounterIRQ, 0);
});

test("BIOS access protection accounts for ARM and Thumb PC pipelines", () => {
	const bios = new BIOSView(new ArrayBuffer(0x4000));
	const cpu = {
		PC: 15,
		gprs: new Int32Array(16),
		instructionWidth: 4,
		instruction: null
	};
	bios.mmu = { SIZE_BIOS: 0x4000, cpu };

	cpu.gprs[cpu.PC] = 4;
	assert.equal(bios._checkProtection(), false);
	cpu.gprs[cpu.PC] = 0x4004;
	cpu.instruction = function () {};
	assert.equal(bios._checkProtection(), false);
	cpu.gprs[cpu.PC] = 0x08000008;
	assert.equal(bios._checkProtection(), true);

	cpu.instructionWidth = 2;
	cpu.gprs[cpu.PC] = 0x4000;
	assert.equal(bios._checkProtection(), false);
	cpu.gprs[cpu.PC] = 0x4004;
	assert.equal(bios._checkProtection(), true);
});

test("BIOS word reads align and rotate both protected and unprotected values", () => {
	const data = new ArrayBuffer(0x4000);
	new Uint8Array(data).set([0x11, 0x22, 0x33, 0x44], 0x100);
	const bios = new BIOSView(data);
	assert.deepEqual(
		[0, 1, 2, 3].map((offset) => bios.load32(0x100 + offset)),
		[0x44332211, 0x11443322, 0x22114433, 0x33221144]
	);

	const cpu = {
		PC: 15,
		gprs: new Int32Array(16),
		instructionWidth: 4,
		instruction() {}
	};
	cpu.gprs[cpu.PC] = 0x08000008;
	bios.lastFetchedOpcode = 0x44332211;
	bios.mmu = {
		SIZE_BIOS: 0x4000,
		cpu,
		badMemory: { load32() { throw new Error("protected BIOS read used PC bus"); } }
	};
	assert.equal(bios.load32(0x101), 0x11443322);
});

test("compact HLE BIOS preserves the documented startup, SWI, and IRQ bus values", () => {
	const bios = new BIOSView(new ArrayBuffer(0xdc));
	bios.real = false;
	bios.mmu = { SIZE_BIOS: 0x4000 };
	const cpu = new CPU();
	cpu.mmu = bios.mmu;
	cpu.mmu.bios = bios;

	bios.beginHLEBoot();
	cpu.recordBIOSOpcode(0, 0xe3a0f302, cpu.WORD_SIZE_ARM);
	cpu.recordBIOSOpcode(0x08000000, 0, cpu.WORD_SIZE_ARM);
	assert.equal(bios.lastFetchedOpcode >>> 0, 0xe129f000);
	assert.equal(bios.hleStartupPending, false);

	bios.recordHLESWIReturn(0x08);
	assert.equal(bios.lastFetchedOpcode >>> 0, 0xe3a02004);

	cpu.mode = cpu.MODE_IRQ;
	cpu.recordBIOSOpcode(0x5c, 0xe510f004, cpu.WORD_SIZE_ARM);
	cpu.recordBIOSOpcode(0x08000004, 0, cpu.WORD_SIZE_ARM);
	assert.equal(bios.lastFetchedOpcode >>> 0, 0xe25ef004);
	assert.equal(bios.hleIRQReturnPending, true);

	cpu.mode = cpu.MODE_SYSTEM;
	cpu.recordBIOSOpcode(0x08000008, 0, cpu.WORD_SIZE_ARM);
	assert.equal(bios.lastFetchedOpcode >>> 0, 0xe55ec002);
	assert.equal(bios.hleIRQReturnPending, false);
});

test("ArcTan SWI returns the GBA fixed-point polynomial result", () => {
	const { irq, cpu } = softwareInterruptHarness();
	cpu.gprs[0] = 0x2000;
	irq.swi(0x09);
	assert.equal(cpu.gprs[0], 4836);
	assert.equal(cpu.gprs[1], -4096);
	assert.equal(cpu.gprs[3], 0x9720);
});

test("ArcTan2 SWI returns normalized unsigned turns for all axes", () => {
	const { irq, cpu } = softwareInterruptHarness();
	for (const [x, y, expected] of [
		[1, 0, 0],
		[0, 1, 0x4000],
		[-1, 0, 0x8000],
		[0, -1, 0xc000]
	]) {
		cpu.gprs[0] = x;
		cpu.gprs[1] = y;
		irq.swi(0x0a);
		assert.equal(cpu.gprs[0], expected);
		assert.equal(cpu.gprs[3], 0x170);
	}
	for (const [x, y, expected] of [
		[0x4000, 0x4000, 0x2000],
		[-0x4000, 0x4000, 0x6000],
		[-0x4000, -0x4000, 0xa000],
		[0x4000, -0x4000, 0xe000]
	]) {
		cpu.gprs[0] = x;
		cpu.gprs[1] = y;
		irq.swi(0x0a);
		assert.equal(cpu.gprs[0], expected);
	}
});

test("Sqrt SWI treats register input as unsigned 32-bit", () => {
	const { irq, cpu } = softwareInterruptHarness();
	cpu.gprs[0] = 0x80000000;
	irq.swi(0x08);
	assert.equal(cpu.gprs[0], 46340);

	cpu.gprs[0] = -1;
	irq.swi(0x08);
	assert.equal(cpu.gprs[0], 65535);
});

test("MidiKey2Freq interpolates fixed-point pitches and clamps high keys", () => {
	const { irq, cpu, mmu, base } = softwareInterruptHarness();
	const wave = base + 0x100;
	mmu.store32(wave + 4, 0x10000000);
	cpu.gprs[0] = wave;
	cpu.gprs[1] = 60;
	cpu.gprs[2] = 0;
	irq.swi(0x1f);
	assert.equal(cpu.gprs[0], 0x00040000);

	cpu.gprs[0] = wave;
	cpu.gprs[1] = 60;
	cpu.gprs[2] = 128;
	irq.swi(0x1f);
	assert.equal(cpu.gprs[0], 0x00041e71);

	cpu.gprs[0] = wave;
	cpu.gprs[1] = 178;
	cpu.gprs[2] = 0;
	irq.swi(0x1f);
	assert.equal(cpu.gprs[0], 0x0e411f03);

	cpu.gprs[0] = wave;
	cpu.gprs[1] = -1;
	cpu.gprs[2] = 0xffffffff;
	irq.swi(0x1f);
	assert.equal(cpu.gprs[0], 0x0e411f03);
	for (const [a, b] of [
		[0xffffffff, 0xffffffff],
		[0x80000000, 0xe411f03a],
		[0x12345678, 0x9abcdef0],
		[0xffffffff, 1]
	]) {
		const expected = Number((BigInt(a) * BigInt(b)) >> 32n) >>> 0;
		assert.equal(irq.multiplyHighUnsigned(a, b), expected);
	}
});

test("Div and DivArm SWIs match BIOS zero-divisor edges and signed overflow", () => {
	for (const [opcode, numerator, denominator] of [
		[0x06, 1, 0],
		[0x06, -1, 0],
		[0x06, 0, 0],
		[0x07, 1, 0],
		[0x07, -1, 0],
		[0x07, 0, 0]
	]) {
		const { irq, cpu } = softwareInterruptHarness();
		cpu.gprs[0] = opcode == 0x06 ? numerator : denominator;
		cpu.gprs[1] = opcode == 0x06 ? denominator : numerator;
		irq.swi(opcode);
		assert.deepEqual(
			Array.from(cpu.gprs.slice(0, 4)),
			[numerator == 0 ? 1 : numerator, numerator, 0, 1]
		);
		assert.equal(irq.pendingHLEBIOSCalls.length, 0);
	}

	for (const [opcode, numerator, denominator] of [
		[0x06, -7, 0],
		[0x07, -7, 0]
	]) {
		const { irq, cpu } = softwareInterruptHarness();
		cpu.gprs[0] = opcode == 0x06 ? numerator : denominator;
		cpu.gprs[1] = opcode == 0x06 ? denominator : numerator;
		cpu.gprs[3] = 0x12345678;
		irq.swi(opcode);
		assert.deepEqual(
			Array.from(cpu.gprs.slice(0, 4)),
			opcode == 0x06
				? [numerator, denominator, 0, 0x12345678]
				: [denominator, numerator, 0, 0x12345678]
		);
		assert.equal(irq.pendingHLEBIOSCalls.length, 1);
		assert.equal(irq.pendingHLEBIOSCalls[0].nonReturning, true);
	}

	const { irq, cpu } = softwareInterruptHarness();
	cpu.gprs[0] = -0x80000000;
	cpu.gprs[1] = -1;
	irq.swi(0x06);
	assert.deepEqual(
		Array.from(cpu.gprs.slice(0, 4)),
		[-0x80000000, 0, 0, -0x80000000]
	);
});

test("HLE division models the BIOS service duration", () => {
	const cases = [
		{ numerator: 1, denominator: 1, cycles: 69 },
		{ numerator: 1, denominator: 0, cycles: 69 },
		{ numerator: 0, denominator: 0, cycles: 69 },
		{ numerator: 100, denominator: 7, cycles: 108 },
		{ numerator: 0x7fffffff, denominator: 3, cycles: 446 },
		{ numerator: 0x7fffffff, denominator: 1, cycles: 459 },
		{ numerator: -0x80000000, denominator: -1, cycles: 467 }
	];

	for (const item of cases) {
		const { irq, cpu } = timedDivisionHarness(Infinity);
		cpu.gprs[0] = item.numerator;
		cpu.gprs[1] = item.denominator;
		irq.swi(0x06);
		assert.equal(cpu.cycles, item.cycles);
	}
});

test("non-returning HLE division advances devices without freezing the host", () => {
	const cpu = new CPU();
	const irq = new IRQ();
	cpu.irq = irq;
	irq.cpu = cpu;
	cpu.mmu = {
		wait32() {},
		waitPrefetch32() {},
		wait() {},
		waitPrefetch() {}
	};
	cpu.resetCPU(0x1000);
	irq.core = {
		mmu: { bios: { real: false } },
		sio: null,
		ASSERT: (condition, message) => assert.ok(condition, message)
	};
	irq.io = { IF: 0x202, registers: new Uint16Array(0x200) };
	irq.video = {
		nextEvent: 10,
		updateTimers() { this.nextEvent += 10; }
	};
	irq.audio = { enabled: false, nextEvent: Infinity, updateTimers() {} };
	irq.dma = [0, 1, 2, 3].map(() => ({ doIrq: false, nextIRQ: 0 }));
	irq.nextEvent = 10;
	const div = cpu.compileArm(0xef060000);
	div.writesPC = false;
	div.fixedJump = false;
	div.next = null;
	const nop = () => {};
	nop.writesPC = false;
	nop.fixedJump = false;
	nop.next = null;
	cpu.loadInstruction = () => nop;
	cpu.gprs[0] = 2;
	cpu.gprs[1] = 0;
	cpu.gprs[3] = 0x12345678;
	cpu.instruction = div;

	cpu.step();
	assert.equal(cpu.cycles, 10);
	assert.deepEqual(Array.from(cpu.gprs.slice(0, 4)), [2, 0, 0, 0x12345678]);
	assert.equal(irq.pendingHLEBIOSCalls[0].nonReturning, true);
	const frozenIRQ = irq.freeze();
	irq.pendingHLEBIOSCalls = [];
	irq.defrost(frozenIRQ);
	assert.equal(irq.pendingHLEBIOSCalls[0].nonReturning, true);
	const heldPc = cpu.gprs[cpu.PC];

	cpu.step();
	assert.equal(cpu.cycles, 20);
	assert.equal(cpu.gprs[cpu.PC], heldPc);
	assert.equal(cpu.instruction, null);

	cpu.resetCPU(0x2000);
	assert.equal(irq.pendingHLEBIOSCalls.length, 0);
});

test("non-returning HLE division does not record a completed BIOS return", () => {
	const { irq, cpu } = softwareInterruptHarness();
	let returns = 0;
	irq.core.mmu.bios = {
		real: false,
		recordHLESWIReturn() { ++returns; }
	};
	cpu.gprs[0] = 2;
	cpu.gprs[1] = 0;
	irq.swi(0x06);
	assert.equal(returns, 0);

	const returning = softwareInterruptHarness();
	returning.irq.core.mmu.bios = {
		real: false,
		recordHLESWIReturn() { ++returns; }
	};
	returning.cpu.gprs[0] = 1;
	returning.cpu.gprs[1] = 0;
	returning.irq.swi(0x06);
	assert.equal(returns, 1);
});

test("HLE division resumes after an IRQ and saves its pending state", () => {
	const { irq, cpu } = timedDivisionHarness(200);
	cpu.gprs[0] = 0x7fffffff;
	cpu.gprs[1] = 3;
	cpu.gprs[3] = 0x12345678;
	irq.swi(0x06);

	assert.equal(cpu.mode, cpu.MODE_IRQ);
	assert.equal(cpu.cycles, 200);
	assert.deepEqual(Array.from(cpu.gprs.slice(0, 4)), [0x7fffffff, 3, 0, 0x12345678]);
	assert.equal(irq.pendingHLEBIOSCalls[0].cyclesRemaining, 246);

	const frozen = irq.freeze();
	irq.pendingHLEBIOSCalls[0].cyclesRemaining = 0;
	irq.defrost(frozen);
	assert.equal(irq.pendingHLEBIOSCalls[0].cyclesRemaining, 246);

	cpu.cycles += 80;
	cpu.mode = cpu.MODE_SYSTEM;
	cpu.execMode = cpu.MODE_ARM;
	cpu.gprs[cpu.PC] = irq.pendingHLEBIOSCalls[0].resumeAddress + cpu.instructionWidth;
	irq.resumeHLEBIOSCallIfReady();

	assert.equal(cpu.cycles, 526);
	assert.equal(irq.pendingHLEBIOSCalls.length, 0);
	assert.deepEqual(Array.from(cpu.gprs.slice(0, 4)), [0x2aaaaaaa, 1, 0, 0x2aaaaaaa]);
});

test("CPU resumes HLE division after the interrupt handler returns", () => {
	for (const execMode of [0, 1]) {
		const cpu = new CPU();
		const irq = new IRQ();
		cpu.irq = irq;
		irq.cpu = cpu;
		cpu.mmu = {
			wait32() {},
			waitPrefetch32() {},
			wait() {},
			waitPrefetch() {}
		};
		cpu.resetCPU(0x1000);
		if (execMode == cpu.MODE_THUMB) {
			cpu.switchExecMode(execMode);
			cpu.gprs[cpu.PC] = 0x1002;
		}
		irq.core = {
			mmu: { bios: { real: false } },
			ASSERT: (condition, message) => assert.ok(condition, message)
		};
		irq.io = { IF: 0x202, registers: new Uint16Array(0x200) };
		irq.enable = true;
		irq.enabledIRQs = irq.MASK_VBLANK;
		irq.video = {
			nextEvent: 200,
			updateTimers() {
				if (cpu.cycles >= this.nextEvent && this.nextEvent !== Infinity) {
					this.nextEvent = Infinity;
					irq.raiseIRQ(irq.IRQ_VBLANK);
				}
			}
		};
		irq.audio = { enabled: false, nextEvent: Infinity, updateTimers() {} };
		irq.dma = [0, 1, 2, 3].map(() => ({ doIrq: false, nextIRQ: 0 }));
		irq.nextEvent = 200;
		const nop = () => {};
		nop.writesPC = false;
		nop.fixedJump = false;
		nop.next = null;
		const biosIRQReturn = cpu.compileArm(0xe25ef004);
		const irqReturn = function () {
			irq.dismissIRQs(irq.MASK_VBLANK);
			biosIRQReturn();
		};
		irqReturn.writesPC = biosIRQReturn.writesPC;
		irqReturn.fixedJump = biosIRQReturn.fixedJump;
		irqReturn.next = null;
		const loadTestInstruction = (address) => {
			if (address == cpu.BASE_IRQ) {
				return irqReturn;
			}
			return nop;
		};
		cpu.loadInstruction = loadTestInstruction;
		cpu.gprs[0] = 0x7fffffff;
		cpu.gprs[1] = 3;
		const swi = function () { irq.swi(0x06); };
		swi.mayStartHLEBIOSCall = true;
		swi.writesPC = false;
		swi.fixedJump = false;
		swi.next = null;
		cpu.instruction = swi;

		cpu.step();
		assert.equal(cpu.mode, cpu.MODE_IRQ);
		assert.equal(cpu.cycles, 200);
		assert.equal(cpu.gprs[0], 0x7fffffff);

		cpu.loadInstruction = loadTestInstruction;
		cpu.step();
		assert.equal(cpu.mode, cpu.MODE_SYSTEM);
		assert.equal(!!cpu.execMode, !!execMode);
		assert.equal(cpu.gprs[cpu.PC] - cpu.instructionWidth, 0x1000 + cpu.instructionWidth);
		assert.equal(cpu.gprs[0], 0x7fffffff);

		cpu.loadInstruction = loadTestInstruction;
		cpu.step();
		assert.equal(cpu.gprs[0], 0x2aaaaaaa);
		assert.equal(cpu.gprs[1], 1);
		assert.equal(cpu.gprs[3], 0x2aaaaaaa);
		assert.equal(irq.pendingHLEBIOSCalls.length, 0);
	}
});

test("CPU snapshots restore ARM and Thumb execution modes", () => {
	function makeCpu() {
		const cpu = new CPU();
		cpu.irq = { clear() {} };
		cpu.resetCPU(0x08000000);
		return cpu;
	}

	for (const execMode of [0, 1]) {
		const savedCpu = makeCpu();
		savedCpu.switchExecMode(execMode);
		savedCpu.gprs[savedCpu.PC] = 0x08000100;
		const snapshot = savedCpu.freeze();
		assert.equal(snapshot.execMode, execMode);

		const restoredCpu = makeCpu();
		restoredCpu.switchExecMode(
			execMode === restoredCpu.MODE_ARM
				? restoredCpu.MODE_THUMB
				: restoredCpu.MODE_ARM
		);
		restoredCpu.defrost(snapshot);
		assert.equal(restoredCpu.execMode, execMode);
		assert.equal(
			restoredCpu.instructionWidth,
			execMode === restoredCpu.MODE_ARM
				? restoredCpu.WORD_SIZE_ARM
				: restoredCpu.WORD_SIZE_THUMB
		);
		assert.equal(
			restoredCpu.loadInstruction,
			execMode === restoredCpu.MODE_ARM
				? restoredCpu.loadInstructionArm
				: restoredCpu.loadInstructionThumb
		);
	}

	const legacySnapshot = makeCpu().freeze();
	delete legacySnapshot.execMode;
	const legacyRestore = makeCpu();
	legacyRestore.switchExecMode(legacyRestore.MODE_THUMB);
	legacyRestore.defrost(legacySnapshot);
	assert.equal(legacyRestore.execMode, legacyRestore.MODE_THUMB);
	assert.equal(legacyRestore.instructionWidth, legacyRestore.WORD_SIZE_THUMB);
});

test("compiled ARM and Thumb SWIs alone opt into the post-instruction HLE check", () => {
	const cpu = new CPU();
	assert.equal(cpu.compileArm(0xef060000).mayStartHLEBIOSCall, true);
	assert.equal(cpu.compileThumb(0xdf06).mayStartHLEBIOSCall, true);
	assert.equal(cpu.compileArm(0xe1a00000).mayStartHLEBIOSCall, undefined);
	assert.equal(cpu.compileThumb(0x46c0).mayStartHLEBIOSCall, undefined);
});

test("HLE division resumes at the correct Thumb address after an IRQ", () => {
	const { irq, cpu } = timedDivisionHarness(200);
	cpu.MODE_THUMB = 1;
	cpu.instructionWidth = 2;
	cpu.execMode = cpu.MODE_THUMB;
	cpu.gprs[cpu.PC] = 0x1004;
	cpu.gprs[0] = 0x7fffffff;
	cpu.gprs[1] = 3;
	irq.swi(0x06);

	const pending = irq.pendingHLEBIOSCalls[0];
	assert.equal(pending.resumeAddress, 0x1002);
	assert.equal(cpu.gprs[0], 0x7fffffff);

	cpu.cycles += 80;
	cpu.mode = cpu.MODE_SYSTEM;
	cpu.execMode = cpu.MODE_THUMB;
	cpu.gprs[cpu.PC] = pending.resumeAddress + cpu.instructionWidth;
	irq.resumeHLEBIOSCallIfReady();

	assert.equal(irq.pendingHLEBIOSCalls.length, 0);
	assert.equal(cpu.gprs[0], 0x2aaaaaaa);
	assert.equal(cpu.gprs[1], 1);
});

test("nested IRQ division does not overwrite the interrupted HLE call", () => {
	const { irq, cpu } = timedDivisionHarness(200);
	cpu.gprs[0] = 0x7fffffff;
	cpu.gprs[1] = 3;
	irq.swi(0x06);
	assert.equal(irq.pendingHLEBIOSCalls.length, 1);

	cpu.gprs[0] = 100;
	cpu.gprs[1] = 7;
	irq.swi(0x06);
	assert.equal(irq.pendingHLEBIOSCalls.length, 1);
	assert.deepEqual(Array.from(cpu.gprs.slice(0, 2)), [14, 2]);

	const interruptedCall = irq.pendingHLEBIOSCalls[0];
	cpu.cycles += 80;
	cpu.mode = cpu.MODE_SYSTEM;
	cpu.execMode = cpu.MODE_ARM;
	cpu.gprs[cpu.PC] = interruptedCall.resumeAddress + cpu.instructionWidth;
	irq.resumeHLEBIOSCallIfReady();

	assert.equal(irq.pendingHLEBIOSCalls.length, 0);
	assert.deepEqual(Array.from(cpu.gprs.slice(0, 4)), [0x2aaaaaaa, 1, 0, 0x2aaaaaaa]);
});

test("ARM ADC and SBC calculate overflow from the original shifter operand", () => {
	const cpu = new CPU();
	cpu.mmu = { waitPrefetch32() {} };
	cpu.gprs[0] = 0x7fffffff;
	cpu.shifterOperand = 0x7fffffff;
	cpu.cpsrC = 1;
	cpu.armCompiler.constructADCS(2, 0, () => {}, null)();
	assert.equal(cpu.gprs[2], -1);
	assert.equal(cpu.cpsrV, true);

	cpu.gprs[0] = 0x7fffffff;
	cpu.shifterOperand = 0x7fffffff;
	cpu.cpsrC = 0;
	cpu.armCompiler.constructSBCS(2, 0, () => {}, null)();
	assert.equal(cpu.gprs[2], -1);
	assert.equal(cpu.cpsrV, false);
	assert.equal(cpu.cpsrC, false);

	cpu.gprs[0] = -1;
	cpu.shifterOperand = -1;
	cpu.cpsrC = 0;
	cpu.armCompiler.constructSBCS(2, 0, () => {}, null)();
	assert.equal(cpu.gprs[2], -1);
	assert.equal(cpu.cpsrC, false);
});

test("ARM RSC preserves carry and overflow at unsigned wraparound", () => {
	const cpu = new CPU();
	cpu.mmu = { waitPrefetch32() {} };
	cpu.gprs[0] = 0x7fffffff;
	cpu.shifterOperand = 0x7fffffff;
	cpu.cpsrC = 0;
	cpu.armCompiler.constructRSCS(2, 0, () => {}, null)();
	assert.equal(cpu.gprs[2], -1);
	assert.equal(cpu.cpsrV, false);
	assert.equal(cpu.cpsrC, false);

	cpu.gprs[0] = -1;
	cpu.shifterOperand = 0;
	cpu.cpsrC = 0;
	cpu.armCompiler.constructRSCS(2, 0, () => {}, null)();
	assert.equal(cpu.gprs[2], 0);
	assert.equal(cpu.cpsrC, false);
});

test("Thumb ADC and SBC calculate flags across carry and borrow boundaries", () => {
	const cpu = new CPU();
	cpu.mmu = { waitPrefetch() {} };
	cpu.gprs[0] = 0x7fffffff;
	cpu.gprs[1] = 0x7fffffff;
	cpu.cpsrC = 1;
	cpu.thumbCompiler.constructADC(0, 1)();
	assert.equal(cpu.gprs[0], -1);
	assert.equal(cpu.cpsrV, true);

	cpu.gprs[0] = 0x7fffffff;
	cpu.gprs[1] = 0x7fffffff;
	cpu.cpsrC = 0;
	cpu.thumbCompiler.constructSBC(0, 1)();
	assert.equal(cpu.gprs[0], -1);
	assert.equal(cpu.cpsrV, false);
	assert.equal(cpu.cpsrC, false);

	cpu.gprs[0] = -1;
	cpu.gprs[1] = -1;
	cpu.cpsrC = 0;
	cpu.thumbCompiler.constructSBC(0, 1)();
	assert.equal(cpu.gprs[0], -1);
	assert.equal(cpu.cpsrC, false);
});

test("ARM PC operand reads PC+12 for register-controlled shifts", () => {
	const cpu = new CPU();
	cpu.mmu = { waitPrefetch32() {} };
	cpu.gprs[cpu.PC] = 0x1008;
	cpu.compileArm(0xe08f0010)(); // add r0, pc, r0, lsl r0
	assert.equal(cpu.gprs[0], 0x100c);

	cpu.gprs[cpu.PC] = 0x1008;
	cpu.compileArm(0xe28f0000)(); // add r0, pc, #0
	assert.equal(cpu.gprs[0], 0x1008);
});

test("ARM test instructions with PC in Rd restore CPSR from SPSR", () => {
	for (const opcode of [0xe11ff000, 0xe13ff000, 0xe15ff000, 0xe17ff000]) {
		const cpu = new CPU();
		cpu.mmu = { waitPrefetch32() {} };
		cpu.irq = { testIRQ() {} };
		cpu.mode = cpu.MODE_FIQ;
		cpu.bankedRegisters = Array.from({ length: 6 }, () => new Int32Array(7));
		cpu.bankedSPSRs = new Int32Array(6);
		cpu.bankedRegisters[0][2] = 32;
		cpu.gprs[8] = 64;
		cpu.spsr = cpu.MODE_SYSTEM;
		cpu.gprs[cpu.PC] = 0x08000100;

		const operation = cpu.compileArm(opcode);
		assert.equal(operation.writesPC, false, opcode.toString(16));
		operation();

		assert.equal(cpu.mode, cpu.MODE_SYSTEM, opcode.toString(16));
		assert.equal(cpu.gprs[8], 32, opcode.toString(16));
		assert.equal(cpu.gprs[cpu.PC], 0x08000100, opcode.toString(16));
	}
});

test("FIQ banked registers survive FIQ, IRQ, and System mode switches", () => {
	const cpu = new CPU();
	cpu.mode = cpu.MODE_SYSTEM;
	cpu.gprs[8] = 10;
	cpu.gprs[9] = 11;
	cpu.gprs[10] = 12;
	cpu.gprs[11] = 13;
	cpu.gprs[12] = 14;
	cpu.gprs[cpu.SP] = 0x130;
	cpu.gprs[cpu.LR] = 0x140;
	cpu.spsr = 0x1f;
	cpu.bankedRegisters = [
		new Int32Array(7),
		new Int32Array(7),
		new Int32Array(2),
		new Int32Array(2),
		new Int32Array(2),
		new Int32Array(2)
	];
	cpu.bankedSPSRs = new Int32Array(6);

	cpu.switchMode(cpu.MODE_FIQ);
	assert.deepEqual(Array.from(cpu.gprs.slice(8, 13)), [0, 0, 0, 0, 0]);
	cpu.gprs[8] = 20;
	cpu.gprs[9] = 21;
	cpu.gprs[10] = 22;
	cpu.gprs[11] = 23;
	cpu.gprs[12] = 24;
	cpu.gprs[cpu.SP] = 0x230;
	cpu.gprs[cpu.LR] = 0x240;
	cpu.spsr = cpu.MODE_SYSTEM;

	cpu.switchMode(cpu.MODE_IRQ);
	assert.deepEqual(Array.from(cpu.gprs.slice(8, 13)), [10, 11, 12, 13, 14]);
	assert.equal(cpu.gprs[cpu.SP], 0);
	assert.equal(cpu.gprs[cpu.LR], 0);
	cpu.gprs[cpu.SP] = 0x330;
	cpu.gprs[cpu.LR] = 0x340;
	cpu.spsr = cpu.MODE_SUPERVISOR;

	cpu.switchMode(cpu.MODE_FIQ);
	assert.deepEqual(Array.from(cpu.gprs.slice(8, 13)), [20, 21, 22, 23, 24]);
	assert.equal(cpu.gprs[cpu.SP], 0x230);
	assert.equal(cpu.gprs[cpu.LR], 0x240);
	assert.equal(cpu.spsr, cpu.MODE_SYSTEM);

	cpu.switchMode(cpu.MODE_SYSTEM);
	assert.deepEqual(Array.from(cpu.gprs.slice(8, 13)), [10, 11, 12, 13, 14]);
	assert.equal(cpu.gprs[cpu.SP], 0x130);
	assert.equal(cpu.gprs[cpu.LR], 0x140);
	assert.equal(cpu.spsr, 0x1f);
});

test("ARM word stores of PC include the extra pipeline word", () => {
	const cpu = new CPU();
	const writes = [];
	cpu.mmu = {
		wait32() {},
		waitPrefetch32() {},
		waitMulti32() {},
		store32(address, value) { writes.push([address, value]); }
	};
	cpu.gprs[cpu.PC] = 0x1008;
	cpu.gprs[11] = 0x2000;
	const storePC = cpu.compileArm(0xe58bf000); // str pc, [r11]
	assert.equal(storePC.writesPC, false);
	storePC();
	cpu.armCompiler.constructSTM(1 << cpu.PC, () => 0x3000, null)();
	cpu.gprs[0] = 0x4000;
	cpu.compileArm(0xe5a00004)(); // str r0, [r0, 4]!

	assert.deepEqual(writes, [
		[0x2000, 0x100c],
		[0x3000, 0x100c],
		[0x4004, 0x4000]
	]);
	assert.equal(cpu.gprs[0], 0x4004);
});

test("ARM empty block transfer lists access PC and update the base by 64 bytes", () => {
	const cpu = new CPU();
	const writes = [];
	const memory = new Map([[0x1000, 0x08001234]]);
	cpu.mmu = {
		wait32() {},
		waitPrefetch32() {},
		waitMulti32() {},
		load32(address) { return memory.get(address) || 0; },
		store32(address, value) { writes.push([address, value]); }
	};
	cpu.gprs[0] = 0x1000;
	const load = cpu.compileArm(0xe8b00000); // ldmia r0!, {}
	assert.equal(load.writesPC, true);
	load();
	assert.equal(cpu.gprs[cpu.PC], 0x08001234);
	assert.equal(cpu.gprs[0], 0x1040);

	cpu.gprs[0] = 0x2000;
	cpu.gprs[cpu.PC] = 0x08002008;
	const store = cpu.compileArm(0xe8a00000); // stmia r0!, {}
	assert.equal(store.writesPC, false);
	store();
	assert.deepEqual(writes, [[0x2000, 0x0800200c]]);
	assert.equal(cpu.gprs[0], 0x2040);
});

test("ARM LDM loads a writeback base register when it is in the list", () => {
	const cpu = new CPU();
	const memory = new Map([[0x1000, 0x0a], [0x1004, 0x0b]]);
	cpu.mmu = {
		waitPrefetch32() {},
		waitMulti32() {},
		load32(address) { return memory.get(address) || 0; }
	};
	cpu.gprs[1] = 0x1000;
	const load = cpu.compileArm(0xe8b10006); // ldmia r1!, {r1, r2}
	load();
	assert.equal(cpu.gprs[1], 0x0a);
	assert.equal(cpu.gprs[2], 0x0b);
});

test("ARM execution from VRAM preserves its two prefetched instructions", () => {
	const originalAddEventListener = context.window.addEventListener;
	context.window.addEventListener = () => {};
	try {
		const gba = new GBA();
		gba.reset();
		const cpu = gba.cpu;
		const mmu = gba.mmu;
		const address = mmu.BASE_VRAM + 0x100;
		for (const [offset, opcode] of [
			[0, 0xe5802000], // str r2, [r0]
			[4, 0xe5812000], // str r2, [r1]
			[8, 0xe3520000], // cmp r2, #0
			[12, 0x0a000000], // beq to the pass instruction
			[16, 0xe3a03001], // mov r3, #1 (failure)
			[20, 0xe3a03002] // mov r3, #2 (pass)
		]) {
			mmu.store32(address + offset, opcode);
		}
		cpu.resetCPU(address);
		cpu.gprs[0] = address + 8;
		cpu.gprs[1] = address + 12;
		cpu.gprs[2] = 0;
		for (let i = 0; i < 5; ++i) {
			cpu.step();
		}
		assert.equal(cpu.gprs[3], 2);
	} finally {
		context.window.addEventListener = originalAddEventListener;
	}
});

test("Thumb empty block transfer lists transfer PC and update the base by 64 bytes", () => {
	const cpu = new CPU();
	const writes = [];
	cpu.mmu = {
		wait() {},
		waitPrefetch() {},
		waitMulti32() {},
		load32(address) { return address === 0x1000 ? 0x08001234 : 0; },
		store32(address, value) { writes.push([address, value]); }
	};
	cpu.gprs[0] = 0x1000;
	const load = cpu.compileThumb(0xc800); // ldmia r0!, {}
	assert.equal(load.writesPC, true);
	load();
	assert.equal(cpu.gprs[cpu.PC], 0x08001234);
	assert.equal(cpu.gprs[0], 0x1040);

	cpu.gprs[0] = 0x2000;
	cpu.gprs[cpu.PC] = 0x08002004;
	const store = cpu.compileThumb(0xc000); // stmia r0!, {}
	assert.equal(store.writesPC, false);
	store();
	assert.deepEqual(writes, [[0x2000, 0x08002006]]);
	assert.equal(cpu.gprs[0], 0x2040);
});

test("Thumb STM stores the updated base when the base is not the first listed register", () => {
	const cpu = new CPU();
	const writes = [];
	cpu.mmu = {
		wait() {},
		waitMulti32() {},
		store32(address, value) { writes.push([address, value]); }
	};
	cpu.gprs[1] = 0x1000;
	cpu.gprs[2] = 0x2222;
	cpu.gprs[3] = 0x3333;
	cpu.compileThumb(0xc10f)(); // stmia r1!, {r0-r3}
	assert.deepEqual(writes, [
		[0x1000, 0],
		[0x1004, 0x1010],
		[0x1008, 0x2222],
		[0x100c, 0x3333]
	]);
	assert.equal(cpu.gprs[1], 0x1010);
});

test("ARM SWPB zero-extends the byte it reads", () => {
	const cpu = new CPU();
	let stored = null;
	cpu.mmu = {
		waitPrefetch32() {},
		wait() {},
		load8() { return -1; },
		loadU8() { return 0xff; },
		store8(address, value) { stored = [address, value]; }
	};
	cpu.gprs[0] = 0x2000;
	cpu.gprs[1] = 0x123;
	cpu.armCompiler.constructSWPB(2, 0, 1, null)();

	assert.equal(cpu.gprs[2], 0xff);
	assert.deepEqual(stored, [0x2000, 0x123]);
});

test("ARM long multiply and accumulate keep all 64 result bits", () => {
	const cpu = new CPU();
	cpu.mmu = { waitPrefetch32() {}, waitMul() {} };
	cpu.gprs[2] = 0x7fffffff;
	cpu.gprs[3] = 0x7fffffff;
	cpu.armCompiler.constructSMULL(1, 0, 2, 3, null)();
	const signedProduct = BigInt.asUintN(
		64,
		BigInt.asIntN(32, 0x7fffffffn) * BigInt.asIntN(32, 0x7fffffffn)
	);
	assert.equal(cpu.gprs[0] >>> 0, Number(signedProduct & 0xffffffffn));
	assert.equal(cpu.gprs[1] >>> 0, Number(signedProduct >> 32n));

	cpu.gprs[2] = -1;
	cpu.gprs[3] = -1;
	cpu.armCompiler.constructUMULL(1, 0, 2, 3, null)();
	const unsignedProduct = 0xffffffffn * 0xffffffffn;
	assert.equal(cpu.gprs[0] >>> 0, Number(unsignedProduct & 0xffffffffn));
	assert.equal(cpu.gprs[1] >>> 0, Number(unsignedProduct >> 32n));

	const a = 1967335287;
	const b = 3442499178;
	const low = 635173569;
	const high = 1264358700;
	cpu.cycles = 0;
	cpu.gprs[0] = low;
	cpu.gprs[1] = high;
	cpu.gprs[2] = a;
	cpu.gprs[3] = b;
	cpu.armCompiler.constructSMLAL(1, 0, 3, 2, null)();
	const signedAccumulate = BigInt.asUintN(
		64,
		(BigInt(high) << 32n) +
			BigInt(low) +
			BigInt.asIntN(32, BigInt(a)) * BigInt.asIntN(32, BigInt(b))
	);
	assert.equal(cpu.gprs[0] >>> 0, Number(signedAccumulate & 0xffffffffn));
	assert.equal(cpu.gprs[1] >>> 0, Number(signedAccumulate >> 32n));

	cpu.gprs[0] = low;
	cpu.gprs[1] = high;
	cpu.armCompiler.constructUMLAL(1, 0, 3, 2, null)();
	const unsignedAccumulate = BigInt.asUintN(
		64,
		(BigInt(high) << 32n) +
			BigInt(low) +
			BigInt(a >>> 0) * BigInt(b)
	);
	assert.equal(cpu.gprs[0] >>> 0, Number(unsignedAccumulate & 0xffffffffn));
	assert.equal(cpu.gprs[1] >>> 0, Number(unsignedAccumulate >> 32n));
});

test("ARM long multiply variants match 64-bit arithmetic across deterministic vectors", () => {
	const cpu = new CPU();
	cpu.mmu = { waitPrefetch32() {}, waitMul() {} };
	const smull = cpu.armCompiler.constructSMULL(1, 0, 3, 2, null);
	const umull = cpu.armCompiler.constructUMULL(1, 0, 3, 2, null);
	const smlal = cpu.armCompiler.constructSMLAL(1, 0, 3, 2, null);
	const umlal = cpu.armCompiler.constructUMLAL(1, 0, 3, 2, null);
	const vectors = [
		[0, 0],
		[1, 0xffffffff],
		[0x7fffffff, 0x7fffffff],
		[0x80000000, 0x80000000],
		[0xffffffff, 0xffffffff],
		[0x0000ffff, 0xffff0000],
		[0x00010000, 0x00010000]
	];
	let seed = 0x12345678;
	function nextU32() {
		seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
		return seed >>> 0;
	}
	for (let i = 0; i < 64; ++i) {
		vectors.push([nextU32(), nextU32()]);
	}

	for (const [a, b] of vectors) {
		cpu.gprs[2] = a;
		cpu.gprs[3] = b;
		smull();
		const signedProduct = BigInt.asUintN(
			64,
			BigInt.asIntN(32, BigInt(a)) * BigInt.asIntN(32, BigInt(b))
		);
		assert.equal(cpu.gprs[0] >>> 0, Number(signedProduct & 0xffffffffn));
		assert.equal(cpu.gprs[1] >>> 0, Number(signedProduct >> 32n));

		umull();
		const unsignedProduct = BigInt(a) * BigInt(b);
		assert.equal(cpu.gprs[0] >>> 0, Number(unsignedProduct & 0xffffffffn));
		assert.equal(cpu.gprs[1] >>> 0, Number(unsignedProduct >> 32n));

		const low = nextU32();
		const high = nextU32();
		cpu.gprs[0] = low;
		cpu.gprs[1] = high;
		cpu.cycles = 0;
		smlal();
		const signedSum = BigInt.asUintN(
			64,
			(BigInt(high) << 32n) +
				BigInt(low) +
				BigInt.asIntN(32, BigInt(a)) * BigInt.asIntN(32, BigInt(b))
		);
		assert.equal(cpu.gprs[0] >>> 0, Number(signedSum & 0xffffffffn));
		assert.equal(cpu.gprs[1] >>> 0, Number(signedSum >> 32n));

		cpu.gprs[0] = low;
		cpu.gprs[1] = high;
		cpu.cycles = 0;
		umlal();
		const unsignedSum = BigInt.asUintN(
			64,
			(BigInt(high) << 32n) + BigInt(low) + BigInt(a) * BigInt(b)
		);
		assert.equal(cpu.gprs[0] >>> 0, Number(unsignedSum & 0xffffffffn));
		assert.equal(cpu.gprs[1] >>> 0, Number(unsignedSum >> 32n));
	}
});

test("ARM register ROR uses the pipelined PC value for Rm", () => {
	const cpu = new CPU();
	cpu.gprs[cpu.PC] = 0x12345678;
	cpu.gprs[0] = 1;
	cpu.armCompiler.constructAddressingMode1ROR(0, cpu.PC)();
	const value = 0x1234567c;
	const expected = (value >>> 1) | (value << 31);
	assert.equal(cpu.shifterOperand, expected);
	assert.equal(cpu.shifterCarryOut, value & 1);
});

test("ARM multiply-accumulate instructions time the source register value", () => {
	const timedValues = [];
	const cpu = new CPU();
	cpu.mmu = {
		waitPrefetch32() {},
		waitMul(value) { timedValues.push(value); }
	};
	cpu.gprs[0] = 3;
	cpu.gprs[1] = 5;
	cpu.gprs[2] = 0x76543210;
	cpu.gprs[3] = 0x12345678;
	cpu.gprs[4] = 0;
	cpu.cycles = 0;
	[
		cpu.armCompiler.constructMLA(4, 0, 3, 2, null),
		cpu.armCompiler.constructMLAS(4, 0, 3, 2, null),
		cpu.armCompiler.constructSMLAL(1, 0, 3, 2, null),
		cpu.armCompiler.constructSMLALS(1, 0, 3, 2, null),
		cpu.armCompiler.constructUMLAL(1, 0, 3, 2, null),
		cpu.armCompiler.constructUMLALS(1, 0, 3, 2, null)
	].forEach((instruction) => instruction());
	assert.deepEqual(timedValues, Array(6).fill(0x12345678));
});

test("HALT advances hardware events and resumes on an enabled IRQ without IME", () => {
	const irq = new IRQ();
	let raisedCpuIRQ = false;
	const cpu = {
		cycles: 100,
		raiseIRQ() { raisedCpuIRQ = true; }
	};
	const video = {
		nextEvent: 110,
		hblankIRQ: false,
		vblankIRQ: false,
		vcounterIRQ: false,
		updateTimers() {
			this.nextEvent = 120;
			irq.raiseIRQ(irq.IRQ_VBLANK);
		}
	};
	irq.cpu = cpu;
	irq.core = { ASSERT() {} };
	irq.video = video;
	irq.audio = { enabled: false, updateTimers() {} };
	irq.io = { IF: 0x202, registers: new Uint16Array(0x200) };
	irq.enable = false;
	irq.enabledIRQs = irq.MASK_VBLANK;
	irq.interruptFlags = 0;
	irq.timersEnabled = 0;
	irq.dma = Array.from({ length: 4 }, () => ({ enable: false }));

	assert.doesNotThrow(() => irq.halt());
	assert.equal(irq.halted, true);
	assert.equal(irq.stepHalt(), false);
	assert.equal(cpu.cycles, 110);
	assert.equal(irq.halted, false);
	assert.equal(irq.interruptFlags & irq.MASK_VBLANK, irq.MASK_VBLANK);
	assert.equal(raisedCpuIRQ, false);
});

test("HALTCNT STOP enters a frozen state and only an enabled wake IRQ resumes it", () => {
	let stopCalls = 0;
	let haltCalls = 0;
	const io = Object.create(IO.prototype);
	io.HALTCNT = 0x301;
	io.registers = new Uint16Array(0x200);
	io.core = {
		irq: {
			halt() { ++haltCalls; },
			stop() { ++stopCalls; }
		}
	};
	io.store8(io.HALTCNT, 0x80);
	assert.equal(stopCalls, 1);
	io.store8(io.HALTCNT, 0);
	assert.equal(haltCalls, 1, "HALT writes keep their original behavior");

	const audioPauseCalls = [];
	let raisedCpuIRQ = false;
	const irq = new IRQ();
	irq.io = {
		IF: 0x202,
		KEYCNT: 0x132,
		keypad: { currentDown: 0x03ff },
		registers: new Uint16Array(0x200)
	};
	irq.io.registers[irq.io.KEYCNT >> 1] = 0x4001; // A key interrupt enabled
	irq.cpu = { raiseIRQ() { raisedCpuIRQ = true; } };
	irq.core = {
		running: true,
		paused: false,
		audio: { pause(value) { audioPauseCalls.push(value); } }
	};
	irq.dma = Array.from({ length: 4 }, () => ({ enable: false }));
	irq.timers = Array.from({ length: 4 }, () => ({ enable: false }));
	irq.nextEvent = 0;
	irq.springIRQ = false;
	irq.pendingHLEBIOSCalls = [];
	irq.enabledIRQs = irq.MASK_KEYPAD;
	irq.enable = false; // IE wakes STOP even when IME prevents IRQ dispatch.
	irq.stop();
	assert.equal(irq.stopped, true);
	assert.deepEqual(audioPauseCalls, [true]);
	const restoredIRQ = new IRQ();
	const stoppedSnapshot = irq.freeze();
	restoredIRQ.defrost(stoppedSnapshot);
	assert.equal(restoredIRQ.stopped, true, "save states preserve STOP mode");
	delete stoppedSnapshot.stopped;
	restoredIRQ.defrost(stoppedSnapshot);
	assert.equal(restoredIRQ.stopped, false, "older save states default to running");

	irq.raiseIRQ(irq.IRQ_VBLANK);
	assert.equal(irq.stopped, true, "a non-wake IRQ must not resume STOP");
	irq.keypadInputChanged(0x03ff, 0x03fe);
	assert.equal(irq.stopped, false);
	assert.equal(irq.interruptFlags & irq.MASK_KEYPAD, irq.MASK_KEYPAD);
	assert.deepEqual(audioPauseCalls, [true, false]);
	assert.equal(raisedCpuIRQ, false);
});

test("BIOS Stop SWI enters STOP and honors an already pending wake source", () => {
	const { irq, warnings } = softwareInterruptHarness();
	const audioPauseCalls = [];
	irq.core.audio = { pause(value) { audioPauseCalls.push(value); } };
	irq.enabledIRQs = irq.MASK_KEYPAD;
	irq.interruptFlags = 0;

	assert.doesNotThrow(() => irq.swi(0x03));
	assert.equal(irq.stopped, true);
	assert.equal(irq.halted, false);
	assert.deepEqual(audioPauseCalls, [true]);
	assert.deepEqual(warnings, []);

	const { irq: alreadyAwake } = softwareInterruptHarness();
	const awakePauseCalls = [];
	alreadyAwake.core.audio = {
		pause(value) { awakePauseCalls.push(value); }
	};
	alreadyAwake.enabledIRQs = alreadyAwake.MASK_KEYPAD;
	alreadyAwake.interruptFlags = alreadyAwake.MASK_KEYPAD;
	alreadyAwake.swi(0x03);
	assert.equal(alreadyAwake.stopped, false);
	assert.deepEqual(awakePauseCalls, []);
});

test("BIOS CustomHalt SWI writes the low byte of r2 through HALTCNT", () => {
	const { irq, cpu, io, warnings } = softwareInterruptHarness();
	io.HALTCNT = 0x301;
	irq.halted = false;
	irq.stopped = false;
	const writes = [];
	io.store8 = (offset, value) => {
		writes.push([offset, value]);
		if (value & 0x80) {
			irq.stop();
		} else {
			irq.halt();
		}
	};

	cpu.gprs[2] = 0x12345600;
	irq.swi(0x27);
	assert.deepEqual(writes, [[0x301, 0x00]]);
	assert.equal(irq.halted, true);
	assert.equal(irq.stopped, false);

	irq.halted = false;
	cpu.gprs[2] = 0xabcd0080;
	irq.swi(0x27);
	assert.deepEqual(writes, [[0x301, 0x00], [0x301, 0x80]]);
	assert.equal(irq.stopped, true);
	assert.equal(irq.halted, false);
	assert.deepEqual(warnings, []);
});

test("STOP exits the frame step without spinning or retaining a stale frame", () => {
	const gba = Object.create(GBA.prototype);
	let steps = 0;
	let callbacks = 0;
	let firstStep = true;
	gba.irq = { stopped: false };
	gba.seenFrame = true;
	gba.doStep = () => {
		++callbacks;
		return true;
	};
	gba.cpu = {
		step() {
			++steps;
			if (firstStep) {
				firstStep = false;
				gba.irq.stopped = true;
			}
		}
	};
	gba.step();
	assert.equal(steps, 1);
	assert.equal(callbacks, 1);
	assert.equal(gba.seenFrame, false);
	gba.doStep = () => {
		++callbacks;
		throw new Error("stopped execution must not poll for another frame");
	};
	gba.step();
	assert.equal(steps, 1);
	assert.equal(callbacks, 1);
});

test("IntrWait preserves unrelated IF flags and only discards requested stale flags", () => {
	const { irq, cpu, io } = softwareInterruptHarness();
	const requested = irq.MASK_VBLANK;
	const unrelated = irq.MASK_DMA3;
	let traps = 0;
	irq.io = Object.assign(io, {
		IF: 0x202,
		registers: new Uint16Array(0x200)
	});
	irq.enable = true;
	cpu.raiseTrap = () => { ++traps; };

	irq.interruptFlags = requested | unrelated;
	cpu.gprs[0] = 1;
	cpu.gprs[1] = requested;
	irq.swi(0x04);
	assert.equal(irq.interruptFlags, unrelated);
	assert.equal(irq.io.registers[irq.io.IF >> 1], unrelated);
	assert.equal(traps, 1);

	irq.interruptFlags = requested | unrelated;
	cpu.gprs[0] = 0;
	cpu.gprs[1] = requested;
	irq.swi(0x04);
	assert.equal(irq.interruptFlags, requested | unrelated);
	assert.equal(traps, 1);

	irq.interruptFlags = unrelated;
	cpu.gprs[0] = 0;
	cpu.gprs[1] = requested;
	irq.swi(0x04);
	assert.equal(irq.interruptFlags, unrelated);
	assert.equal(traps, 2);
});

function createLocalLinkHarness(options) {
	options = options || {};
	const groups = new Map();
	const queuedMessages = [];
	let timerId = 0;
	let sessionCounter = 0;
	const timers = new Map();
	const intervals = new Map();
	class FakeBroadcastChannel {
		constructor(name) {
			this.name = name;
			this.onmessage = null;
			let group = groups.get(name);
			if (!group) {
				group = new Set();
				groups.set(name, group);
			}
			group.add(this);
			this.group = group;
		}
		postMessage(data) {
			const copy = JSON.parse(JSON.stringify(data));
			const deliver = () => {
				for (const channel of this.group) {
					if (channel !== this && channel.onmessage) {
						channel.onmessage({ data: copy });
					}
				}
			};
			if (options.asyncMessages) {
				queuedMessages.push(deliver);
			} else {
				deliver();
			}
		}
		close() {
			this.group.delete(this);
		}
	}
	function makeCore(playerId, room, romIdentity) {
		const sio = new SIO();
		const io = {
			SIODATA32_LO: 0x120,
			SIODATA32_HI: 0x122,
			SIOCNT: 0x128,
			SIODATA8: 0x12a,
			SIOMLT_SEND: 0x12a,
			RCNT: 0x134,
			registers: new Uint16Array(0x200)
		};
		const interrupts = [];
		const polls = [];
		const core = {
			cpu: { cycles: 500 },
			io,
			sio,
			mmu: { cart: { code: "TEST", memory: new ArrayBuffer(0x200) } },
			saveRomIdentity: romIdentity,
			INFO() {},
			irq: {
				IRQ_SIO: 7,
				pollNextEvent() { polls.push(true); },
				raiseIRQ(type) { interrupts.push(type); }
			}
		};
		sio.core = core;
		sio.clear();
		const link = new LocalLink(core, {
			room,
			playerId,
			romIdentity,
			BroadcastChannel: FakeBroadcastChannel,
			sessionId: "session-" + playerId + "-" + (++sessionCounter),
			setTimeout(callback) {
				const id = ++timerId;
				timers.set(id, callback);
				return id;
			},
			clearTimeout(id) { timers.delete(id); },
			setInterval(callback) {
				const id = ++timerId;
				intervals.set(id, callback);
				return id;
			},
			clearInterval(id) { intervals.delete(id); },
			now() { return 1000; }
		});
		return { core, io, sio, link, interrupts, polls };
	}
	function flushNextMessage() {
		const deliver = queuedMessages.shift();
		if (!deliver) {
			return false;
		}
		deliver();
		return true;
	}
	function flushMessages() {
		let delivered = 0;
		while (flushNextMessage()) {
			if (++delivered > 1000) {
				throw new Error("Local link message queue did not settle");
			}
		}
		return delivered;
	}
	return { makeCore, timers, intervals, flushNextMessage, flushMessages };
}

test("local UART link exchanges bytes and propagates receive backpressure", async () => {
	const network = createLocalLinkHarness();
	const sender = network.makeCore(0, "uart-room", "rom-uart");
	const receiver = network.makeCore(1, "uart-room", "rom-uart");
	await sender.link.connect();
	await receiver.link.connect();
	sender.sio.setMode(sender.sio.SIO_UART);
	receiver.sio.setMode(receiver.sio.SIO_UART);
	const control = 0x4000 | 0x0400 | 0x0800 | 0x0080 | 0x0004;
	sender.sio.writeSIOCNT(0x3000 | control);
	receiver.sio.writeSIOCNT(0x3000 | control);
	assert.equal(sender.sio.uart.ctsReady, true);
	assert.equal(receiver.sio.uart.ctsReady, true);

	assert.equal(sender.sio.writeUARTData(0xa5), true);
	sender.core.cpu.cycles = sender.sio.nextEvent;
	sender.sio.updateTimers();
	assert.deepEqual(Array.from(receiver.sio.uart.rxFIFO), [0xa5]);
	assert.equal(sender.sio.uart.ctsReady, false, "a full single-byte receiver pauses CTS-gated TX");
	assert.equal(receiver.sio.readUARTData(), 0xa5);
	assert.equal(sender.sio.uart.ctsReady, true, "reading the byte resumes the sender");

	// An unrelated normal-SIO cancellation must not discard the UART handshake.
	sender.link.cancelNormalTransfer();
	assert.equal(sender.link.uartReadyPeers.get(receiver.link.sessionId), true);
	assert.equal(sender.sio.uart.ctsReady, true);
	sender.link.disconnect();
	receiver.link.disconnect();
	assert.equal(network.timers.size, 0);
	assert.equal(network.intervals.size, 0);
});

test("asynchronous UART link delivers bytes and CTS changes in message order", async () => {
	const network = createLocalLinkHarness({ asyncMessages: true });
	const sender = network.makeCore(0, "uart-async-room", "rom-uart-async");
	const receiver = network.makeCore(1, "uart-async-room", "rom-uart-async");
	await Promise.all([sender.link.connect(), receiver.link.connect()]);
	network.flushMessages();
	sender.sio.setMode(sender.sio.SIO_UART);
	receiver.sio.setMode(receiver.sio.SIO_UART);
	network.flushMessages();
	const control = 0x4000 | 0x0400 | 0x0800 | 0x0080 | 0x0004;
	sender.sio.writeSIOCNT(0x3000 | control);
	receiver.sio.writeSIOCNT(0x3000 | control);
	network.flushMessages();
	assert.equal(sender.sio.uart.ctsReady, true);

	assert.equal(sender.sio.writeUARTData(0xa5), true);
	sender.core.cpu.cycles = sender.sio.nextEvent;
	sender.sio.updateTimers();
	assert.equal(receiver.sio.uart.rxFIFO.length, 0, "UART bytes wait for message delivery");
	network.flushMessages();
	assert.deepEqual(Array.from(receiver.sio.uart.rxFIFO), [0xa5]);
	assert.equal(sender.sio.uart.ctsReady, false);
	assert.equal(receiver.sio.readUARTData(), 0xa5);
	network.flushMessages();
	assert.equal(sender.sio.uart.ctsReady, true);

	sender.link.disconnect();
	receiver.link.disconnect();
	assert.equal(network.timers.size, 0);
	assert.equal(network.intervals.size, 0);
});

test("local UART link rejects ambiguous multi-peer sends and reports framing mismatch", async () => {
	const network = createLocalLinkHarness();
	const players = [0, 1, 2].map((id) =>
		network.makeCore(id, "uart-multi-room", "rom-uart-multi")
	);
	for (const player of players) {
		await player.link.connect();
		player.sio.setMode(player.sio.SIO_UART);
		player.sio.writeSIOCNT(0x3000 | 0x0800 | 0x0080);
	}
	assert.equal(
		players[0].link.sendUARTByte(0x55, {
			baud: players[0].sio.BAUD[0],
			dataBits: 8,
			parityEnabled: false,
			oddParity: false
		}),
		false,
		"UART sends are point-to-point and must not broadcast to multiple peers"
	);
	for (const player of players) {
		player.link.disconnect();
	}

	const pair = createLocalLinkHarness();
	const sender = pair.makeCore(0, "uart-framing-room", "rom-uart-framing");
	const receiver = pair.makeCore(1, "uart-framing-room", "rom-uart-framing");
	await sender.link.connect();
	await receiver.link.connect();
	sender.sio.setMode(sender.sio.SIO_UART);
	receiver.sio.setMode(receiver.sio.SIO_UART);
	sender.sio.writeSIOCNT(0x3000 | 0x0400 | 0x0800 | 0x0080);
	receiver.sio.writeSIOCNT(0x3000 | 0x0800 | 0x0080 | 0x0001);
	assert.equal(sender.sio.writeUARTData(0x44), true);
	sender.core.cpu.cycles = sender.sio.nextEvent;
	sender.sio.updateTimers();
	assert.equal(receiver.sio.uart.rxFIFO.length, 0);
	assert.equal(receiver.sio.uart.error, true);
	assert.equal(receiver.io.registers[receiver.io.SIODATA8 >> 1], 0);
	sender.link.disconnect();
	receiver.link.disconnect();
	assert.equal(pair.timers.size, 0);
	assert.equal(pair.intervals.size, 0);
});

test("local link exchanges multiplayer words with matching ROMs and player IDs", async () => {
	const network = createLocalLinkHarness();
	const player1 = network.makeCore(0, "trade-room", "rom-sha256-a");
	const player2 = network.makeCore(1, "trade-room", "rom-sha256-a");
	await player1.link.connect();
	await player2.link.connect();
	assert.deepEqual(Array.from(player1.link.connectedPlayerIds()), [0, 1]);
	assert.deepEqual(Array.from(player2.link.connectedPlayerIds()), [0, 1]);

	player1.sio.setMode(player1.sio.SIO_MULTI);
	player2.sio.setMode(player2.sio.SIO_MULTI);
	player1.io.registers[player1.io.SIOMLT_SEND >> 1] = 0x1234;
	player2.io.registers[player2.io.SIOMLT_SEND >> 1] = 0xabcd;
	player2.sio.writeSIOCNT(0x4000);
	player1.sio.writeSIOCNT(0xc080);

	assert.equal(player1.sio.multiplayer.busy, 0x80);
	assert.equal(player2.sio.multiplayer.busy, 0x80);
	assert.equal(player1.sio.nextEvent, 500 + 31976);
	assert.equal(player2.sio.nextEvent, 500 + 31976);
	for (const player of [player1, player2]) {
		player.core.cpu.cycles = player.sio.nextEvent;
		player.sio.updateTimers();
		assert.equal(player.sio.multiplayer.busy, 0);
		assert.deepEqual(Array.from(player.sio.multiplayer.states), [0x1234, 0xabcd, 0xffff, 0xffff]);
		assert.equal(player.sio.multiplayer.error, 0);
	}
	assert.equal(player1.sio.multiplayer.id, 0);
	assert.equal(player2.sio.multiplayer.id, 1);
	assert.deepEqual(player1.interrupts, [7]);
	assert.deepEqual(player2.interrupts, [7]);

	player1.link.disconnect();
	player2.link.disconnect();
	assert.equal(network.timers.size, 0);
	assert.equal(network.intervals.size, 0);
});

test("local link broadcasts the authoritative multiplayer result to four player slots", async () => {
	const network = createLocalLinkHarness();
	const players = [0, 1, 2].map((id) =>
		network.makeCore(id, "three-player-room", "rom-sha256-three")
	);
	for (const player of players) {
		await player.link.connect();
		player.sio.setMode(player.sio.SIO_MULTI);
	}
	for (const [index, player] of players.entries()) {
		player.io.registers[player.io.SIOMLT_SEND >> 1] = 0x1111 * (index + 1);
	}
	players[1].sio.writeSIOCNT(0x4000);
	players[2].sio.writeSIOCNT(0x4000);
	players[0].sio.writeSIOCNT(0xc080);

	for (const player of players) {
		player.core.cpu.cycles = player.sio.nextEvent;
		player.sio.updateTimers();
		assert.equal(player.sio.multiplayer.busy, 0);
		assert.deepEqual(
			Array.from(player.sio.multiplayer.states),
			[0x1111, 0x2222, 0x3333, 0xffff]
		);
		assert.equal(player.sio.multiplayer.error, 0);
	}
	for (const player of players) {
		player.link.disconnect();
	}
	assert.equal(network.timers.size, 0);
	assert.equal(network.intervals.size, 0);
});

test("asynchronous multiplayer link waits for peer data before completing", async () => {
	const network = createLocalLinkHarness({ asyncMessages: true });
	const master = network.makeCore(0, "multi-async-room", "rom-multi-async");
	const slave = network.makeCore(1, "multi-async-room", "rom-multi-async");
	await Promise.all([master.link.connect(), slave.link.connect()]);
	network.flushMessages();
	master.sio.setMode(master.sio.SIO_MULTI);
	slave.sio.setMode(slave.sio.SIO_MULTI);
	network.flushMessages();
	master.io.registers[master.io.SIOMLT_SEND >> 1] = 0x1234;
	slave.io.registers[slave.io.SIOMLT_SEND >> 1] = 0xabcd;
	slave.sio.writeSIOCNT(0x4000);
	master.sio.writeSIOCNT(0xc080);
	const deadline = master.sio.nextEvent;
	master.core.cpu.cycles = deadline;
	slave.core.cpu.cycles = deadline;
	master.sio.updateTimers();
	assert.equal(master.sio.multiplayer.busy, 0x80, "master waits for queued peer data");

	network.flushMessages();
	assert.equal(master.sio.multiplayer.busy, 0);
	assert.equal(slave.sio.multiplayer.busy, 0x80, "slave keeps its own transfer deadline");
	slave.core.cpu.cycles = slave.sio.nextEvent;
	slave.sio.updateTimers();
	assert.equal(slave.sio.multiplayer.busy, 0);
	assert.deepEqual(Array.from(master.sio.multiplayer.states), [0x1234, 0xabcd, 0xffff, 0xffff]);
	assert.deepEqual(Array.from(slave.sio.multiplayer.states), [0x1234, 0xabcd, 0xffff, 0xffff]);

	master.link.disconnect();
	slave.link.disconnect();
	assert.equal(network.timers.size, 0);
	assert.equal(network.intervals.size, 0);
});

test("local link exchanges normal 8-bit and 32-bit serial data at both baud rates", async () => {
	for (const mode of [0, 1]) {
		for (const baud of [0, 1]) {
			const network = createLocalLinkHarness();
			const master = network.makeCore(0, "normal-room-" + mode + "-" + baud, "rom-normal");
			const slave = network.makeCore(1, "normal-room-" + mode + "-" + baud, "rom-normal");
			await master.link.connect();
			await slave.link.connect();
			master.sio.setMode(mode);
			slave.sio.setMode(mode);

			const masterSend = mode === master.sio.SIO_NORMAL_8 ? 0xa5 : 0x89abcdef;
			const slaveSend = mode === master.sio.SIO_NORMAL_8 ? 0x3c : 0x76543210;
			if (mode === master.sio.SIO_NORMAL_8) {
				master.io.registers[master.io.SIODATA8 >> 1] = masterSend;
				slave.io.registers[slave.io.SIODATA8 >> 1] = slaveSend;
			} else {
				master.io.registers[master.io.SIODATA32_LO >> 1] = masterSend & 0xffff;
				master.io.registers[master.io.SIODATA32_HI >> 1] = masterSend >>> 16;
				slave.io.registers[slave.io.SIODATA32_LO >> 1] = slaveSend & 0xffff;
				slave.io.registers[slave.io.SIODATA32_HI >> 1] = slaveSend >>> 16;
			}
			const control = (0x4000 | 0x0080 | (baud << 1));
			if (baud === 0) {
				slave.sio.writeSIOCNT(control);
				master.sio.writeSIOCNT(control | 1);
			} else {
				master.sio.writeSIOCNT(control | 1);
				slave.sio.writeSIOCNT(control);
			}

			assert.equal(master.sio.normal.busy, true);
			assert.equal(slave.sio.normal.busy, true);
			assert.equal(master.sio.nextEvent, 500 + (mode === master.sio.SIO_NORMAL_32 ? 32 : 8) * master.sio.NORMAL_TRANSFER_CYCLES_PER_BIT[baud]);
			assert.equal(slave.sio.nextEvent, master.sio.nextEvent);
			master.core.cpu.cycles = master.sio.nextEvent;
			slave.core.cpu.cycles = slave.sio.nextEvent;
			master.sio.updateTimers();
			slave.sio.updateTimers();
			assert.equal(master.sio.normal.busy, false);
			assert.equal(slave.sio.normal.busy, false);
			const masterReceived = mode === master.sio.SIO_NORMAL_8
				? master.io.registers[master.io.SIODATA8 >> 1]
				: (master.io.registers[master.io.SIODATA32_LO >> 1] | (master.io.registers[master.io.SIODATA32_HI >> 1] << 16)) >>> 0;
			const slaveReceived = mode === slave.sio.SIO_NORMAL_8
				? slave.io.registers[slave.io.SIODATA8 >> 1]
				: (slave.io.registers[slave.io.SIODATA32_LO >> 1] | (slave.io.registers[slave.io.SIODATA32_HI >> 1] << 16)) >>> 0;
			assert.equal(masterReceived, slaveSend >>> 0, `master receive mode=${mode} baud=${baud}`);
			assert.equal(slaveReceived, masterSend >>> 0, `slave receive mode=${mode} baud=${baud}`);
			assert.deepEqual(master.interrupts, [7]);
			assert.deepEqual(slave.interrupts, [7]);
			master.link.disconnect();
			slave.link.disconnect();
			assert.equal(network.timers.size, 0);
			assert.equal(network.intervals.size, 0);
		}
	}
});

test("normal SIO exposes slave readiness and ignores its external-clock baud setting", async () => {
	for (const mode of [0, 1]) {
		const network = createLocalLinkHarness();
		const room = "normal-ready-room-" + mode;
		const master = network.makeCore(0, room, "rom-normal-ready");
		const slave = network.makeCore(1, room, "rom-normal-ready");
		await master.link.connect();
		await slave.link.connect();
		master.sio.setMode(mode);
		slave.sio.setMode(mode);
		assert.equal(master.sio.readSIOCNT() & 0x0004, 0x0004, "idle SI is pulled high");

		const masterSend = mode === 0 ? 0xa5 : 0x89abcdef;
		const slaveSend = mode === 0 ? 0x3c : 0x76543210;
		if (mode === 0) {
			master.io.registers[master.io.SIODATA8 >> 1] = masterSend;
			slave.io.registers[slave.io.SIODATA8 >> 1] = slaveSend;
		} else {
			master.io.registers[master.io.SIODATA32_LO >> 1] = masterSend & 0xffff;
			master.io.registers[master.io.SIODATA32_HI >> 1] = masterSend >>> 16;
			slave.io.registers[slave.io.SIODATA32_LO >> 1] = slaveSend & 0xffff;
			slave.io.registers[slave.io.SIODATA32_HI >> 1] = slaveSend >>> 16;
		}
		// The slave selects 256 kHz, but its external clock comes from the
		// master's 2 MHz clock. Starting it also pulls the master's SI low.
		slave.sio.writeSIOCNT(0x4000 | 0x0080);
		assert.equal(master.sio.readSIOCNT() & 0x0004, 0);
		master.link.now = () => 2001;
		assert.equal(master.sio.readSIOCNT() & 0x0004, 0x0004, "stale readiness expires");
		master.link.now = () => 1000;
		master.sio.writeSIOCNT(
			0x4000 | 0x0080 | (mode === 0 ? 0 : 0x1000) | 0x0002 | 0x0001
		);
		const transferCycles = mode === 0 ? 8 : 32;
		assert.equal(master.sio.nextEvent, 500 + transferCycles * 8);
		assert.equal(slave.sio.nextEvent, master.sio.nextEvent);

		master.core.cpu.cycles = master.sio.nextEvent;
		slave.core.cpu.cycles = slave.sio.nextEvent;
		master.sio.updateTimers();
		slave.sio.updateTimers();
		const masterReceived = mode === 0
			? master.io.registers[master.io.SIODATA8 >> 1]
			: (master.io.registers[master.io.SIODATA32_LO >> 1] |
				(master.io.registers[master.io.SIODATA32_HI >> 1] << 16)) >>> 0;
		const slaveReceived = mode === 0
			? slave.io.registers[slave.io.SIODATA8 >> 1]
			: (slave.io.registers[slave.io.SIODATA32_LO >> 1] |
				(slave.io.registers[slave.io.SIODATA32_HI >> 1] << 16)) >>> 0;
		assert.equal(masterReceived, slaveSend >>> 0);
		assert.equal(slaveReceived, masterSend >>> 0);
		assert.equal(
			master.sio.readSIOCNT() & 0x0004,
			0x0004,
			"SI returns high after the transfer"
		);

		master.link.disconnect();
		slave.link.disconnect();
		assert.equal(network.timers.size, 0);
		assert.equal(network.intervals.size, 0);
	}
});

test("normal master retries when a differently configured external-clock peer becomes ready", async () => {
	const network = createLocalLinkHarness();
	const master = network.makeCore(0, "normal-late-ready-room", "rom-normal-late-ready");
	const slave = network.makeCore(1, "normal-late-ready-room", "rom-normal-late-ready");
	await master.link.connect();
	await slave.link.connect();
	master.sio.setMode(master.sio.SIO_NORMAL_8);
	slave.sio.setMode(slave.sio.SIO_NORMAL_8);
	master.io.registers[master.io.SIODATA8 >> 1] = 0xa5;
	slave.io.registers[slave.io.SIODATA8 >> 1] = 0x3c;

	// The master starts before the slave arms its external-clock receiver. The
	// first start message is ignored; the later ready message must retry it even
	// though the slave's local baud selection differs from the master's.
	master.sio.writeSIOCNT(0x4000 | 0x0080 | 0x0002 | 0x0001);
	const round = master.link.pendingNormalRound;
	assert.ok(round);
	assert.equal(slave.sio.normal.busy, false);
	assert.equal(round.peerSend, null);

	slave.sio.writeSIOCNT(0x4000 | 0x0080);
	assert.equal(slave.sio.normal.busy, true);
	assert.equal(round.peerSend, 0x3c);

	master.core.cpu.cycles = master.sio.nextEvent;
	slave.core.cpu.cycles = slave.sio.nextEvent;
	master.sio.updateTimers();
	slave.sio.updateTimers();
	assert.equal(master.io.registers[master.io.SIODATA8 >> 1], 0x3c);
	assert.equal(slave.io.registers[slave.io.SIODATA8 >> 1], 0xa5);
	assert.equal(master.sio.normal.busy, false);
	assert.equal(slave.sio.normal.busy, false);
	assert.equal(master.sio.readSIOCNT() & 0x0004, 0x0004, "SI returns high after the transfer");

	master.link.disconnect();
	slave.link.disconnect();
	assert.equal(network.timers.size, 0);
	assert.equal(network.intervals.size, 0);
});

test("late normal readiness cannot complete before asynchronously delivered slave data", async () => {
	const network = createLocalLinkHarness({ asyncMessages: true });
	const master = network.makeCore(0, "normal-async-room", "rom-normal-async");
	const slave = network.makeCore(1, "normal-async-room", "rom-normal-async");
	await Promise.all([master.link.connect(), slave.link.connect()]);
	network.flushMessages();
	master.sio.setMode(master.sio.SIO_NORMAL_8);
	slave.sio.setMode(slave.sio.SIO_NORMAL_8);
	network.flushMessages();
	master.io.registers[master.io.SIODATA8 >> 1] = 0xa5;
	slave.io.registers[slave.io.SIODATA8 >> 1] = 0x3c;

	// Let the master reach its cycle deadline before the slave arms its
	// external-clock receiver. Browser BroadcastChannel events are delivered
	// later, so its ready and data messages arrive as separate queued events.
	master.sio.writeSIOCNT(0x4000 | 0x0080 | 0x0002 | 0x0001);
	const deadline = master.sio.nextEvent;
	master.core.cpu.cycles = deadline;
	master.sio.updateTimers();
	assert.equal(master.sio.normal.busy, true);
	assert.equal(master.link.pendingNormalRound.deadlineReached, true);

	slave.sio.writeSIOCNT(0x4000 | 0x0080);
	assert.equal(network.flushNextMessage(), true, "deliver initial master start");
	assert.equal(master.link.pendingNormalRound.peerSend, null);
	network.flushMessages();

	assert.equal(master.sio.normal.busy, false);
	assert.equal(master.io.registers[master.io.SIODATA8 >> 1], 0x3c);
	assert.equal(slave.sio.normal.busy, true);
	slave.core.cpu.cycles = slave.sio.nextEvent;
	slave.sio.updateTimers();
	assert.equal(slave.sio.normal.busy, false);
	assert.equal(slave.io.registers[slave.io.SIODATA8 >> 1], 0xa5);

	master.link.disconnect();
	slave.link.disconnect();
	assert.equal(network.timers.size, 0);
	assert.equal(network.intervals.size, 0);
});

test("normal SIO link cancellation clears both sides and timeout completes a missing peer", async () => {
	const network = createLocalLinkHarness();
	const master = network.makeCore(0, "normal-edge-room", "rom-normal-edge");
	const slave = network.makeCore(1, "normal-edge-room", "rom-normal-edge");
	await master.link.connect();
	await slave.link.connect();
	master.sio.setMode(master.sio.SIO_NORMAL_8);
	slave.sio.setMode(slave.sio.SIO_NORMAL_8);
	master.io.registers[master.io.SIODATA8 >> 1] = 0x12;
	slave.io.registers[slave.io.SIODATA8 >> 1] = 0x34;
	slave.sio.writeSIOCNT(0x4000 | 0x80);
	master.sio.writeSIOCNT(0x4000 | 0x80 | 1);
	assert.ok(master.link.pendingNormalRound);
	assert.ok(slave.link.pendingNormalRound);

	master.sio.setMode(master.sio.SIO_GPIO);
	assert.equal(master.link.pendingNormalRound, null);
	assert.equal(slave.link.pendingNormalRound, null);
	assert.equal(master.sio.normal.busy, false);
	assert.equal(slave.sio.normal.busy, false);

	master.sio.setMode(master.sio.SIO_NORMAL_8);
	master.sio.writeSIOCNT(0x4000 | 0x80 | 1);
	assert.ok(master.link.pendingNormalRound);
	master.core.cpu.cycles = master.sio.nextEvent;
	master.sio.updateTimers();
	assert.equal(master.sio.normal.busy, true, "master waits for its transfer timeout");
	const round = master.link.pendingNormalRound;
	const timeout = network.timers.get(round.timeoutId);
	assert.equal(typeof timeout, "function");
	timeout();
	assert.equal(master.sio.normal.busy, false);
	assert.equal(master.io.registers[master.io.SIODATA8 >> 1], 0xff);
	assert.deepEqual(master.interrupts, [7]);

	master.link.disconnect();
	slave.link.disconnect();
	assert.equal(network.timers.size, 0);
	assert.equal(network.intervals.size, 0);
});

test("a connected room with no compatible normal peer keeps standalone transfer timing", async () => {
	const network = createLocalLinkHarness();
	const player = network.makeCore(0, "normal-solo-room", "rom-normal-solo");
	await player.link.connect();
	player.sio.setMode(player.sio.SIO_NORMAL_8);
	player.io.registers[player.io.SIODATA8 >> 1] = 0x5a;
	player.sio.writeSIOCNT(0x4001 | 0x0080);
	assert.equal(player.link.pendingNormalRound, null);
	assert.equal(player.sio.nextEvent, 500 + 8 * 64);
	player.core.cpu.cycles = player.sio.nextEvent;
	player.sio.updateTimers();
	assert.equal(player.io.registers[player.io.SIODATA8 >> 1], 0xff);
	assert.equal(player.sio.normal.busy, false);
	player.link.disconnect();
	assert.equal(network.timers.size, 0);
	assert.equal(network.intervals.size, 0);
});

test("normal link ignores peers currently using a different SIO mode", async () => {
	const network = createLocalLinkHarness();
	const sender = network.makeCore(0, "normal-mode-room", "rom-normal-mode");
	const otherMode = network.makeCore(1, "normal-mode-room", "rom-normal-mode");
	await sender.link.connect();
	await otherMode.link.connect();
	sender.sio.setMode(sender.sio.SIO_NORMAL_8);
	otherMode.sio.setMode(otherMode.sio.SIO_NORMAL_32);
	sender.io.registers[sender.io.SIODATA8 >> 1] = 0x5a;
	sender.sio.writeSIOCNT(0x4001 | 0x0080);
	assert.equal(sender.link.pendingNormalRound, null);
	assert.equal(sender.sio.nextEvent, 500 + 8 * 64);
	sender.core.cpu.cycles = sender.sio.nextEvent;
	sender.sio.updateTimers();
	assert.equal(sender.io.registers[sender.io.SIODATA8 >> 1], 0xff);
	sender.link.disconnect();
	otherMode.link.disconnect();
	assert.equal(network.timers.size, 0);
	assert.equal(network.intervals.size, 0);
});

test("changing SIO mode cancels its link round and permits a later transfer", async () => {
	const network = createLocalLinkHarness();
	const master = network.makeCore(0, "cancel-room", "rom-sha256-cancel");
	const slave = network.makeCore(1, "cancel-room", "rom-sha256-cancel");
	await master.link.connect();
	await slave.link.connect();
	master.sio.setMode(master.sio.SIO_MULTI);
	slave.sio.setMode(slave.sio.SIO_MULTI);
	slave.sio.writeSIOCNT(0x4000);
	master.sio.writeSIOCNT(0xc080);
	assert.ok(master.link.pendingRound);
	assert.ok(slave.link.pendingRound);
	assert.equal(slave.sio.multiplayer.busy, 0x80);

	master.sio.setMode(master.sio.SIO_GPIO);
	assert.equal(master.link.pendingRound, null);
	assert.equal(slave.link.pendingRound, null);
	assert.equal(master.sio.multiplayer.busy, 0);
	assert.equal(slave.sio.multiplayer.busy, 0);
	assert.equal(slave.sio.multiplayer.error, 0x0040);

	master.sio.setMode(master.sio.SIO_MULTI);
	master.io.registers[master.io.SIOMLT_SEND >> 1] = 0x1234;
	slave.io.registers[slave.io.SIOMLT_SEND >> 1] = 0xabcd;
	master.sio.writeSIOCNT(0xc080);
	assert.ok(master.link.pendingRound);
	assert.ok(slave.link.pendingRound);
	master.core.cpu.cycles = master.sio.nextEvent;
	slave.core.cpu.cycles = slave.sio.nextEvent;
	master.sio.updateTimers();
	slave.sio.updateTimers();
	assert.equal(master.sio.multiplayer.busy, 0);
	assert.equal(slave.sio.multiplayer.busy, 0);
	assert.deepEqual(Array.from(slave.sio.multiplayer.states), [0x1234, 0xabcd, 0xffff, 0xffff]);

	master.link.disconnect();
	slave.link.disconnect();
	assert.equal(network.timers.size, 0);
	assert.equal(network.intervals.size, 0);
});

test("local link rejects different ROMs and falls back to standalone SIO", async () => {
	const network = createLocalLinkHarness();
	const player1 = network.makeCore(0, "mismatch-room", "rom-a");
	const player2 = network.makeCore(1, "mismatch-room", "rom-b");
	await player1.link.connect();
	await player2.link.connect();
	assert.equal(player1.link.peers.size, 0);
	assert.equal(player2.link.peers.size, 0);
	assert.match(player1.link.status, /ROM 不匹配/);

	player1.sio.setMode(player1.sio.SIO_MULTI);
	player1.io.registers[player1.io.SIOMLT_SEND >> 1] = 0x55aa;
	player1.sio.writeSIOCNT(0x0080);
	assert.equal(player1.sio.nextEvent, 500 + 31976);
	player1.core.cpu.cycles = player1.sio.nextEvent;
	player1.sio.updateTimers();
	assert.equal(player1.sio.multiplayer.busy, 0);
	assert.deepEqual(Array.from(player1.sio.multiplayer.states), [0x55aa, 0xffff, 0xffff, 0xffff]);
	assert.equal(player1.sio.multiplayer.error, 0x0040);

	player2.link.disconnect();
	assert.equal(player1.link.incompatiblePeers.size, 0);
	player1.link.disconnect();
});

test("local link detects player ID conflicts and cannot start a transfer", async () => {
	const network = createLocalLinkHarness();
	const first = network.makeCore(0, "conflict-room", "rom-a");
	const second = network.makeCore(0, "conflict-room", "rom-a");
	await first.link.connect();
	await second.link.connect();
	assert.notEqual(first.link.conflicts.size, 0);
	assert.notEqual(second.link.conflicts.size, 0);
	assert.match(first.link.status, /编号冲突/);

	first.sio.setMode(first.sio.SIO_MULTI);
	first.sio.writeSIOCNT(0x0080);
	assert.equal(first.sio.nextEvent, 500 + 31976);
	first.link.disconnect();
	second.link.disconnect();
});

test("local link clears stale player ID conflicts when a peer leaves", async () => {
	const network = createLocalLinkHarness();
	const survivor = network.makeCore(0, "conflict-recovery-room", "rom-a");
	const leaving = network.makeCore(0, "conflict-recovery-room", "rom-a");
	const local = network.makeCore(1, "conflict-recovery-room", "rom-a");
	await survivor.link.connect();
	await leaving.link.connect();
	await local.link.connect();

	assert.equal(local.link.conflicts.size, 2);
	assert.match(local.link.status, /编号冲突/);

	leaving.link.disconnect();
	assert.equal(local.link.conflicts.size, 0);
	assert.deepEqual(Array.from(local.link.connectedPlayerIds()), [0, 1]);
	assert.match(local.link.status, /已连接 2 个本机实例/);

	survivor.link.disconnect();
	local.link.disconnect();
	assert.equal(network.timers.size, 0);
	assert.equal(network.intervals.size, 0);
});

test("standalone multiplayer SIO reports missing peers after transfer", () => {
	const sio = new SIO();
	const io = new IO();
	const irq = new IRQ();
	const cpu = { cycles: 1000, raiseIRQ() {} };
	const core = {
		cpu,
		irq,
		sio,
		io,
		INFO() {},
		STUB(message) { throw new Error(message); },
		WARN(message) { throw new Error(message); },
		ASSERT() {}
	};
	io.registers = new Uint16Array(0x200);
	io.cpu = { irq, mmu: { adjustTimings() {} } };
	io.core = core;
	io.sio = sio;
	sio.core = core;
	sio.clear();
	irq.cpu = cpu;
	irq.core = core;
	irq.io = io;
	irq.video = { nextEvent: 50000, updateTimers() {} };
	irq.audio = { enabled: false, updateTimers() {} };
	irq.timersEnabled = 0;
	irq.dma = Array.from({ length: 4 }, () => ({ enable: false }));
	irq.enable = false;
	irq.enabledIRQs = 0;
	irq.interruptFlags = 0;
	irq.nextEvent = 0;
	irq.springIRQ = false;

	io.registers[io.RCNT >> 1] = io.DEFAULT_RCNT;
	io.store16(io.RCNT, 0);
	io.store16(io.SIOCNT, 0x6000);
	assert.equal(io.loadU16(io.RCNT) & 1, 1);
	assert.equal(io.loadU16(io.SIOCNT) & 0x000c, 0x000c);
	io.store16(io.SIOMLT_SEND, 0xabcd);
	assert.equal(io.loadU16(io.SIOMLT_SEND), 0xabcd);
	io.store16(io.SIOCNT, 0x6080);

	assert.equal(sio.nextEvent, cpu.cycles + 31976);
	assert.equal(irq.nextEvent, sio.nextEvent);
	assert.equal(io.loadU16(io.SIOCNT), 0x6f8c);
	assert.equal(io.loadU16(io.SIOCNT) & 0x0040, 0);
	assert.equal(io.loadU16(io.RCNT) & 1, 0);
	assert.equal(io.loadU16(io.SIOMULTI0), 0xffff);
	assert.equal(io.loadU16(io.SIOMULTI1), 0xffff);
	io.store16(io.SIOMLT_SEND, 0x7777);

	cpu.cycles = sio.nextEvent - 1;
	irq.updateTimers();
	assert.equal(sio.multiplayer.busy, 0x80);
	assert.equal(irq.interruptFlags & irq.MASK_SIO, 0);

	++cpu.cycles;
	irq.updateTimers();
	assert.equal(sio.multiplayer.busy, 0);
	assert.equal(io.loadU16(io.SIOMULTI0), 0xabcd);
	assert.equal(io.loadU16(io.SIOMULTI1), 0xffff);
	assert.equal(io.loadU16(io.RCNT) & 1, 1);
	assert.equal(irq.interruptFlags & irq.MASK_SIO, irq.MASK_SIO);
	assert.equal(io.loadU16(io.SIOCNT) & 0x0040, 0x0040);
	assert.equal(io.loadU16(io.SIOCNT) & 0x80, 0);
	io.store16(io.SIOCNT, 0x6080);
	assert.equal(io.loadU16(io.SIOCNT) & 0x0040, 0);
	sio.setMode(sio.SIO_GPIO);
	assert.equal(io.loadU16(io.RCNT) & 1, 1);
});

test("BattleChip Gate and its regional variants return the correct IDs", () => {
	const gate = new BattleChipGate();
	for (const [flavor, expected] of [
		["battlechip", 0xffc6],
		["progress", 0xffc7],
		["beast", 0xffc4],
		["beast-us", 0xff00]
	]) {
		assert.equal(gate.setFlavor(flavor), true);
		assert.equal(gate.transfer(0x8fff), expected);
	}
	assert.equal(gate.setFlavor("unsupported"), false);
	assert.equal(gate.setFlavor("off"), true);
	assert.equal(gate.transfer(0x8fff), null);
});

test("BattleChip Gate reports its ID while waiting for sync and after resync", () => {
	const gate = new BattleChipGate();
	gate.setFlavor("battlechip");
	assert.equal(gate.transfer(0x0000), 0xffc6);
	assert.equal(gate.protocolState, -1);
	assert.equal(gate.transfer(0x8fff), 0xffc6);
	assert.equal(gate.transfer(0x0000), 0xffc6);
	assert.equal(gate.protocolState, 1);
	assert.equal(gate.transfer(0xa380), 0xffc6);
	assert.equal(gate.protocolState, -1);
	assert.equal(gate.transfer(0x8fff), 0xffc6);
});

test("BattleChip Gate follows the Multi16 handshake and preserves an inserted chip", () => {
	const gate = new BattleChipGate();
	gate.setFlavor("battlechip");
	assert.equal(gate.setChipId(0x1234), true);
	assert.equal(gate.setChipId(-1), false);
	const expected = [0xffc6, 0xffc6, 0xffff, 0xffff, 0x00fe, 0xfffe, 0x1234, 0, 0, 0xffc6];
	const commands = [0x8fff, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000];
	assert.deepEqual(commands.map((command) => gate.transfer(command)), expected);
	const snapshot = gate.freeze();
	assert.equal(snapshot.protocolState, 0);
	const restored = new BattleChipGate();
	restored.setFlavor("battlechip");
	restored.setChipId(0x1234);
	assert.equal(restored.defrost(snapshot), true);
	assert.equal(restored.transfer(0x0000), 0xffc6);
	assert.equal(restored.defrost({ ...snapshot, protocolState: 9 }), false);
});

test("standalone SIO uses the selected BattleChip Gate and linked peers keep priority", () => {
	function makeSio(linkLayer) {
		const sio = new SIO();
		const core = {
			cpu: { cycles: 10 },
			io: {
				RCNT: 0x134,
				SIOMLT_SEND: 0x12a,
				registers: new Uint16Array(0x200)
			},
			irq: {
				IRQ_SIO: 0x80,
				raiseIRQ() {},
				pollNextEvent() {}
			},
			INFO() {}
		};
		sio.core = core;
		sio.clear();
		sio.setMode(sio.SIO_MULTI);
		sio.setBattleChipGate("battlechip");
		sio.setBattleChipId(0x2345);
		sio.linkLayer = linkLayer || null;
		return sio;
	}
	function complete(sio, command) {
		sio.multiplayer.send = command;
		sio.multiplayer.busy = 0x80;
		sio.nextEvent = sio.core.cpu.cycles + 1;
		++sio.core.cpu.cycles;
		sio.updateTimers();
		return sio.multiplayer.states;
	}

	const standalone = makeSio();
	assert.deepEqual(Array.from(complete(standalone, 0x8fff)), [0x8fff, 0xffc6, 0xffff, 0xffff]);
	assert.equal(standalone.multiplayer.error, 0);

	const linked = makeSio({ finishMultiplayerTransfer() {
		return { states: [0x1111, 0x2222, 0xffff, 0xffff], playerId: 0, error: false };
	} });
	assert.deepEqual(Array.from(complete(linked, 0x8fff)), [0x1111, 0x2222, 0xffff, 0xffff]);
	assert.equal(linked.battleChipGate.protocolState, -1, "a peer's response does not advance the local gate");
});

test("multiplayer SIO uses each baud timing and clears transfers when mode changes", () => {
	for (const [baud, cycles] of [
		[0, 31976],
		[1, 8378],
		[2, 5750],
		[3, 3140]
	]) {
		const sio = new SIO();
		const polls = [];
		sio.core = {
			cpu: { cycles: 50 },
			io: { SIOMLT_SEND: 0x12a, registers: new Uint16Array(0x200) },
			irq: {
				pollNextEvent() { polls.push(true); }
			},
			INFO() {},
			STUB(message) { throw new Error(message); }
		};
		sio.clear();
		sio.setMode(sio.SIO_MULTI);
		assert.equal(sio.sd, true);
		assert.equal(sio.multiplayer.si, 0x0004);
		sio.writeSIOCNT(0x80 | baud);
		assert.equal(sio.nextEvent, 50 + cycles);
		assert.equal(sio.multiplayer.busy, 0x80);
		assert.equal(polls.length, 1);
		sio.setMode(sio.SIO_GPIO);
		assert.equal(sio.nextEvent, 0);
		assert.equal(sio.multiplayer.busy, 0);
	}
});

test("serial-mode RCNT writes preserve pin states and clear reserved bits", () => {
	const sio = new SIO();
	const io = new IO();
	io.registers = new Uint16Array(0x200);
	io.core = {
		io,
		INFO() {},
		STUB(message) { throw new Error(message); }
	};
	io.sio = sio;
	sio.core = io.core;
	sio.clear();
	io.registers[io.RCNT >> 1] = io.DEFAULT_RCNT;
	io.registers[io.SIOCNT >> 1] = 0x2000;
	sio.setMode(sio.SIO_MULTI);

	const pinStates = io.loadU16(io.RCNT) & 0x000f;
	io.store16(io.RCNT, 0x3fff);
	const result = io.loadU16(io.RCNT);
	assert.equal(result & 0x000f, pinStates);
	assert.equal(result & 0x01f0, 0x01f0);
	assert.equal(result & 0x3e00, 0);
});

test("serial control and pin reads expose hardware idle and reserved bits", () => {
	const sio = new SIO();
	const io = {
		SIOCNT: 0x128,
		RCNT: 0x134,
		registers: new Uint16Array(0x200)
	};
	sio.core = { io };
	sio.clear();
	assert.deepEqual(Array.from(sio.multiplayer.states), [0, 0, 0, 0]);

	sio.mode = sio.SIO_MULTI;
	sio.multiplayer.baud = 3;
	sio.multiplayer.si = 4;
	sio.multiplayer.id = 0;
	sio.multiplayer.error = 0;
	sio.multiplayer.busy = 0;
	sio.irq = true;
	sio.sd = true;
	io.registers[io.RCNT >> 1] = 0x01f0;
	assert.equal(sio.readSIOCNT(), 0x6f0f);
	assert.equal(sio.readRCNT(), 0x01ff);
	sio.multiplayer.busy = 0x80;
	assert.equal(sio.readSIOCNT(), 0x6f8f);
	assert.equal(sio.readRCNT(), 0x01fe);

	sio.mode = sio.SIO_NORMAL_8;
	sio.normal.busy = true;
	io.registers[io.SIOCNT >> 1] = 0x400b;
	io.registers[io.RCNT >> 1] = 0x01f0;
	assert.equal(sio.readSIOCNT(), 0x4f8f);
	assert.equal(sio.readRCNT(), 0x01f5);

	sio.mode = sio.SIO_GPIO;
	io.registers[io.SIOCNT >> 1] = 0xcfff;
	assert.equal(sio.readSIOCNT(), 0x4f8f);
});

test("general-purpose SIO models GPIO direction, pull-ups, edges, and save states", () => {
	const sio = new SIO();
	const io = new IO();
	const irq = new IRQ();
	const cpu = { cycles: 0, raiseIRQ() {} };
	const core = {
		cpu,
		irq,
		sio,
		io,
		INFO() {},
		STUB(message) { throw new Error(message); },
		WARN(message) { throw new Error(message); }
	};
	io.registers = new Uint16Array(0x200);
	io.cpu = { irq, mmu: { adjustTimings() {} } };
	io.core = core;
	io.sio = sio;
	sio.core = core;
	sio.clear();
	irq.cpu = cpu;
	irq.core = core;
	irq.io = io;
	irq.enabledIRQs = 0;
	irq.interruptFlags = 0;
	irq.enable = false;
	irq.timersEnabled = 0;
	irq.dma = Array.from({ length: 4 }, () => ({ enable: false }));
	io.registers[io.RCNT >> 1] = io.DEFAULT_RCNT;

	io.store16(io.RCNT, 0x8010); // SC is an output held low; other lines float high.
	assert.equal(io.loadU16(io.RCNT) & 0x000f, 0x000e);
	io.store16(io.RCNT, 0x8011);
	assert.equal(io.loadU16(io.RCNT) & 0x000f, 0x000f);
	io.store16(io.RCNT, 0x8110); // Enable SI falling-edge IRQ while SI remains input.
	sio.setGPIOInput(0x000b);
	assert.equal(irq.interruptFlags & irq.MASK_SIO, irq.MASK_SIO);
	assert.equal(io.loadU16(io.RCNT) & 0x000f, 0x000a);

	irq.dismissIRQs(irq.MASK_SIO);
	irq.enabledIRQs = irq.MASK_SIO;
	irq.stopped = true;
	sio.setGPIOInput(0x000f);
	sio.setGPIOInput(0x000b);
	assert.equal(irq.stopped, false, "SI falling edge can wake STOP through SIO IRQ");

	const snapshot = sio.freeze();
	const restored = new SIO();
	restored.core = core;
	restored.defrost(snapshot);
	assert.equal(restored.gpioInput, 0x000b);
	assert.equal(restored.readRCNT() & 0x0004, 0);
	delete snapshot.gpioInput;
	restored.defrost(snapshot);
	assert.equal(restored.gpioInput, 0x000f, "older states default to pulled-high inputs");
});

test("SIO save states preserve an in-flight transfer deadline and send word", () => {
	const sio = new SIO();
	sio.core = {
		cpu: { cycles: 200 },
		io: { SIOMLT_SEND: 0x12a, registers: new Uint16Array(0x200) },
		irq: { pollNextEvent() {} },
		INFO() {},
		STUB(message) { throw new Error(message); }
	};
	sio.clear();
	sio.core.io.registers[sio.core.io.SIOMLT_SEND >> 1] = 0x4567;
	sio.setMode(sio.SIO_MULTI);
	sio.writeSIOCNT(0x80 | 2);

	const restored = new SIO();
	restored.core = sio.core;
	restored.defrost(sio.freeze());
	assert.equal(restored.nextEvent, sio.nextEvent);
	assert.equal(restored.multiplayer.busy, 0x80);
	assert.equal(restored.multiplayer.send, 0x4567);
});

test("normal SIO save states retain the in-flight transfer word and clock mode", () => {
	const sio = new SIO();
	const io = {
		SIODATA32_LO: 0x120,
		SIODATA32_HI: 0x122,
		SIOCNT: 0x128,
		registers: new Uint16Array(0x200)
	};
	sio.core = {
		cpu: { cycles: 200 },
		io,
		irq: { pollNextEvent() {} },
		INFO() {},
		STUB(message) { throw new Error(message); }
	};
	sio.clear();
	sio.setMode(sio.SIO_NORMAL_32);
	io.registers[io.SIODATA32_LO >> 1] = 0xcdef;
	io.registers[io.SIODATA32_HI >> 1] = 0x89ab;
	sio.writeSIOCNT(0x4083);

	const snapshot = sio.freeze();
	assert.equal(snapshot.normal.busy, true);
	assert.equal(snapshot.normal.irq, true);
	assert.equal(snapshot.normal.mode, sio.SIO_NORMAL_32);
	assert.equal(snapshot.normal.baud, 1);
	assert.equal(snapshot.normal.internalClock, true);
	assert.equal(snapshot.normal.send, 0x89abcdef);
	const restored = new SIO();
	restored.core = sio.core;
	restored.defrost(snapshot);
	assert.equal(restored.normal.send, 0x89abcdef);
	assert.equal(restored.normal.internalClock, true);
	assert.equal(restored.nextEvent, sio.nextEvent);
});

test("normal 8-bit SIO completes an internal-clock transfer and requests IRQ", () => {
	const sio = new SIO();
	const io = new IO();
	const interrupts = [];
	const cpu = { cycles: 1000 };
	const core = {
		cpu,
		sio,
		io,
		irq: {
			IRQ_SIO: 7,
			pollNextEvent() {},
			raiseIRQ(type) { interrupts.push(type); }
		},
		INFO() {},
		STUB(message) { throw new Error(message); },
		WARN(message) { throw new Error(message); }
	};
	io.registers = new Uint16Array(0x200);
	io.cpu = { irq: core.irq, mmu: { adjustTimings() {} } };
	io.core = core;
	io.sio = sio;
	sio.core = core;
	sio.clear();
	io.store16(io.RCNT, 0);
	io.store16(io.SIODATA8, 0xa5);
	io.store16(io.SIOCNT, 0x4081);

	assert.equal(sio.nextEvent, 1000 + 8 * 64);
	assert.equal(io.loadU16(io.SIODATA8), 0xa5);
	assert.equal(io.loadU16(io.SIOCNT) & 0x84, 0x84);
	sio.core.cpu.cycles = sio.nextEvent - 1;
	sio.updateTimers();
	assert.equal(io.loadU16(io.SIOCNT) & 0x80, 0x80);
	sio.core.cpu.cycles++;
	sio.updateTimers();
	assert.equal(io.loadU16(io.SIODATA8), 0xff);
	assert.equal(io.loadU16(io.SIOCNT) & 0x80, 0);
	assert.deepEqual(interrupts, [7]);
});

test("normal 32-bit SIO transfers both data halves and external clock waits", () => {
	const sio = new SIO();
	const io = new IO();
	const interrupts = [];
	const cpu = { cycles: 200 };
	const core = {
		cpu,
		sio,
		io,
		irq: {
			IRQ_SIO: 7,
			pollNextEvent() {},
			raiseIRQ(type) { interrupts.push(type); }
		},
		INFO() {},
		STUB(message) { throw new Error(message); },
		WARN(message) { throw new Error(message); }
	};
	io.registers = new Uint16Array(0x200);
	io.cpu = { irq: core.irq, mmu: { adjustTimings() {} } };
	io.core = core;
	io.sio = sio;
	sio.core = core;
	sio.clear();
	io.store16(io.RCNT, 0);
	io.store16(io.SIOCNT, 0x1000);
	io.store32(io.SIODATA32_LO, 0x89abcdef);
	io.store16(io.SIOCNT, 0x5083);
	assert.equal(sio.nextEvent, 200 + 32 * 8);
	assert.equal(io.load32(io.SIODATA32_LO) >>> 0, 0x89abcdef);
	cpu.cycles = sio.nextEvent;
	sio.updateTimers();
	assert.equal(io.load32(io.SIODATA32_LO) >>> 0, 0xffffffff);
	assert.equal(io.loadU16(io.SIOCNT) & 0x80, 0);
	assert.deepEqual(interrupts, [7]);

	interrupts.length = 0;
	cpu.cycles += 20;
	io.store16(io.SIOCNT, 0x5082);
	assert.equal(sio.normal.busy, true);
	assert.equal(sio.nextEvent, 0);
	sio.updateTimers();
	assert.equal(sio.normal.busy, true);
	assert.deepEqual(interrupts, []);
	sio.setMode(sio.SIO_GPIO);
	assert.equal(sio.normal.busy, false);
	assert.equal(sio.nextEvent, 0);
});

test("JoyBus MMIO resets data, accepts RX commands, and acknowledges status", () => {
	const sio = new SIO();
	const io = new IO();
	const core = {
		io,
		INFO() {},
		STUB(message) { throw new Error(message); },
		WARN(message) { throw new Error(message); }
	};
	io.cpu = { mmu: { SIZE_IO: 0x200 } };
	io.core = core;
	io.sio = sio;
	sio.core = core;
	io.clear();
	sio.clear();
	sio.setMode(sio.SIO_NORMAL_8);
	io.store32(io.JOY_TRANS, 0x89abcdef);
	assert.equal(io.load32(io.JOY_TRANS) >>> 0, 0);
	io.registers[io.JOYSTAT >> 1] = 0;
	sio.setMode(sio.SIO_JOYBUS);

	assert.equal(io.load32(io.JOY_RECV) >>> 0, 0);
	assert.equal(io.load32(io.JOY_TRANS) >>> 0, 0);

	sio.sendJoyBusCommand(sio.JOY_RECV, [0x34, 0x12, 0x78, 0x56]);
	assert.equal(io.load32(io.JOY_RECV) >>> 0, 0x56781234);
	assert.equal(io.loadU16(io.JOYSTAT) & 0x0008, 0);

	io.store32(io.JOY_TRANS, 0x89abcdef);
	assert.equal(io.load32(io.JOY_TRANS) >>> 0, 0x89abcdef);
	assert.equal(io.loadU16(io.JOYSTAT) & 0x0002, 0x0002);

	io.registers[io.JOYCNT >> 1] = 0x0047;
	io.store16(io.JOYCNT, 0x0042);
	assert.equal(io.loadU16(io.JOYCNT), 0x0045);
	io.store16(io.JOYCNT, 0);
	assert.equal(io.loadU16(io.JOYCNT), 0x0005);
	io.registers[io.JOYCNT >> 1] = 0x0047;
	io.store8(io.JOYCNT + 1, 0);
	assert.equal(io.loadU16(io.JOYCNT), 0x0047);
	io.store8(io.JOYCNT, 0x40);
	assert.equal(io.loadU16(io.JOYCNT), 0x0047);
	io.store8(io.JOYCNT, 0x02);
	assert.equal(io.loadU16(io.JOYCNT), 0x0005);

	io.registers[io.JOYSTAT >> 1] = 0x000a;
	io.store16(io.JOYSTAT, 0x0030);
	assert.equal(io.loadU16(io.JOYSTAT), 0x003a);

	io.store16(io.RCNT, 0xc000);
	io.store16(io.SIOCNT, 0xc000);
	assert.equal(sio.mode, sio.SIO_JOYBUS);
	assert.equal(io.loadU16(io.SIOCNT), 0x4f80);
});

test("JoyBus command handling updates registers, returns protocol bytes, and raises IRQs", () => {
	const sio = new SIO();
	const io = new IO();
	const interrupts = [];
	const core = {
		io,
		INFO() {},
		irq: {
			IRQ_SIO: 7,
			raiseIRQ(irq) { interrupts.push(irq); }
		}
	};
	io.cpu = { mmu: { SIZE_IO: 0x200 } };
	io.core = core;
	io.sio = sio;
	sio.core = core;
	io.clear();
	sio.setMode(sio.SIO_JOYBUS);
	io.store16(io.JOYCNT, 0x0040);
	io.store16(io.JOYSTAT, 0x0030);

	assert.deepEqual(
		Array.from(sio.sendJoyBusCommand(sio.JOY_RESET)),
		[0x00, 0x04, 0x30]
	);
	assert.equal(io.loadU16(io.JOYCNT), 0x0041);
	assert.deepEqual(interrupts, [7]);
	io.store16(io.JOYCNT, 0x0041);
	assert.deepEqual(
		Array.from(sio.sendJoyBusCommand(sio.JOY_POLL)),
		[0x00, 0x04, 0x30]
	);
	assert.deepEqual(interrupts, [7]);

	assert.deepEqual(
		Array.from(sio.sendJoyBusCommand(sio.JOY_RECV, [0x12, 0x34, 0x56, 0x78])),
		[0x38]
	);
	assert.equal(io.load32(io.JOY_RECV) >>> 0, 0x78563412);
	assert.equal(io.loadU16(io.JOYCNT), 0x0042);
	assert.equal(io.loadU16(io.JOYSTAT), 0x0030);
	assert.deepEqual(interrupts, [7, 7]);

	io.store32(io.JOY_TRANS, 0x89abcdef);
	assert.deepEqual(
		Array.from(sio.sendJoyBusCommand(sio.JOY_TRANS)),
		[0xef, 0xcd, 0xab, 0x89, 0x32]
	);
	assert.equal(io.loadU16(io.JOYCNT), 0x0046);
	assert.equal(io.loadU16(io.JOYSTAT), 0x0030);
	assert.deepEqual(interrupts, [7, 7, 7]);

	assert.equal(sio.sendJoyBusCommand(0x01), null);
	assert.throws(
		() => sio.sendJoyBusCommand(sio.JOY_RECV, [0, 1, 2]),
		/JoyBus receive command needs four bytes/
	);
	assert.equal(io.loadU16(io.JOYCNT), 0x0046);
	assert.deepEqual(interrupts, [7, 7, 7]);
});

test("CpuSet and CpuFastSet honor all 21 count bits", () => {
	const { irq, cpu, mmu } = softwareInterruptHarness();
	const sentinel = new Error("first transfer reached");
	mmu.load32 = () => 0;
	mmu.store32 = () => { throw sentinel; };
	cpu.gprs[0] = 0x02000000;
	cpu.gprs[1] = 0x02000004;
	cpu.gprs[2] = 0x05100000;
	assert.throws(() => irq.swi(0x0b), (error) => error === sentinel);

	cpu.gprs[2] = 0x00100000;
	assert.throws(() => irq.swi(0x0c), (error) => error === sentinel);
});

test("GetBiosChecksum SWI reports the standard BIOS identity", () => {
	const { irq, cpu } = softwareInterruptHarness();
	irq.swi(0x0d);
	assert.deepEqual(Array.from(cpu.gprs.slice(0, 4)), [0xbaae187f | 0, 1, 0, 0x4000]);
});

test("BgAffineSet SWI treats screen anchors as signed halfwords", () => {
	const { irq, cpu, mmu, base } = softwareInterruptHarness();
	const source = base;
	const destination = base + 0x100;
	mmu.store32(source, 10 * 256);
	mmu.store32(source + 4, 20 * 256);
	mmu.store16(source + 8, -2);
	mmu.store16(source + 10, -3);
	mmu.store16(source + 12, 256);
	mmu.store16(source + 14, 256);
	mmu.store16(source + 16, 0);
	cpu.gprs[0] = source;
	cpu.gprs[1] = destination;
	cpu.gprs[2] = 1;

	irq.swi(0x0e);

	assert.deepEqual(
		[0, 2, 4, 6].map((offset) => mmu.load16(destination + offset)),
		[256, 0, 0, 256]
	);
	assert.equal(mmu.load32(destination + 8), 12 * 256);
	assert.equal(mmu.load32(destination + 12), 23 * 256);
});

test("ObjAffineSet advances through padded 8-byte source records", () => {
	const { irq, cpu, mmu, base } = softwareInterruptHarness();
	const source = base + 0x100;
	const destination = base + 0x200;
	const records = [
		[0x0100, 0x0100, 0x0000],
		[0x0200, 0x0300, 0x4000]
	];
	for (let index = 0; index < records.length; ++index) {
		const offset = source + index * 8;
		for (let field = 0; field < 3; ++field) {
			mmu.store16(offset + field * 2, records[index][field]);
		}
		mmu.store16(offset + 6, 0xffff);
	}
	cpu.gprs[0] = source;
	cpu.gprs[1] = destination;
	cpu.gprs[2] = records.length;
	cpu.gprs[3] = 2;

	irq.swi(0x0f);

	assert.deepEqual(
		[0, 2, 4, 6, 8, 10, 12, 14].map((offset) => mmu.loadU16(destination + offset)),
		[0x0100, 0, 0, 0x0100, 0, 0xfe00, 0x0300, 0]
	);
});

test("SoundBias SWI selects the documented output bias", () => {
	const { irq, cpu, io } = softwareInterruptHarness();
	cpu.gprs[0] = 0;
	irq.swi(0x19);
	cpu.gprs[0] = 1;
	irq.swi(0x19);
	assert.deepEqual(io.writes, [[io.SOUNDBIAS, 0], [io.SOUNDBIAS, 0x200]]);
});

test("SoundBias SWI preserves the selected Direct Sound resolution", () => {
	const { irq, cpu, io } = softwareInterruptHarness();
	io.registers[io.SOUNDBIAS >> 1] = 0xc000;

	cpu.gprs[0] = 1;
	irq.swi(0x19);
	assert.equal(io.loadU16(io.SOUNDBIAS), 0xc200);

	cpu.gprs[0] = 0;
	irq.swi(0x19);
	assert.equal(io.loadU16(io.SOUNDBIAS), 0xc000);
	assert.deepEqual(io.writes, [
		[io.SOUNDBIAS, 0xc200],
		[io.SOUNDBIAS, 0xc000]
	]);
});

test("SOUNDCNT_L routes PSG channels and scales each stereo side independently", () => {
	const audio = Object.create(Audio.prototype);
	Object.assign(audio, {
		SOUND_MAX: 0x400,
		PSG_MAX: 0x80,
		masterVolume: 1,
		soundRatio: 1,
		squareChannels: [
			{ playing: true, sample: 1 },
			{ playing: false, sample: 0 }
		],
		playingChannel3: false,
		playingChannel4: false,
		enableChannelA: false,
		enableChannelB: false,
		buffers: [new Float32Array(1), new Float32Array(1)],
		samplePointer: 0,
		sampleMask: 0,
		updateTimers() {},
		core: { irq: { pollNextEvent() {} } }
	});

	audio.writeSoundControlLo((7 << 4) | (1 << 12));
	audio.sample();
	assert.equal(audio.masterVolumeLeft, 7);
	assert.equal(audio.masterVolumeRight, 0);
	assert.equal(audio.buffers[0][0], 0x1ff / 0x400);
	assert.equal(audio.buffers[1][0], 0);

	audio.writeSoundControlLo(7 | (1 << 8));
	audio.sample();
	assert.equal(audio.masterVolumeRight, 7);
	assert.equal(audio.masterVolumeLeft, 0);
	assert.equal(audio.buffers[0][0], 0);
	assert.equal(audio.buffers[1][0], 0x1ff / 0x400);
});

test("SOUNDBIAS offsets and clips both sides of the mixed audio signal", () => {
	const audio = Object.create(Audio.prototype);
	Object.assign(audio, {
		SOUND_MAX: 0x400,
		FIFO_MAX: 0x200,
		masterVolume: 1,
		soundBias: 0x0200,
		enabledLeft: 0,
		enabledRight: 0,
		enableChannelA: true,
		enableChannelB: false,
		fifoASample: 0.25,
		fifoBSample: 0,
		ratioChannelA: 1,
		ratioChannelB: 1,
		enableLeftChannelA: true,
		enableRightChannelA: false,
		enableLeftChannelB: false,
		enableRightChannelB: false,
		buffers: [new Float32Array(8), new Float32Array(8)],
		samplePointer: 0,
		sampleMask: 7
	});

	audio.sample();
	audio.fifoASample = 1;
	audio.sample();
	audio.fifoASample = -1;
	audio.sample();
	audio.soundBias = 0;
	audio.sample();
	audio.fifoASample = 1;
	audio.sample();

	assert.deepEqual(Array.from(audio.buffers[0].slice(0, 5)), [
		0.125,
		0x1ff / 0x400,
		-0.5,
		0,
		0.5
	]);
	assert.deepEqual(Array.from(audio.buffers[1].slice(0, 5)), [0, 0, 0, 0, 0]);
});

test("audio skips unrouted PSG mixing without changing Direct Sound output", () => {
	const audio = Object.create(Audio.prototype);
	let psgReads = 0;
	Object.assign(audio, {
		SOUND_MAX: 0x400,
		FIFO_MAX: 0x200,
		masterVolume: 1,
		enabledLeft: 0,
		enabledRight: 0,
		enableChannelA: true,
		enableChannelB: false,
		fifoASample: 0.5,
		fifoBSample: 0,
		ratioChannelA: 1,
		ratioChannelB: 1,
		enableLeftChannelA: true,
		enableRightChannelA: false,
		enableLeftChannelB: false,
		enableRightChannelB: false,
		buffers: [new Float32Array(1), new Float32Array(1)],
		samplePointer: 0,
		sampleMask: 0
	});
	Object.defineProperties(audio, {
		squareChannels: {
			get() {
				++psgReads;
				return [{ playing: true, sample: 1 }, { playing: true, sample: -1 }];
			}
		},
		playingChannel3: {
			get() {
				++psgReads;
				return true;
			}
		},
		playingChannel4: {
			get() {
				++psgReads;
				return true;
			}
		},
		soundRatio: {
			get() {
				++psgReads;
				return 1;
			}
		},
		PSG_MAX: {
			get() {
				++psgReads;
				return 0x80;
			}
		},
		masterVolumeLeft: {
			get() {
				++psgReads;
				return 7;
			}
		},
		masterVolumeRight: {
			get() {
				++psgReads;
				return 7;
			}
		}
	});

	audio.sample();
	assert.equal(audio.buffers[0][0], 0.25);
	assert.equal(audio.buffers[1][0], 0);
	assert.equal(psgReads, 0);
});

test("audio mixer clamps stereo output and preserves NaN and negative zero", () => {
	const audio = Object.create(Audio.prototype);
	Object.assign(audio, {
		SOUND_MAX: 1,
		FIFO_MAX: 2,
		PSG_MAX: 1,
		masterVolume: 1,
		masterVolumeLeft: 0,
		masterVolumeRight: 0,
		soundRatio: 1,
		squareChannels: [{ playing: false }, { playing: false }],
		playingChannel3: false,
		playingChannel4: false,
		enableChannelA: true,
		enableChannelB: true,
		fifoASample: 1,
		fifoBSample: -1,
		ratioChannelA: 1,
		ratioChannelB: 1,
		enableLeftChannelA: true,
		enableRightChannelA: false,
		enableLeftChannelB: false,
		enableRightChannelB: true,
		buffers: [new Float32Array(1), new Float32Array(1)],
		samplePointer: 0,
		sampleMask: 0
	});

	audio.sample();
	assert.equal(audio.buffers[0][0], 1);
	assert.equal(audio.buffers[1][0], -1);

	audio.fifoASample = NaN;
	audio.fifoBSample = 0;
	audio.sample();
	assert.ok(Number.isNaN(audio.buffers[0][0]));
	assert.equal(audio.buffers[1][0], 0);

	audio.enableChannelA = false;
	audio.enableChannelB = false;
	audio.masterVolume = -0;
	audio.sample();
	assert.equal(1 / audio.buffers[0][0], -Infinity);
	assert.equal(1 / audio.buffers[1][0], -Infinity);
});

test("audio sampling skips an unused mix when no host output buffers exist", () => {
	const audio = Object.create(Audio.prototype);
	Object.assign(audio, {
		buffers: null,
		samplePointer: 5,
		sampleMask: 7
	});

	assert.doesNotThrow(() => audio.sample());
	assert.equal(audio.samplePointer, 6);
});

test("muted audio advances the sample ring without mixing", () => {
	const audio = Object.create(Audio.prototype);
	Object.assign(audio, {
		buffers: [new Float32Array(8), new Float32Array(8)],
		_masterEnable: false,
		samplePointer: 5,
		sampleMask: 7
	});

	assert.doesNotThrow(() => audio.sample());
	assert.equal(audio.samplePointer, 6);
});

test("muted audio skips catch-up mixes and advances channel clocks", () => {
	const audio = Object.create(Audio.prototype);
	Object.assign(audio, {
		buffers: [new Float32Array(8), new Float32Array(8)],
		_masterEnable: false,
		samplePointer: 5,
		sampleMask: 7,
		sampleInterval: 16,
		nextSample: 0,
		nextEvent: 0,
		enabled: true,
		cpu: { cycles: 4096 },
		squareChannels: [{ playing: false }, { playing: false }],
		playingChannel3: true,
		channel3Next: 0,
		channel3Interval: 1024,
		channel3Write: true,
		channel3Bank: 0,
		channel3Dimension: 0,
		channel3Pointer: 0,
		channel3Timed: false,
		waveData: new Uint8Array(32),
		playingChannel4: false,
		sample() { throw new Error("muted samples must not be mixed"); }
	});

	audio.updateTimers();
	assert.equal(audio.samplePointer, 6, "257 muted sample slots preserve ring position");
	assert.equal(audio.nextSample, 4112);
	assert.equal(audio.channel3Pointer, 5, "wave channel events continue during mute");
	assert.equal(audio.channel3Next, 5120);
});

test("ScriptProcessor audio resumes at the live ring position after mute", () => {
	const audio = Object.create(Audio.prototype);
	Object.assign(audio, {
		_masterEnable: false,
		workletNode: null,
		samplePointer: 73,
		outputPointer: 12
	});

	audio.masterEnable = true;
	assert.equal(audio.outputPointer, 73);

	audio.samplePointer = 121;
	audio.outputPointer = 80;
	audio.masterEnable = false;
	assert.equal(audio.outputPointer, 121);
});

test("audio without output buffers skips sample slots but keeps clocks aligned", () => {
	const audio = Object.create(Audio.prototype);
	let mixedSamples = 0;
	Object.assign(audio, {
		buffers: null,
		samplePointer: 5,
		sampleMask: 7,
		sampleInterval: 16,
		nextSample: 0,
		nextEvent: 0,
		enabled: true,
		cpu: { cycles: 4096 },
		squareChannels: [{ playing: false }, { playing: false }],
		playingChannel3: true,
		channel3Next: 0,
		channel3Interval: 1024,
		channel3Write: true,
		channel3Bank: 0,
		channel3Dimension: 0,
		channel3Pointer: 0,
		channel3Timed: false,
		waveData: new Uint8Array(32),
		playingChannel4: false,
		core: { irq: { pollNextEvent() {} } },
		sample() { ++mixedSamples; }
	});

	audio.updateTimers();
	assert.equal(mixedSamples, 0, "there is no output consumer to mix samples for");
	assert.equal(audio.samplePointer, 6, "257 skipped slots wrap through the eight-slot ring");
	assert.equal(audio.nextSample, 4112);
	assert.equal(audio.channel3Pointer, 5, "wave channel events still catch up individually");
	assert.equal(audio.channel3Next, 5120);
});

test("PSG routing does not trigger square or noise channels", () => {
	const audio = Object.create(Audio.prototype);
	const makeSquare = () => ({
		playing: false,
		sample: 0,
		duty: 0.5,
		increment: 0,
		step: 0,
		initialVolume: 0,
		volume: 0,
		frequency: 0,
		interval: 1024,
		sweepSteps: 0,
		sweepIncrement: 1,
		sweepInterval: 0,
		doSweep: false,
		raise: 0,
		lower: 0,
		nextStep: 0,
		timed: false,
		length: 0,
		end: 0
	});
	Object.assign(audio, {
		cpuFrequency: 0x1000000,
		cpu: { cycles: 100 },
		squareChannels: [makeSquare(), makeSquare()],
		channel4: {
			sample: 0,
			lfsr: 0x7fff,
			width: 15,
			interval: 32,
			increment: 0,
			step: 0,
			initialVolume: 0,
			volume: 0,
			nextStep: 0,
			timed: false,
			length: 0,
			end: 0,
			next: 0
		},
		enabledLeft: 0,
		enabledRight: 0,
		masterVolumeLeft: 0,
		masterVolumeRight: 0,
		playingChannel3: false,
		playingChannel4: false,
		nextEvent: Infinity,
		updateTimers() {},
		core: { irq: { pollNextEvent() {} } }
	});

	// A route bit must not start a channel, and setup writes must wait for bit 15.
	audio.writeSoundControlLo(1 << 8);
	assert.equal(audio.squareChannels[0].playing, false);
	audio.writeSquareChannelSweep(0, 0x20);
	audio.writeSquareChannelDLE(0, 0xf000);
	audio.writeSquareChannelFC(0, 0x0123);
	assert.equal(audio.squareChannels[0].playing, false);

	// The trigger bit starts the oscillator even when neither side routes it.
	audio.writeSoundControlLo(0);
	audio.writeSquareChannelFC(0, 0x8000 | 0x0123);
	assert.equal(audio.squareChannels[0].playing, true);

	// Noise route and parameter writes also stay separate from its trigger.
	audio.writeSoundControlLo(1 << 15);
	assert.equal(audio.playingChannel4, false);
	audio.writeSoundControlLo(0);
	audio.writeChannel4LE(0xf000);
	audio.writeChannel4FC(0x003b);
	assert.equal(audio.playingChannel4, false);
	audio.writeChannel4FC(0x8000 | 0x003b);
	assert.equal(audio.playingChannel4, true);
	assert.equal(audio.channel4.lfsr, 0x7f);

	// Frequency and width updates while active do not reseed the noise counter.
	audio.channel4.lfsr = 0x35;
	audio.writeChannel4FC(0x0002);
	assert.equal(audio.channel4.lfsr, 0x35);
	assert.equal(audio.playingChannel4, true);
});

test("unrouted wave and noise channels continue advancing their oscillators", () => {
	const audio = Object.create(Audio.prototype);
	Object.assign(audio, {
		cpu: { cycles: 10 },
		cpuFrequency: 0x1000000,
		enabled: true,
		nextEvent: 0,
		nextSample: Infinity,
		sampleInterval: 1,
		squareChannels: [{ playing: false }, { playing: false }],
		playingChannel3: true,
		channel3Next: 0,
		channel3Interval: 1,
		channel3Write: true,
		channel3Bank: 0,
		channel3Dimension: 0,
		channel3Pointer: 0,
		channel3Timed: false,
		channel3Sample: 0,
		channel3Volume: 1,
		waveData: new Uint8Array(32),
		playingChannel4: true,
		channel4: {
			timed: false,
			end: 100,
			next: 0,
			interval: 1,
			lfsr: 0x7fff,
			width: 15,
			sample: 0,
			volume: 1,
			step: 0
		},
		updateEnvelope() {},
		core: { irq: { pollNextEvent() {} } },
		sample() {}
	});

	audio.updateTimers();
	assert.equal(audio.channel3Pointer, 11);
	assert.notEqual(audio.channel4.lfsr, 0x7fff);
});

test("audio ring buffer holds four callbacks at the highest SOUNDBIAS rate", () => {
	const originalWindowAudioContext = context.window.AudioContext;
	const originalAudioContext = context.AudioContext;
	class MockAudioContext {
		constructor() {
			this.sampleRate = 44100;
			this.destination = {};
		}
		createScriptProcessor() {
			return { connect() {}, disconnect() {} };
		}
	}
	context.window.AudioContext = MockAudioContext;
	context.AudioContext = MockAudioContext;
	try {
		const audio = new Audio();
		const requiredSamples = Math.ceil(
			(audio.bufferSize << 2) * (262144 / 44100)
		);
		assert.ok(audio.maxSamples >= requiredSamples);
		assert.equal(audio.maxSamples & (audio.maxSamples - 1), 0);
		assert.equal(audio.sampleMask, audio.maxSamples - 1);
		assert.equal(audio.buffers[0].length, audio.maxSamples);
		assert.equal(audio.buffers[1].length, audio.maxSamples);
	} finally {
		if (originalWindowAudioContext === undefined) {
			delete context.window.AudioContext;
		} else {
			context.window.AudioContext = originalWindowAudioContext;
		}
		if (originalAudioContext === undefined) {
			delete context.AudioContext;
		} else {
			context.AudioContext = originalAudioContext;
		}
	}
});

test("audio output resampling interpolates between GBA samples", () => {
	const audio = Object.create(Audio.prototype);
	const left = new Float32Array(4);
	const right = new Float32Array(4);
	Object.assign(audio, {
		masterEnable: true,
		bufferSize: 4,
		maxSamples: 16,
		sampleMask: 15,
		buffers: [
			Float32Array.from([0, 1, 0, -1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
			Float32Array.from([0, -1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
		],
		outputPointer: 0,
		samplePointer: 8,
		resampleRatio: 0.5,
		backup: 0,
		totalSamples: 0
	});

	audio.audioProcess({
		outputBuffer: {
			getChannelData(channel) {
				return channel ? right : left;
			}
		}
	});

	assert.deepEqual(Array.from(left), [0, 0.5, 1, 0.5]);
	assert.deepEqual(Array.from(right), [0, -0.5, -1, -0.5]);
	assert.equal(audio.outputPointer, 2);
});

test("Sound 3 frequency changes do not restart playback without the trigger bit", () => {
	let resets = 0;
	const audio = Object.create(Audio.prototype);
	Object.assign(audio, {
		cpuFrequency: 16777216,
		channel3Write: true,
		channel3Pointer: 13,
		resetChannel3() {
			resets++;
		}
	});

	audio.writeChannel3X(0x0400);

	assert.equal(resets, 0);
	assert.equal(audio.channel3Pointer, 13);
	assert.ok(audio.channel3Interval > 0);
});

test("Sound 3 reads the high wave-RAM nibble before the low nibble", () => {
	const audio = Object.create(Audio.prototype);
	Object.assign(audio, {
		enabled: true,
		cpu: { cycles: 0 },
		nextEvent: 0,
		nextSample: Infinity,
		sampleInterval: Infinity,
		squareChannels: [{ playing: false }, { playing: false }],
		playingChannel3: true,
		channel3Write: 0x80,
		channel3Pointer: 0,
		channel3Interval: 2,
		channel3Next: 0,
		channel3Dimension: 0,
		channel3Bank: 0,
		channel3Timed: false,
		channel3End: Infinity,
		waveData: Uint8Array.from([0x67, ...new Array(31).fill(0)])
	});

	audio.updateTimers();
	assert.equal(audio.channel3Sample, (6 - 8) / 8);
	assert.equal(audio.channel3Pointer, 1);

	audio.cpu.cycles = 2;
	audio.updateTimers();
	assert.equal(audio.channel3Sample, (7 - 8) / 8);
	assert.equal(audio.channel3Pointer, 2);
});

test("Sound 3 single-bank playback follows the selected bank and wraps after 32 samples", () => {
	const waveData = new Uint8Array(32);
	waveData[0] = 0x12;
	waveData[16] = 0xab;
	const audio = Object.create(Audio.prototype);
	Object.assign(audio, {
		enabled: true,
		cpu: { cycles: 0 },
		nextEvent: 0,
		nextSample: Infinity,
		sampleInterval: Infinity,
		squareChannels: [{ playing: false }, { playing: false }],
		playingChannel3: true,
		channel3Write: 0x80,
		channel3Pointer: 0,
		channel3Interval: 2,
		channel3Next: 0,
		channel3Dimension: 0,
		channel3Bank: 0x40,
		channel3Timed: false,
		channel3End: Infinity,
		waveData
	});

	for (let step = 0; step < 32; ++step) {
		audio.cpu.cycles = step * audio.channel3Interval;
		audio.updateTimers();
		if (step === 0) {
			assert.equal(audio.channel3Sample, (0xa - 8) / 8);
		} else if (step === 1) {
			assert.equal(audio.channel3Sample, (0xb - 8) / 8);
		}
	}
	assert.equal(audio.channel3Pointer, 0);
});

test("Sound 3 64-step playback plays the selected bank before the other bank", () => {
	const waveData = new Uint8Array(32);
	waveData[0] = 0x12;
	waveData[16] = 0xab;
	const audio = Object.create(Audio.prototype);
	Object.assign(audio, {
		enabled: true,
		cpu: { cycles: 0 },
		nextEvent: 0,
		nextSample: Infinity,
		sampleInterval: Infinity,
		squareChannels: [{ playing: false }, { playing: false }],
		playingChannel3: true,
		channel3Write: 0x80,
		channel3Pointer: 0,
		channel3Interval: 2,
		channel3Next: 0,
		channel3Dimension: 0x20,
		channel3Bank: 0x40,
		channel3Timed: false,
		channel3End: Infinity,
		waveData
	});

	for (let step = 0; step < 64; ++step) {
		audio.cpu.cycles = step * audio.channel3Interval;
		audio.updateTimers();
		if (step === 0) {
			assert.equal(audio.channel3Sample, (0xa - 8) / 8);
		} else if (step === 1) {
			assert.equal(audio.channel3Sample, (0xb - 8) / 8);
		} else if (step === 32) {
			assert.equal(audio.channel3Sample, (0x1 - 8) / 8);
		} else if (step === 33) {
			assert.equal(audio.channel3Sample, (0x2 - 8) / 8);
		}
	}
	assert.equal(audio.channel3Pointer, 0);
});

test("Sound 3 trigger restarts the waveform position", () => {
	const audio = Object.create(Audio.prototype);
	Object.assign(audio, {
		cpuFrequency: 16777216,
		cpu: { cycles: 100 },
		core: { irq: { pollNextEvent() {} } },
		enabled: false,
		channel3Write: true,
		channel3Pointer: 13,
		channel3Length: 20,
		nextEvent: 0
	});

	audio.writeChannel3X(0x8400);

	assert.equal(audio.channel3Pointer, 0);
	assert.equal(audio.channel3Next, 100);
	assert.equal(audio.channel3End, 120);
	assert.equal(audio.playingChannel3, true);
});

test("Wave RAM reads and writes honor the accessible bank mapping", () => {
	function audioState(enabled, selectedBank) {
		const audio = Object.create(Audio.prototype);
		audio.enabled = enabled;
		audio.channel3Bank = selectedBank;
		audio.waveData = new Uint8Array(32);
		return audio;
	}
	function readWaveRam(audio) {
		const io = new IO();
		io.audio = audio;
		io.registers = new Uint16Array(0x200);
		return io.loadU16(io.WAVE_RAM0_LO);
	}
	function writtenBank(enabled, selectedBank) {
		const audio = audioState(enabled, selectedBank);
		audio.writeWaveData(0, 0x1234, 2);
		return audio;
	}

	const disabled = writtenBank(false, 0x40);
	assert.deepEqual(Array.from(disabled.waveData.slice(0, 2)), [0, 0]);
	assert.deepEqual(Array.from(disabled.waveData.slice(16, 18)), [0x34, 0x12]);

	const enabledPlayingBank1 = writtenBank(true, 0x40);
	assert.deepEqual(Array.from(enabledPlayingBank1.waveData.slice(0, 2)), [0x34, 0x12]);
	assert.deepEqual(Array.from(enabledPlayingBank1.waveData.slice(16, 18)), [0, 0]);

	const enabledPlayingBank0 = writtenBank(true, 0);
	assert.deepEqual(Array.from(enabledPlayingBank0.waveData.slice(0, 2)), [0, 0]);
	assert.deepEqual(Array.from(enabledPlayingBank0.waveData.slice(16, 18)), [0x34, 0x12]);

	const readable = audioState(false, 0x40);
	readable.waveData.set([0x11, 0x22], 0);
	readable.waveData.set([0x33, 0x44], 16);
	assert.equal(readWaveRam(readable), 0x4433);
	readable.enabled = true;
	assert.equal(readWaveRam(readable), 0x2211);
	readable.channel3Bank = 0;
	assert.equal(readWaveRam(readable), 0x4433);
	readable.channel3Bank = 0x40;
	assert.equal(readWaveRam(readable), 0x2211);
});

test("Wave RAM byte writes preserve the neighboring sample byte", () => {
	const audio = Object.create(Audio.prototype);
	Object.assign(audio, {
		enabled: false,
		channel3Bank: 0x40,
		waveData: new Uint8Array(32)
	});
	audio.waveData.set([0x33, 0x44], 16);
	audio.waveData.set([0x77, 0x88], 30);

	const io = new IO();
	io.audio = audio;
	io.store8(io.WAVE_RAM0_LO, 0x55);
	assert.deepEqual(Array.from(audio.waveData.slice(16, 18)), [0x55, 0x44]);

	io.store8(io.WAVE_RAM0_LO | 1, 0x66);
	assert.deepEqual(Array.from(audio.waveData.slice(16, 18)), [0x55, 0x66]);
	assert.equal(io.loadU16(io.WAVE_RAM0_LO), 0x6655);

	io.store8(io.WAVE_RAM3_HI | 1, 0x99);
	assert.deepEqual(Array.from(audio.waveData.slice(30, 32)), [0x77, 0x99]);
});

test("noise channel LFSR follows the captured 7-bit sequence and both full periods", () => {
	for (const width of [7, 15]) {
		const audio = Object.create(Audio.prototype);
		Object.assign(audio, {
			playingChannel4: false,
			cpu: { cycles: 0 },
			core: { irq: { pollNextEvent() {} } },
			nextEvent: 0,
			enabled: false,
			channel4: {
				width,
				lfsr: 0,
				volume: 1,
				timed: false,
				length: 0,
				end: 0,
				next: 0,
				step: 0
			}
		});

		audio.resetChannel4();
		const initial = (1 << width) - 1;
		assert.equal(audio.channel4.lfsr, initial);
		const firstBits = [];
		const states = new Set();
		const period = initial;
		for (let step = 0; step < period; ++step) {
			states.add(audio.channel4.lfsr);
			const bit = audio.clockChannel4();
			if (width == 7 && step < 7) {
				firstBits.push(bit);
			}
		}
		assert.equal(states.size, period);
		assert.equal(audio.channel4.lfsr, initial);
		if (width == 7) {
			assert.deepEqual(firstBits, [1, 1, 1, 1, 1, 1, 0]);
		}
	}
});

test("disabling Sound 3 immediately stops waveform playback", () => {
	const audio = Object.create(Audio.prototype);
	Object.assign(audio, {
		channel3Write: 0x80,
		playingChannel3: true,
		core: { irq: { pollNextEvent() {} } }
	});

	audio.writeChannel3Lo(0);

	assert.equal(audio.channel3Write, 0);
	assert.equal(audio.playingChannel3, false);
});

test("enabling Sound 3 output alone does not trigger playback", () => {
	let resets = 0;
	const audio = Object.create(Audio.prototype);
	Object.assign(audio, {
		channel3Write: 0,
		playingChannel3: false,
		core: { irq: { pollNextEvent() {} } },
		resetChannel3() {
			resets++;
		}
	});

	audio.writeChannel3Lo(0x80);

	assert.equal(audio.channel3Write, 0x80);
	assert.equal(audio.playingChannel3, false);
	assert.equal(resets, 0);
});

test("SOUNDCNT_X reports master power and active PSG channels", () => {
	const io = new IO();
	io.registers = new Uint16Array(0x200);
	let stubCalls = 0;
	io.core = {
		STUB() {
			stubCalls++;
		}
	};
	io.audio = {
		enabled: true,
		squareChannels: [{ playing: true }, { playing: false }],
		playingChannel3: true,
		playingChannel4: true
	};

	assert.equal(io.loadU16(io.SOUNDCNT_X), 0x008d);

	io.audio.squareChannels[0].playing = false;
	io.audio.playingChannel3 = false;
	assert.equal(io.loadU16(io.SOUNDCNT_X), 0x0088);

	io.audio.enabled = false;
	io.audio.playingChannel4 = false;
	assert.equal(io.loadU16(io.SOUNDCNT_X), 0x0000);
	assert.equal(stubCalls, 0);
});

test("SOUNDCNT_H resets FIFO while its reset command bits read back as zero", () => {
	const io = new IO();
	io.registers = new Uint16Array(0x200);
	const controlWrites = [];
	io.audio = {
		writeSoundControlHi(value) {
			controlWrites.push(value);
		}
	};

	io.store16(io.SOUNDCNT_HI, 0x8802);

	assert.deepEqual(controlWrites, [0x8802]);
	assert.equal(io.registers[io.SOUNDCNT_HI >> 1], 0x0002);
	assert.equal(io.loadU16(io.SOUNDCNT_HI), 0x0002);
});

test("old save states do not restore SOUNDCNT_H FIFO reset commands", () => {
	const io = new IO();
	const registers = new Uint16Array(0x200);
	registers[io.SOUNDCNT_HI >> 1] = 0x888f;
	// defrost also replays all video registers; isolate the audio-state
	// sanitization this regression covers.
	io.store16 = () => {};

	io.defrost({ registers: registers.buffer });

	assert.equal(io.registers[io.SOUNDCNT_HI >> 1], 0x000f);
});

test("audio timer catch-up handles a long DMA stall without recursion", () => {
	const audio = Object.create(Audio.prototype);
	Object.assign(audio, {
		enabled: true,
		buffers: [new Float32Array(1), new Float32Array(1)],
		samplePointer: 0,
		sampleMask: 0,
		cpu: { cycles: 655360 },
		nextEvent: Infinity,
		nextSample: 0,
		sampleInterval: 16,
		sampleCount: 0,
		squareChannels: [{ playing: false }, { playing: false }],
		playingChannel3: false,
		playingChannel4: false,
		sample() {
			this.sampleCount++;
		}
	});

	assert.doesNotThrow(() => audio.updateTimers());
	assert.equal(audio.sampleCount, 40961);
	assert.equal(audio.nextSample, 655376);
});

test("audio output interpolation wraps across the ring-buffer boundary", () => {
	const audio = Object.create(Audio.prototype);
	const left = new Float32Array(4);
	const right = new Float32Array(4);
	const leftSamples = new Float32Array(16);
	const rightSamples = new Float32Array(16);
	leftSamples[15] = 1;
	leftSamples[0] = 0;
	rightSamples[15] = -1;
	rightSamples[0] = 0;
	Object.assign(audio, {
		masterEnable: true,
		bufferSize: 4,
		maxSamples: 16,
		sampleMask: 15,
		buffers: [leftSamples, rightSamples],
		outputPointer: 14,
		samplePointer: 1,
		resampleRatio: 0.5,
		backup: 0,
		totalSamples: 0
	});

	audio.audioProcess({
		outputBuffer: {
			getChannelData(channel) {
				return channel ? right : left;
			}
		}
	});

	assert.deepEqual(Array.from(left), [0, 0.5, 1, 0.5]);
	assert.deepEqual(Array.from(right), [0, -0.5, -1, -0.5]);
	assert.equal(audio.outputPointer, 0);
});

test("Direct Sound FIFO reset drops queued words but lets the active word finish", () => {
	const audio = Object.create(Audio.prototype);
	const io = { FIFO_A_LO: 0x0a0, FIFO_B_LO: 0x0a4 };
	const mmu = { BASE_IO: 0x04000000, DMA_TIMING_CUSTOM: 3 };
	const fifoDmas = [
		{ enable: true, timing: 3, dest: 0x040000a0 },
		{ enable: true, timing: 3, dest: 0x040000a4 }
	];
	Object.assign(audio, {
		SOUND_MAX: 0x400,
		FIFO_MAX: 0x80,
		PSG_MAX: 0x80,
		masterVolume: 1,
		masterVolumeLeft: 0,
		masterVolumeRight: 0,
		soundRatio: 1,
		ratioChannelA: 1,
		ratioChannelB: 1,
		enabledLeft: 0,
		enabledRight: 0,
		enableChannelA: 0x0300,
		enableChannelB: 0x3000,
		enableLeftChannelA: 0x0200,
		enableRightChannelA: 0x0100,
		enableLeftChannelB: 0x2000,
		enableRightChannelB: 0x1000,
		squareChannels: [
			{ playing: false, sample: 0 },
			{ playing: false, sample: 0 }
		],
		playingChannel3: false,
		playingChannel4: false,
		fifoA: [0.25, 0.5, 0.75, 1, 0.125],
		fifoB: [-0.25, -0.5, -0.75, -1, -0.125],
		fifoAInternal: [],
		fifoBInternal: [],
		fifoASample: 0,
		fifoBSample: 0,
		dmaA: 0,
		dmaB: 1,
		cpu: { mmu, irq: { io } },
		core: {
			irq: { dma: fifoDmas },
			mmu: { serviceDma() {} }
		},
		buffers: [new Float32Array(1), new Float32Array(1)],
		samplePointer: 0,
		sampleMask: 0
	});

	audio.sampleFifoA();
	audio.sampleFifoB();
	assert.equal(audio.fifoASample, 0.25);
	assert.equal(audio.fifoBSample, -0.25);
	assert.deepEqual(Array.from(audio.fifoAInternal), [0.5, 0.75, 1]);
	assert.deepEqual(Array.from(audio.fifoBInternal), [-0.5, -0.75, -1]);

	audio.sampleFifoA();
	audio.sampleFifoB();
	assert.equal(audio.fifoASample, 0.5);
	assert.equal(audio.fifoBSample, -0.5);
	audio.sample();
	assert.ok(Number.isFinite(audio.buffers[0][0]));
	assert.ok(Number.isFinite(audio.buffers[1][0]));

	audio.writeSoundControlHi(0x8800);
	assert.equal(audio.fifoA.length, 0);
	assert.equal(audio.fifoB.length, 0);
	assert.deepEqual(Array.from(audio.fifoAInternal), [0.75, 1]);
	assert.deepEqual(Array.from(audio.fifoBInternal), [-0.75, -1]);
	assert.equal(audio.fifoASample, 0.5);
	assert.equal(audio.fifoBSample, -0.5);

	audio.sampleFifoA();
	audio.sampleFifoB();
	assert.equal(audio.fifoASample, 0.75);
	assert.equal(audio.fifoBSample, -0.75);
	audio.sampleFifoA();
	audio.sampleFifoB();
	assert.equal(audio.fifoASample, 1);
	assert.equal(audio.fifoBSample, -1);
	audio.sampleFifoA();
	audio.sampleFifoB();
	assert.equal(audio.fifoASample, 1, "an empty FIFO holds the last DAC sample");
	assert.equal(audio.fifoBSample, -1, "an empty FIFO holds the last DAC sample");
});

test("Direct Sound FIFO sampling without a scheduled DMA channel does not crash", () => {
	const audio = Object.create(Audio.prototype);
	Object.assign(audio, {
		fifoA: [0.25],
		fifoB: [-0.5],
		fifoASample: 0,
		fifoBSample: 0,
		dmaA: -1,
		dmaB: -1
	});

	assert.doesNotThrow(() => audio.sampleFifoA());
	assert.doesNotThrow(() => audio.sampleFifoB());
	assert.equal(audio.fifoASample, 0.25);
	assert.equal(audio.fifoBSample, -0.5);
	assert.doesNotThrow(() => audio.sampleFifoA());
	assert.doesNotThrow(() => audio.sampleFifoB());
	assert.equal(audio.fifoASample, 0.25);
	assert.equal(audio.fifoBSample, -0.5);
});

test("Direct Sound loads FIFO words into its internal playback buffer", () => {
	const audio = Object.create(Audio.prototype);
	Object.assign(audio, {
		fifoA: [1, 2, 3, 4, 5, 6, 7, 8],
		fifoAInternal: [],
		fifoASample: 0,
		dmaA: -1
	});

	for (const expected of [1, 2, 3, 4]) {
		audio.sampleFifoA();
		assert.equal(audio.fifoASample, expected);
	}
	assert.equal(audio.fifoA.length, 4);
	assert.deepEqual(Array.from(audio.fifoAInternal), []);

	audio.sampleFifoA();
	assert.equal(audio.fifoASample, 5);
	assert.equal(audio.fifoA.length, 0);
	assert.deepEqual(Array.from(audio.fifoAInternal), [6, 7, 8]);
});

test("timer overflows consume Direct Sound FIFO samples without DMA", () => {
	const irq = new IRQ();
	const io = {
		registers: new Uint16Array(0x200),
		TM0CNT_LO: 0x100,
		TM1CNT_LO: 0x104,
		TM2CNT_LO: 0x108,
		TM3CNT_LO: 0x10c
	};
	const audio = Object.create(Audio.prototype);
	Object.assign(audio, {
		enabled: true,
		nextEvent: Infinity,
		enableChannelA: true,
		enableChannelB: true,
		soundTimerA: 0,
		soundTimerB: 0x4000,
		dmaA: -1,
		dmaB: -1,
		fifoA: [0.25],
		fifoB: [-0.5],
		fifoASample: 0,
		fifoBSample: 0,
		updateTimers() {}
	});

	irq.cpu = { cycles: 100 };
	irq.core = {
		sio: null,
		ASSERT(condition, message) { assert.ok(condition, message); }
	};
	irq.video = { nextEvent: 1000, updateTimers() {} };
	irq.audio = audio;
	irq.io = io;
	irq.nextEvent = 100;
	irq.timersEnabled = 2;
	irq.timers = [
		{
			enable: true,
			nextEvent: 100,
			overflowInterval: 200,
			reload: 0xff00,
			oldReload: 0,
			countUp: false,
			doIrq: false
		},
		{
			enable: true,
			nextEvent: 200,
			overflowInterval: 300,
			reload: 0xfe00,
			oldReload: 0,
			countUp: false,
			doIrq: false
		},
		{ enable: false, countUp: false, nextEvent: 0 },
		{ enable: false, countUp: false, nextEvent: 0 }
	];
	irq.dma = Array.from({ length: 4 }, () => ({
		enable: false,
		doIrq: false,
		nextIRQ: 0
	}));

	irq.updateTimers();

	assert.equal(audio.fifoA.length, 0);
	assert.equal(audio.fifoB.length, 1);
	assert.equal(audio.fifoASample, 0.25);
	assert.equal(audio.fifoBSample, 0);

	irq.cpu.cycles = 200;
	irq.updateTimers();

	assert.equal(audio.fifoB.length, 0);
	assert.equal(audio.fifoBSample, -0.5);

	irq.cpu.cycles = 300;
	irq.updateTimers();

	assert.equal(audio.fifoA.length, 0);
	assert.equal(audio.fifoASample, 0.25);
});

function timerHarness(cycles, timers, audio) {
	const irq = new IRQ();
	const io = {
		TM0CNT_LO: 0x100,
		IF: 0x202,
		registers: new Uint16Array(0x200)
	};
	const cpu = { cycles, raiseIRQ() {} };
	irq.cpu = cpu;
	irq.io = io;
	irq.core = {
		sio: null,
		ASSERT(condition, message) { assert.ok(condition, message); }
	};
	irq.video = {
		nextEvent: cycles + 1000,
		updateTimers() {}
	};
	irq.audio = Object.assign(
		{ enabled: false, updateTimers() {} },
		audio
	);
	irq.timers = timers;
	irq.timersEnabled = timers.filter((timer) => timer.enable).length;
	irq.dma = Array.from({ length: 4 }, () => ({
		enable: false,
		doIrq: false,
		nextIRQ: 0
	}));
	irq.nextEvent = cycles;
	return { irq, io, cpu };
}

function timerState(overrides = {}) {
	return Object.assign(
		{
			reload: 0,
			oldReload: 0,
			prescaleBits: 0,
			countUp: false,
			doIrq: false,
			enable: false,
			lastEvent: 0,
			nextEvent: 0,
			overflowInterval: 1
		},
		overrides
	);
}

test("timer-triggered FIFO DMA reschedules audio and video after advancing the CPU clock", () => {
	const audio = {
		enabled: true,
		nextEvent: 12,
		enableChannelA: true,
		enableChannelB: false,
		soundTimerA: 0,
		soundTimerB: 0x4000,
		dmaA: -1,
		dmaB: -1
	};
	const timer = timerState({
		enable: true,
		countUp: false,
		nextEvent: 10,
		overflowInterval: 100,
		reload: 0,
		doIrq: false
	});
	const { irq, cpu } = timerHarness(
		10,
		[timer, timerState(), timerState(), timerState()],
		audio
	);
	const videoCycles = [];
	irq.video.updateTimers = () => videoCycles.push(cpu.cycles);
	irq.audio.updateTimers = function () {
		if (this.nextEvent <= cpu.cycles) {
			this.nextEvent = cpu.cycles + 5;
		}
	};
	irq.audio.sampleFifoA = () => {
		cpu.cycles += 5;
	};

	irq.updateTimers();

	assert.equal(cpu.cycles, 15);
	assert.deepEqual(videoCycles, [10, 15]);
	assert.equal(irq.audio.nextEvent, 20);
	assert.ok(irq.nextEvent >= cpu.cycles);
});

test("timer FIFO DMA stalls still deliver completion IRQs crossed by the stall", () => {
	const timer = timerState({
		enable: true,
		nextEvent: 100,
		overflowInterval: 1000
	});
	const { irq, cpu } = timerHarness(
		100,
		[timer, timerState(), timerState(), timerState()],
		{ enabled: true, enableChannelA: true, soundTimerA: 0, dmaA: 0 }
	);
	irq.audio.sampleFifoA = () => {
		cpu.cycles += 10;
	};
	Object.assign(irq.dma[0], { doIrq: true, nextIRQ: 105 });

	irq.updateTimers();

	assert.equal(cpu.cycles, 110);
	assert.equal(irq.dma[0].nextIRQ, 0);
	assert.equal(irq.interruptFlags & irq.MASK_DMA0, irq.MASK_DMA0);
});

test("one-shot DMA completion IRQ survives its channel being disabled", () => {
	const timers = [timerState(), timerState(), timerState(), timerState()];
	const { irq, cpu } = timerHarness(100, timers);
	Object.assign(irq.dma[0], {
		enable: false,
		doIrq: true,
		nextIRQ: 110
	});

	irq.pollNextEvent();
	assert.equal(irq.nextEvent, 110);
	cpu.cycles = 109;
	irq.updateTimers();
	assert.equal(irq.interruptFlags & irq.MASK_DMA0, 0);
	cpu.cycles = 110;
	irq.updateTimers();

	assert.equal(irq.interruptFlags & irq.MASK_DMA0, irq.MASK_DMA0);
	assert.equal(irq.dma[0].nextIRQ, 0);
});

test("DMA transfers stall the CPU for their bus transfer time", () => {
	const mmu = new MMU();
	const ram = new MemoryBlock(0x40000, 9);
	const io = { registers: new Uint16Array(0x200) };
	mmu.cpu = { cycles: 100 };
	mmu.core = { WARN() {} };
	mmu.memory = [];
	mmu.memory[mmu.REGION_WORKING_RAM] = ram;
	mmu.memory[mmu.REGION_IO] = io;
	mmu.waitstates = mmu.WAITSTATES;
	mmu.waitstatesSeq = mmu.WAITSTATES_SEQ;
	mmu.waitstates32 = mmu.WAITSTATES_32;
	mmu.waitstatesSeq32 = mmu.WAITSTATES_SEQ_32;
	mmu.DMA_REGISTER = [0, 0, 0, 0];
	const source = mmu.BASE_WORKING_RAM;
	const destination = source + 0x10;
	ram.store16(0, 0x1234);
	ram.store16(2, 0x5678);
	const dma = {
		enable: true,
		doIrq: true,
		repeat: false,
		width: 2,
		count: 2,
		nextCount: 2,
		nextSource: source,
		nextDest: destination,
		srcControl: 0,
		dstControl: 0,
		nextIRQ: 0
	};

	mmu.serviceDma(0, dma);

	assert.equal(ram.loadU16(0x10), 0x1234);
	assert.equal(ram.loadU16(0x12), 0x5678);
	assert.equal(mmu.cpu.cycles, 113);
	assert.equal(dma.nextIRQ, 113);
});

test("DMA word counts respect each channel's hardware width", () => {
	const irq = Object.create(IRQ.prototype);
	irq.dma = Array.from({ length: 4 }, () => ({ count: 0 }));

	irq.dmaSetWordCount(0, 0xffff);
	irq.dmaSetWordCount(1, 0x4001);
	irq.dmaSetWordCount(2, 0x4000);
	irq.dmaSetWordCount(3, 0xffff);
	assert.deepEqual(
		irq.dma.map((dma) => dma.count),
		[0x3fff, 1, 0x4000, 0xffff]
	);

	irq.dmaSetWordCount(0, 0);
	irq.dmaSetWordCount(3, 0);
	assert.equal(irq.dma[0].count, 0x4000);
	assert.equal(irq.dma[3].count, 0x10000);
});

test("Game Pak DRQ is writable only on DMA3", () => {
	const io = new IO();
	io.registers = new Uint16Array(0x200);
	const writes = [];
	io.cpu = {
		irq: {
			dmaWriteControl(number, control) {
				writes.push([number, control]);
			}
		}
	};

	const controls = [
		io.DMA0CNT_HI,
		io.DMA1CNT_HI,
		io.DMA2CNT_HI,
		io.DMA3CNT_HI
	];
	for (const control of controls) {
		io.store16(control, 0x8800);
	}

	assert.deepEqual(
		controls.map((control) => io.loadU16(control)),
		[0x8000, 0x8000, 0x8000, 0x8800]
	);
	assert.deepEqual(
		writes.map(([number]) => number),
		[0, 1, 2, 3]
	);
});

test("older save states normalize the DMA0-2 reserved DRQ bit", () => {
	const irq = Object.create(IRQ.prototype);
	irq.cpu = { cycles: 0 };
	irq.defrost({
		enable: false,
		halted: false,
		stopped: false,
		enabledIRQs: 0,
		interruptFlags: 0,
		dma: Array.from({ length: 4 }, () => ({ drq: true, latch: 0 })),
		timers: Array.from({ length: 4 }, () => ({ enable: false })),
		nextEvent: 0,
		springIRQ: false
	});
	assert.deepEqual(
		irq.dma.map((dma) => dma.drq),
		[false, false, false, true]
	);

	const io = new IO();
	io.cpu = { mmu: { adjustTimings() {} } };
	io.core = { STUB() {} };
	io.video = {
		DISPSTAT_MASK: 0xffff,
		writeDisplayStat() {},
		renderPath: new Proxy({}, { get: () => () => {} })
	};
	const registers = new Uint16Array(0x200);
	registers[io.DMA0CNT_HI >> 1] = 0x8800;
	registers[io.DMA1CNT_HI >> 1] = 0x8800;
	registers[io.DMA2CNT_HI >> 1] = 0x8800;
	registers[io.DMA3CNT_HI >> 1] = 0x8800;
	io.defrost({ registers: registers.buffer });
	assert.deepEqual(
		[
			io.DMA0CNT_HI,
			io.DMA1CNT_HI,
			io.DMA2CNT_HI,
			io.DMA3CNT_HI
		].map((offset) => io.loadU16(offset)),
		[0x8000, 0x8000, 0x8000, 0x8800]
	);
});

test("DMA3 Game Pak DRQ waits instead of using normal DMA timing events", () => {
	const mmu = new MMU();
	const calls = [];
	const dma = { enable: true, drq: true, timing: mmu.DMA_TIMING_NOW };
	const legacyDma0 = {
		enable: true,
		drq: true,
		timing: mmu.DMA_TIMING_HBLANK,
		busyUntil: 0
	};
	mmu.cpu = {
		cycles: 0,
		irq: { dma: [legacyDma0, {}, {}, dma] }
	};
	mmu.core = { video: { VERTICAL_PIXELS: 160 } };
	mmu.serviceDma = (...args) => calls.push(args);

	mmu.scheduleDma(3, dma);
	dma.timing = mmu.DMA_TIMING_HBLANK;
	mmu.runHblankDmas(1);
	assert.deepEqual(calls.map(([number]) => number), [0]);
	calls.length = 0;
	legacyDma0.timing = mmu.DMA_TIMING_NOW;
	dma.timing = mmu.DMA_TIMING_VBLANK;
	mmu.runVblankDmas(2);
	dma.timing = mmu.DMA_TIMING_CUSTOM;
	mmu.runDisplayStartDma(3, 2);

	assert.deepEqual(calls, []);
	assert.equal(dma.enable, true);
});

test("DMA address registers apply each channel's address mask", () => {
	const irq = Object.create(IRQ.prototype);
	irq.dma = Array.from({ length: 4 }, () => ({ source: 0, dest: 0 }));
	const sources = [0x08a12345, 0x18a12345, 0xf8a12345, 0xf8a12345];
	const destinations = [0x0aa12345, 0x0aa12345, 0x0aa12345, 0x0aa12345];

	for (let channel = 0; channel < 4; ++channel) {
		irq.dmaSetSourceAddress(channel, sources[channel]);
		irq.dmaSetDestAddress(channel, destinations[channel]);
	}

	assert.deepEqual(
		irq.dma.map((dma) => dma.source),
		[0x00a12344, 0x08a12344, 0x08a12344, 0x08a12344]
	);
	assert.deepEqual(
		irq.dma.map((dma) => dma.dest),
		[0x02a12344, 0x02a12344, 0x02a12344, 0x0aa12344]
	);
});

test("DMA bus latches survive state restores and default in older states", () => {
	const irq = Object.create(IRQ.prototype);
	Object.assign(irq, {
		enable: false,
		halted: false,
		stopped: false,
		enabledIRQs: 0,
		interruptFlags: 0,
		dma: Array.from({ length: 4 }, () => ({ latch: 0 })),
		timers: Array.from({ length: 4 }, () => ({ enable: false })),
		nextEvent: 0,
		springIRQ: false,
		pendingTimedIRQs: [],
		pendingHLEBIOSCalls: []
	});
	irq.dma[0].latch = 0xfeedface;
	const snapshot = irq.freeze(true);
	const restored = Object.create(IRQ.prototype);
	restored.cpu = { cycles: 0 };
	restored.defrost(snapshot);
	assert.equal(restored.dma[0].latch, 0xfeedface);

	delete snapshot.dma[0].latch;
	restored.defrost(snapshot);
	assert.equal(restored.dma[0].latch, 0);
});

test("DMA reads below EWRAM from its retained channel bus latch", () => {
	const mmu = new MMU();
	const ram = new MemoryBlock(0x40000, 9);
	const io = { registers: new Uint16Array(0x200) };
	mmu.cpu = { cycles: 0 };
	mmu.core = { WARN() {} };
	mmu.memory = [];
	mmu.memory[mmu.REGION_BIOS] = {
		load32() { assert.fail("DMA must not read from BIOS space"); },
		loadU16() { assert.fail("DMA must not read from BIOS space"); }
	};
	mmu.memory[mmu.REGION_WORKING_RAM] = ram;
	mmu.memory[mmu.REGION_IO] = io;
	mmu.waitstates = mmu.WAITSTATES;
	mmu.waitstatesSeq = mmu.WAITSTATES_SEQ;
	mmu.waitstates32 = mmu.WAITSTATES_32;
	mmu.waitstatesSeq32 = mmu.WAITSTATES_SEQ_32;
	mmu.DMA_REGISTER = [0, 1, 2, 3];
	const dma = {
		enable: true,
		doIrq: false,
		repeat: false,
		timing: mmu.DMA_TIMING_NOW,
		width: 4,
		count: 1,
		nextCount: 1,
		nextSource: 0x100,
		nextDest: mmu.BASE_WORKING_RAM + 0x10,
		srcControl: mmu.DMA_INCREMENT,
		dstControl: mmu.DMA_INCREMENT,
		latch: 0xfeedface
	};

	mmu.serviceDma(0, dma);

	assert.equal(ram.load32(0x10), 0xfeedface | 0);
	assert.equal(dma.latch, 0xfeedface);
});

test("decrementing DMA invalidates every instruction cache page it writes", () => {
	const mmu = new MMU();
	const ram = new MemoryBlock(0x40000, 9);
	const io = { registers: new Uint16Array(0x200) };
	mmu.cpu = { cycles: 0 };
	mmu.core = { WARN() {} };
	mmu.memory = [];
	mmu.memory[mmu.REGION_WORKING_RAM] = ram;
	mmu.memory[mmu.REGION_IO] = io;
	mmu.waitstates = mmu.WAITSTATES;
	mmu.waitstatesSeq = mmu.WAITSTATES_SEQ;
	mmu.waitstates32 = mmu.WAITSTATES_32;
	mmu.waitstatesSeq32 = mmu.WAITSTATES_SEQ_32;
	mmu.DMA_REGISTER = [0, 1, 2, 3];
	ram.store32(0, 0x11223344);
	ram.store32(4, 0x55667788);
	ram.icache[1] = { invalid: false };
	ram.icache[2] = { invalid: false };

	mmu.serviceDma(3, {
		enable: true,
		doIrq: false,
		repeat: false,
		timing: mmu.DMA_TIMING_NOW,
		width: 4,
		count: 2,
		nextCount: 2,
		nextSource: mmu.BASE_WORKING_RAM,
		nextDest: mmu.BASE_WORKING_RAM + 0x800,
		srcControl: mmu.DMA_INCREMENT,
		dstControl: mmu.DMA_DECREMENT
	});

	assert.equal(ram.icache[2].invalid, true);
	assert.equal(ram.icache[1].invalid, true);
});

test("HBlank DMA uses the PPU trigger time when catching up missed scanlines", () => {
	const mmu = new MMU();
	const ram = new MemoryBlock(0x40000, 9);
	const io = { registers: new Uint16Array(0x200) };
	mmu.cpu = {
		cycles: 3000,
		irq: {
			dma: [{
				enable: true,
				doIrq: true,
				repeat: true,
				timing: mmu.DMA_TIMING_HBLANK,
				width: 2,
				count: 1,
				nextCount: 1,
				nextSource: mmu.BASE_WORKING_RAM,
				nextDest: mmu.BASE_WORKING_RAM + 0x100,
				srcControl: mmu.DMA_INCREMENT,
				dstControl: mmu.DMA_INCREMENT,
				busyUntil: 0
			}]
		}
	};
	mmu.core = { WARN() {} };
	mmu.memory = [];
	mmu.memory[mmu.REGION_WORKING_RAM] = ram;
	mmu.memory[mmu.REGION_IO] = io;
	mmu.waitstates = mmu.WAITSTATES;
	mmu.waitstatesSeq = mmu.WAITSTATES_SEQ;
	mmu.waitstates32 = mmu.WAITSTATES_32;
	mmu.waitstatesSeq32 = mmu.WAITSTATES_SEQ_32;
	mmu.DMA_REGISTER = [0, 1, 2, 3];
	ram.store16(0, 0x1234);
	ram.store16(2, 0x5678);

	mmu.runHblankDmas(1006);
	mmu.runHblankDmas(2238);

	assert.equal(ram.loadU16(0x100), 0x1234);
	assert.equal(ram.loadU16(0x102), 0x5678);
	assert.ok(mmu.cpu.irq.dma[0].busyUntil < 3000);
	assert.equal(mmu.cpu.cycles, 3000);
	ram.store16(4, 0x9abc);
	mmu.cpu.cycles = 3474;
	mmu.runHblankDmas(3470);
	assert.equal(ram.loadU16(0x104), 0x9abc);
	assert.equal(mmu.cpu.irq.dma[0].nextIRQ, 3479);
	assert.equal(mmu.cpu.cycles, 3479);
});

test("VBlank DMA uses the PPU trigger time when catching up missed frames", () => {
	const mmu = new MMU();
	const ram = new MemoryBlock(0x40000, 9);
	const io = { registers: new Uint16Array(0x200) };
	mmu.cpu = {
		cycles: 500000,
		irq: {
			dma: [{
				enable: true,
				doIrq: true,
				repeat: true,
				timing: mmu.DMA_TIMING_VBLANK,
				width: 2,
				count: 1,
				nextCount: 1,
				nextSource: mmu.BASE_WORKING_RAM,
				nextDest: mmu.BASE_WORKING_RAM + 0x100,
				srcControl: mmu.DMA_INCREMENT,
				dstControl: mmu.DMA_INCREMENT,
				busyUntil: 0
			}]
		}
	};
	mmu.core = { WARN() {} };
	mmu.memory = [];
	mmu.memory[mmu.REGION_WORKING_RAM] = ram;
	mmu.memory[mmu.REGION_IO] = io;
	mmu.waitstates = mmu.WAITSTATES;
	mmu.waitstatesSeq = mmu.WAITSTATES_SEQ;
	mmu.waitstates32 = mmu.WAITSTATES_32;
	mmu.waitstatesSeq32 = mmu.WAITSTATES_SEQ_32;
	mmu.DMA_REGISTER = [0, 1, 2, 3];
	ram.store16(0, 0x1234);
	ram.store16(2, 0x5678);

	mmu.runVblankDmas(197120);
	mmu.runVblankDmas(478016);

	assert.equal(ram.loadU16(0x100), 0x1234);
	assert.equal(ram.loadU16(0x102), 0x5678);
	assert.ok(mmu.cpu.irq.dma[0].busyUntil < 500000);
	assert.equal(mmu.cpu.cycles, 500000);
});

test("DMA3 display capture repeats from VCOUNT 2 through 161 then disables", () => {
	const mmu = new MMU();
	const ram = new MemoryBlock(0x40000, 9);
	const vram = new MemoryBlock(0x18000, 8);
	const io = { registers: new Uint16Array(mmu.SIZE_IO >> 1) };
	const video = { VERTICAL_PIXELS: 160, vcount: 2 };
	const dma = {
		enable: true,
		doIrq: false,
		repeat: true,
		timing: mmu.DMA_TIMING_CUSTOM,
		width: 2,
		count: 2,
		nextCount: 2,
		nextSource: mmu.BASE_WORKING_RAM,
		nextDest: mmu.BASE_VRAM,
		srcControl: mmu.DMA_INCREMENT,
		dstControl: mmu.DMA_INCREMENT,
		busyUntil: 0
	};
	mmu.cpu = { cycles: 1000, irq: { dma: [null, null, null, dma] } };
	mmu.core = {
		video,
		WARN(message) { assert.fail(message); }
	};
	mmu.memory = [];
	mmu.memory[mmu.REGION_WORKING_RAM] = ram;
	mmu.memory[mmu.REGION_VRAM] = vram;
	mmu.memory[mmu.REGION_IO] = io;
	mmu.waitstates = mmu.WAITSTATES;
	mmu.waitstatesSeq = mmu.WAITSTATES_SEQ;
	mmu.waitstates32 = mmu.WAITSTATES_32;
	mmu.waitstatesSeq32 = mmu.WAITSTATES_SEQ_32;
	mmu.DMA_REGISTER = [0, 1, 2, 0xde >> 1];
	io.registers[0xde >> 1] = 0x8000;
	ram.store16(0, 0x1234);
	ram.store16(2, 0x5678);

	mmu.runDisplayStartDma(1000, 1);
	assert.equal(vram.loadU16(0), 0, "capture stays idle before VCOUNT 2");
	mmu.runDisplayStartDma(1000, 2);
	assert.equal(vram.loadU16(0), 0x1234);
	assert.equal(vram.loadU16(2), 0x5678);
	assert.equal(dma.enable, true);
	assert.equal(dma.nextSource, mmu.BASE_WORKING_RAM + 4);
	assert.equal(dma.nextDest, mmu.BASE_VRAM + 4);

	ram.store16(4, 0x9abc);
	ram.store16(6, 0xdef0);
	video.vcount = 3;
	mmu.runDisplayStartDma(dma.busyUntil + 1, 3);
	assert.equal(vram.loadU16(4), 0x9abc);
	assert.equal(vram.loadU16(6), 0xdef0);
	assert.equal(dma.enable, true);

	ram.store16(8, 0x1357);
	ram.store16(10, 0x2468);
	video.vcount = 161;
	mmu.runDisplayStartDma(dma.busyUntil + 1, 161);
	assert.equal(vram.loadU16(8), 0x1357);
	assert.equal(vram.loadU16(10), 0x2468);
	assert.equal(dma.enable, false);
	assert.equal(io.registers[0xde >> 1] & 0x8000, 0);

	ram.store16(12, 0xffff);
	video.vcount = 162;
	mmu.runDisplayStartDma(dma.busyUntil + 1, 162);
	assert.equal(vram.loadU16(12), 0, "capture stops after VCOUNT 161");
});

test("RAM-to-VRAM DMA preserves little-endian transfer values", () => {
	const mmu = new MMU();
	const ram = new MemoryBlock(0x40000, 9);
	const vram = new MemoryBlock(0x18000, 8);
	const io = { registers: new Uint16Array(4) };
	mmu.cpu = { cycles: 0 };
	mmu.core = { WARN() {} };
	mmu.memory = [];
	mmu.memory[mmu.REGION_WORKING_RAM] = ram;
	mmu.memory[mmu.REGION_VRAM] = vram;
	mmu.memory[mmu.REGION_IO] = io;
	mmu.waitstates = mmu.WAITSTATES;
	mmu.waitstatesSeq = mmu.WAITSTATES_SEQ;
	mmu.waitstates32 = mmu.WAITSTATES_32;
	mmu.waitstatesSeq32 = mmu.WAITSTATES_SEQ_32;
	mmu.DMA_REGISTER = [0, 1, 2, 3];
	const value = 0x11223344;
	ram.store32(0, value);

	mmu.serviceDma(0, {
		enable: true,
		doIrq: false,
		repeat: false,
		timing: mmu.DMA_TIMING_NOW,
		width: 4,
		count: 1,
		nextCount: 1,
		nextSource: mmu.BASE_WORKING_RAM,
		nextDest: mmu.BASE_VRAM,
		srcControl: mmu.DMA_INCREMENT,
		dstControl: mmu.DMA_INCREMENT
	});

	assert.equal(vram.load32(0), value);
});

test("DMA switches memory mappings when an address crosses a 16 MiB region", () => {
	const mmu = new MMU();
	const ewram = new MemoryBlock(0x40000, 9);
	const iwram = new MemoryBlock(0x8000, 7);
	const io = { registers: new Uint16Array(0x200) };
	mmu.cpu = { cycles: 0 };
	mmu.core = { WARN() {} };
	mmu.memory = [];
	mmu.memory[mmu.REGION_WORKING_RAM] = ewram;
	mmu.memory[mmu.REGION_WORKING_IRAM] = iwram;
	mmu.memory[mmu.REGION_IO] = io;
	mmu.waitstates = mmu.WAITSTATES;
	mmu.waitstatesSeq = mmu.WAITSTATES_SEQ;
	mmu.waitstates32 = mmu.WAITSTATES_32;
	mmu.waitstatesSeq32 = mmu.WAITSTATES_SEQ_32;
	mmu.DMA_REGISTER = [0, 1, 2, 3];
	ewram.store32(0x3fffc, 0x11223344);
	ewram.store32(0, 0xaabbccdd);
	iwram.store32(0, 0x55667788);

	const sourceDma = {
		enable: true,
		doIrq: false,
		repeat: false,
		timing: mmu.DMA_TIMING_NOW,
		width: 4,
		count: 2,
		nextCount: 2,
		nextSource: mmu.BASE_WORKING_RAM + 0x00fffffc,
		nextDest: mmu.BASE_WORKING_RAM + 0x100,
		srcControl: mmu.DMA_INCREMENT,
		dstControl: mmu.DMA_INCREMENT
	};
	mmu.serviceDma(0, sourceDma);

	assert.equal(ewram.load32(0x100), 0x11223344);
	assert.equal(ewram.load32(0x104), 0x55667788);
	assert.equal(iwram.load32(0), 0x55667788);
	assert.equal(sourceDma.nextSource, mmu.BASE_WORKING_IRAM + 4);

	ewram.store32(0x200, 0x10203040);
	ewram.store32(0x204, 0x50607080);
	mmu.serviceDma(0, {
		enable: true,
		doIrq: false,
		repeat: false,
		timing: mmu.DMA_TIMING_NOW,
		width: 4,
		count: 2,
		nextCount: 2,
		nextSource: mmu.BASE_WORKING_RAM + 0x200,
		nextDest: mmu.BASE_WORKING_RAM + 0x00fffffc,
		srcControl: mmu.DMA_INCREMENT,
		dstControl: mmu.DMA_INCREMENT
	});
	assert.equal(ewram.load32(0x3fffc), 0x10203040);
	assert.equal(iwram.load32(0), 0x50607080);
});

test("repeating DMA retains the full address after its last transfer crosses a region", () => {
	const mmu = new MMU();
	const ewram = new MemoryBlock(0x40000, 9);
	const iwram = new MemoryBlock(0x8000, 7);
	const io = { registers: new Uint16Array(0x200) };
	mmu.cpu = { cycles: 0 };
	mmu.core = { WARN() {} };
	mmu.memory = [];
	mmu.memory[mmu.REGION_WORKING_RAM] = ewram;
	mmu.memory[mmu.REGION_WORKING_IRAM] = iwram;
	mmu.memory[mmu.REGION_IO] = io;
	mmu.waitstates = mmu.WAITSTATES;
	mmu.waitstatesSeq = mmu.WAITSTATES_SEQ;
	mmu.waitstates32 = mmu.WAITSTATES_32;
	mmu.waitstatesSeq32 = mmu.WAITSTATES_SEQ_32;
	mmu.DMA_REGISTER = [0, 1, 2, 3];
	iwram.store32(0x7ffc, 0x89abcdef);
	const dma = {
		enable: true,
		doIrq: false,
		repeat: true,
		timing: mmu.DMA_TIMING_HBLANK,
		width: 4,
		count: 1,
		nextCount: 1,
		nextSource: mmu.BASE_WORKING_IRAM + 0x00fffffc,
		nextDest: mmu.BASE_WORKING_RAM + 0x100,
		srcControl: mmu.DMA_INCREMENT,
		dstControl: mmu.DMA_INCREMENT
	};

	mmu.serviceDma(0, dma);

	assert.equal(ewram.load32(0x100), 0x89abcdef | 0);
	assert.equal(dma.nextSource, mmu.BASE_IO);
});

test("DMA reads outside a short cartridge image through ROM open-bus behavior", () => {
	const mmu = new MMU();
	const io = {
		DMA0CNT_HI: 0xba,
		DMA1CNT_HI: 0xc6,
		DMA2CNT_HI: 0xd2,
		DMA3CNT_HI: 0xde
	};
	mmu.core = { io, WARN() {} };
	mmu.cpu = { cycles: 0 };
	mmu.clear();
	mmu.memory[mmu.REGION_IO] = { registers: new Uint16Array(0x200) };
	mmu.DMA_REGISTER = [0, 1, 2, 3];
	const rom = new ArrayBuffer(0xc0);
	new DataView(rom).setUint8(0xb2, 0x96);
	assert.ok(mmu.loadRom(rom, false));

	mmu.serviceDma(3, {
		enable: true,
		doIrq: false,
		repeat: false,
		timing: mmu.DMA_TIMING_NOW,
		width: 4,
		count: 1,
		nextCount: 1,
		nextSource: mmu.BASE_CART0 + 0x100,
		nextDest: mmu.BASE_WORKING_RAM + 0x10,
		srcControl: mmu.DMA_INCREMENT,
		dstControl: mmu.DMA_INCREMENT
	});

	assert.equal(
		mmu.memory[mmu.REGION_WORKING_RAM].load32(0x10),
		0x00810080
	);
});

test("immediate DMA ignores repeat and completes without recursive rescheduling", () => {
	const mmu = new MMU();
	const ram = new MemoryBlock(0x40000, 9);
	const io = { registers: new Uint16Array(4) };
	mmu.memory = [];
	mmu.memory[mmu.REGION_WORKING_RAM] = ram;
	mmu.memory[mmu.REGION_IO] = io;
	mmu.DMA_REGISTER = [0, 1, 2, 3];
	mmu.waitstates = mmu.WAITSTATES;
	mmu.waitstatesSeq = mmu.WAITSTATES_SEQ;
	mmu.waitstates32 = mmu.WAITSTATES_32;
	mmu.waitstatesSeq32 = mmu.WAITSTATES_SEQ_32;
	mmu.cpu = { cycles: 0 };
	mmu.core = { WARN() {} };
	ram.store32(0, 0x12345678);
	const dma = {
		enable: true,
		doIrq: false,
		repeat: true,
		timing: mmu.DMA_TIMING_NOW,
		width: 4,
		count: 1,
		nextCount: 1,
		nextSource: mmu.BASE_WORKING_RAM,
		nextDest: mmu.BASE_WORKING_RAM + 4,
		srcControl: mmu.DMA_INCREMENT,
		dstControl: mmu.DMA_INCREMENT
	};
	io.registers[0] = 0xffff;

	assert.doesNotThrow(() => mmu.serviceDma(0, dma));
	assert.equal(ram.load32(4), 0x12345678);
	assert.equal(dma.enable, false);
	assert.equal(io.registers[0] & 0x8000, 0);
});

test("idle count-up timers do not overflow on unrelated hardware events", () => {
	const timers = [
		timerState(),
		timerState({ enable: true, countUp: true, reload: 0xfffe, doIrq: true }),
		timerState(),
		timerState()
	];
	const { irq, io } = timerHarness(100, timers);
	io.registers[io.TM0CNT_LO / 2 + 2] = 0xfffd;

	irq.updateTimers();

	assert.equal(io.registers[io.TM0CNT_LO / 2 + 2], 0xfffd);
	assert.equal(irq.interruptFlags & irq.MASK_TIMER1, 0);
});

test("timers catch up overflows that occur during a FIFO DMA stall", () => {
	const timers = [
		timerState({ enable: true, nextEvent: 100, overflowInterval: 1000 }),
		timerState({ enable: true, nextEvent: 105, overflowInterval: 1000 }),
		timerState(),
		timerState()
	];
	const { irq, cpu } = timerHarness(100, timers, {
		enabled: true,
		enableChannelA: true,
		soundTimerA: 0,
		dmaA: 0
	});
	irq.audio.sampleFifoA = () => {
		cpu.cycles += 10;
	};

	irq.updateTimers();

	assert.equal(timers[0].lastEvent, 100);
	assert.equal(timers[1].lastEvent, 105);
	assert.equal(cpu.cycles, 110);
});

test("timer mode changes preserve the live counter and reschedule safely", () => {
	const timers = [
		timerState(),
		timerState({ enable: true, countUp: true, reload: 0xfffe }),
		timerState(),
		timerState()
	];
	const { irq, io, cpu } = timerHarness(100, timers);
	const timer1Register = (io.TM0CNT_LO + 4) >> 1;
	io.registers[timer1Register] = 0xfffd;

	irq.timerWriteControl(1, 0x0080);
	assert.equal(timers[1].countUp, false);
	assert.equal(timers[1].nextEvent, 103);
	assert.equal(io.registers[timer1Register], 0xfffd);

	cpu.cycles = 102;
	irq.updateTimers();
	assert.equal(io.registers[timer1Register], 0xfffd);
	cpu.cycles = 103;
	irq.updateTimers();
	assert.equal(io.registers[timer1Register], 0xfffe);
	assert.equal(timers[1].nextEvent, 105);

	cpu.cycles = 104;
	irq.timerWriteControl(1, 0x0084);
	assert.equal(timers[1].countUp, true);
	assert.equal(timers[1].nextEvent, 0);
	assert.equal(io.registers[timer1Register], 0xffff);
});

test("timer reload writes set the period used by the next overflow", () => {
	const timers = [
		timerState({
			enable: true,
			reload: 0xfffe,
			oldReload: 0xfffe,
			lastEvent: 100,
			nextEvent: 102,
			overflowInterval: 2
		}),
		timerState(),
		timerState(),
		timerState()
	];
	const { irq, io } = timerHarness(102, timers);
	const timer0Register = io.TM0CNT_LO >> 1;

	irq.timerSetReload(0, 0xfffc);
	irq.updateTimers();

	assert.equal(io.registers[timer0Register], 0xfffc);
	assert.equal(timers[0].nextEvent, 106);
});

test("timer reads apply the prescaler only to elapsed cycles", () => {
	const timers = [
		timerState(),
		timerState({
			enable: true,
			reload: 0x1000,
			oldReload: 0x1000,
			prescaleBits: 6,
			lastEvent: 100,
			nextEvent: 1000,
			overflowInterval: 0x3c0000
		}),
		timerState(),
		timerState()
	];
	const { irq } = timerHarness(164, timers);

	assert.equal(irq.timerRead(1), 0x1001);
});

test("short-period timers process every overflow and cascade pulse", () => {
	let directSoundSamples = 0;
	const timers = [
		timerState({
			enable: true,
			reload: 0xfffe,
			doIrq: true,
			lastEvent: 100,
			nextEvent: 100,
			overflowInterval: 1
		}),
		timerState({ enable: true, countUp: true, reload: 0xffff, doIrq: true }),
		timerState({ enable: true, countUp: true, reload: 0xffff, doIrq: true }),
		timerState({ enable: true, countUp: true, reload: 0xffff, doIrq: true })
	];
	const { irq, io } = timerHarness(104, timers, {
		enabled: true,
		enableChannelA: true,
		enableChannelB: false,
		soundTimerA: 0,
		sampleFifoA() { ++directSoundSamples; }
	});
	io.registers[io.TM0CNT_LO / 2 + 2] = 0xffff;
	io.registers[io.TM0CNT_LO / 2 + 4] = 0xffff;
	io.registers[io.TM0CNT_LO / 2 + 6] = 0xffff;
	const raised = [];
	irq.raiseIRQ = (type) => raised.push(type);

	irq.updateTimers();

	assert.equal(directSoundSamples, 5);
	assert.equal(timers[0].nextEvent, 105);
	assert.equal(timers[0].lastEvent, 104);
	assert.equal(raised.filter((type) => type === irq.IRQ_TIMER0).length, 5);
	assert.equal(raised.filter((type) => type === irq.IRQ_TIMER1).length, 5);
	assert.equal(raised.filter((type) => type === irq.IRQ_TIMER2).length, 5);
	assert.equal(raised.filter((type) => type === irq.IRQ_TIMER3).length, 5);
	assert.equal(io.registers[io.TM0CNT_LO / 2 + 2], 0xffff);
	assert.equal(io.registers[io.TM0CNT_LO / 2 + 4], 0xffff);
	assert.equal(io.registers[io.TM0CNT_LO / 2 + 6], 0xffff);
});

test("SOUNDCNT_X power-off clears PSG state and sound volume registers", () => {
	const io = new IO();
	io.registers = new Uint16Array(0x200);
	for (let offset = io.SOUND1CNT_LO; offset <= io.SOUNDCNT_LO; offset += 2) {
		io.registers[offset >> 1] = 0xffff;
	}
	io.registers[io.SOUNDCNT_HI >> 1] = 0xa90e;
	const core = {
		io,
		irq: { pollNextEvent() {} }
	};
	const audio = Object.create(Audio.prototype);
	const squareChannel = () => ({
		playing: true,
		sample: 0.5,
		duty: 0.5,
		increment: 1 / 16,
		step: 10,
		initialVolume: 0.5,
		volume: 0.5,
		frequency: 500,
		interval: 100,
		sweepSteps: 2,
		sweepIncrement: -1,
		sweepInterval: 20,
		doSweep: true,
		nextSweep: 30,
		raise: 40,
		lower: 50,
		nextStep: 60,
		timed: true,
		length: 70,
		end: 80
	});
	Object.assign(audio, {
		core,
		cpu: { cycles: 1000 },
		cpuFrequency: 0x1000000,
		enabled: true,
		nextEvent: 1200,
		nextSample: 1300,
		context: null,
		squareChannels: [squareChannel(), squareChannel()],
		channel3Write: true,
		playingChannel3: true,
		channel3Sample: 1,
		channel4: {
			sample: 1,
			lfsr: 1,
			width: 7,
			interval: 12,
			increment: 1 / 16,
			step: 8,
			initialVolume: 1,
			volume: 1,
			nextStep: 10,
			timed: true,
			length: 20,
			end: 30,
			next: 40
		},
		playingChannel4: true,
		masterVolumeLeft: 7,
		masterVolumeRight: 7,
		enabledLeft: 0xf,
		enabledRight: 0xf,
		fifoA: [1, 2],
		fifoB: [3, 4]
	});
	io.audio = audio;
	io.core = core;

	io.store16(io.SOUNDCNT_X, 0);

	for (let offset = io.SOUND1CNT_LO; offset <= io.SOUNDCNT_LO; offset += 2) {
		assert.equal(io.registers[offset >> 1], 0);
	}
	assert.equal(io.registers[io.SOUNDCNT_HI >> 1], 0xa900);
	assert.equal(io.registers[io.SOUNDCNT_X >> 1], 0);
	assert.ok(audio.squareChannels.every((channel) => !channel.playing));
	assert.equal(audio.playingChannel3, false);
	assert.equal(audio.channel3Write, false);
	assert.equal(audio.playingChannel4, false);
	assert.equal(audio.masterVolumeLeft, 0);
	assert.equal(audio.masterVolumeRight, 0);
	assert.deepEqual(audio.fifoA, [1, 2]);
	assert.deepEqual(audio.fifoB, [3, 4]);
});

test("SOUNDBIAS writes reach audio and select the documented sample rate", () => {
	const io = new IO();
	const writes = [];
	io.audio = {
		writeSoundBias(value) { writes.push(value); }
	};
	io.core = {
		STUB(message) { throw new Error(message); }
	};
	io.registers = new Uint16Array(0x200);
	io.store16(io.SOUNDBIAS, 0xffff);
	assert.deepEqual(writes, [0xc3fe]);
	assert.equal(io.loadU16(io.SOUNDBIAS), 0xc3fe);

	io.registers[io.SOUNDBIAS >> 1] = 0x0200;
	io.store8(io.SOUNDBIAS | 1, 0xc0);
	io.store8(io.SOUNDBIAS, 0x45);
	assert.deepEqual(writes, [0xc3fe, 0xc000, 0xc044]);
	assert.equal(io.loadU16(io.SOUNDBIAS), 0xc044);

	const audio = Object.create(Audio.prototype);
	const polls = [];
	Object.assign(audio, {
		cpuFrequency: 0x1000000,
		cpu: { cycles: 1024 },
		enabled: true,
		nextEvent: Infinity,
		nextSample: 1536,
		sampleInterval: 512,
		sampleRate: 32768,
		context: { sampleRate: 48000 },
		core: { irq: { pollNextEvent() { polls.push(true); } } },
		updateCount: 0,
		updateTimers() { ++this.updateCount; }
	});
	audio.writeSoundBias(0xc000);
	assert.equal(audio.soundBias, 0xc000);
	assert.equal(audio.sampleInterval, 64);
	assert.equal(audio.sampleRate, 262144);
	assert.equal(audio.resampleRatio, 262144 / 48000);
	assert.equal(audio.nextSample, 1088);
	assert.equal(audio.updateCount, 2);
	assert.equal(polls.length, 1);
});

test("repeated SOUNDCNT_X enable writes preserve the sample clock", () => {
	const audio = Object.create(Audio.prototype);
	Object.assign(audio, {
		cpu: { cycles: 1024 },
		enabled: true,
		nextEvent: Infinity,
		nextSample: 512,
		sampleInterval: 512,
		sampleMask: 0xff,
		samplePointer: 0,
		buffers: null,
		core: { irq: { pollNextEvent() {} } }
	});

	audio.writeEnable(0x80);

	assert.equal(audio.samplePointer, 2);
	assert.equal(audio.nextSample, 1536);
});

test("disabling SOUNDCNT_X finishes due samples before stopping audio", () => {
	const audio = Object.create(Audio.prototype);
	Object.assign(audio, {
		cpu: { cycles: 1024 },
		enabled: true,
		nextEvent: Infinity,
		nextSample: 512,
		sampleInterval: 512,
		sampleMask: 0xff,
		samplePointer: 0,
		buffers: null,
		core: { io: null, irq: { pollNextEvent() {} } },
		resetPSGChannels() {}
	});

	audio.writeEnable(0);

	assert.equal(audio.samplePointer, 2);
	assert.equal(audio.nextSample, 1024);
	assert.equal(audio.enabled, false);
});

test("byte writes to window and green-swap registers use their 16-bit masks", () => {
	const greenSwap = [];
	const windowWrites = [];
	const io = Object.create(IO.prototype);
	Object.assign(io, {
		GREENSWP: 0x002,
		WININ: 0x048,
		WINOUT: 0x04a,
		registers: new Uint16Array(0x200),
		video: {
			renderPath: {
				writeGreenSwap(value) { greenSwap.push(value); },
				writeWinIn(value) { windowWrites.push(["in", value]); },
				writeWinOut(value) { windowWrites.push(["out", value]); }
			}
		},
		core: { STUB(message) { throw new Error(message); } }
	});

	io.registers[io.WININ >> 1] = 0xffff;
	io.registers[io.WINOUT >> 1] = 0xffff;
	io.store8(io.WININ, 0xff);
	io.store8(io.WINOUT | 1, 0xff);
	io.store8(io.GREENSWP | 1, 0xff);
	io.store8(io.GREENSWP, 1);

	assert.deepEqual(windowWrites, [["in", 0x3f3f], ["out", 0x3f3f]]);
	assert.deepEqual(greenSwap, [0, 1]);
	assert.equal(io.loadU16(io.WININ), 0x3f3f);
	assert.equal(io.loadU16(io.WINOUT), 0x3f3f);
	assert.equal(io.loadU16(io.GREENSWP), 1);
});

test("implemented MMIO byte writes do not produce false unimplemented diagnostics", () => {
	const writes = [];
	const stubs = [];
	const io = Object.create(IO.prototype);
	Object.assign(io, {
		DISPCNT: 0x000,
		registers: new Uint16Array(0x200),
		video: {
			renderPath: {
				writeDisplayControl(value) { writes.push(value); }
			}
		},
		core: { STUB(message) { stubs.push(message); } }
	});

	io.store8(io.DISPCNT | 1, 0x08);

	assert.deepEqual(writes, [0x0800]);
	assert.equal(io.loadU16(io.DISPCNT), 0x0800);
	assert.deepEqual(stubs, []);

	io.store8(0x1f0, 0x12);
	assert.deepEqual(stubs, ["Unimplemented I/O register write: 1f0"]);
});

test("audio save-state restore follows the restored SOUNDBIAS register", () => {
	const audio = Object.create(Audio.prototype);
	Object.assign(audio, {
		cpuFrequency: 0x1000000,
		context: { sampleRate: 48000 }
	});
	audio.defrost({ nextSample: 4096, soundBias: 0x4000 }, 0xc000);

	assert.equal(audio.nextSample, 4096);
	assert.equal(audio.soundBias, 0xc000);
	assert.equal(audio.sampleRate, 262144);
	assert.equal(audio.sampleInterval, 64);
	assert.equal(audio.resampleRatio, 262144 / 48000);

	audio.defrost({ nextSample: 8192, soundBias: 0x4000 });
	assert.equal(audio.soundBias, 0x4000);
	assert.equal(audio.sampleRate, 65536);
});

test("audio save states preserve Direct Sound FIFO data and partial-write slots", () => {
	const audio = Object.create(Audio.prototype);
	Object.assign(audio, {
		cpuFrequency: 0x1000000,
		context: null,
		nextSample: 4096,
		soundBias: 0x200,
		fifoA: [0.25, -0.5],
		fifoB: [0.75],
		fifoASample: 0.125,
		fifoBSample: -0.25,
		fifoAInternal: [0.5, 0.625],
		fifoBInternal: [-0.75],
		fifoAWriteBuffer: [1, 2, 3, 4, 5, 6, 7, 0xaabbccdd],
		fifoBWriteBuffer: [8, 9, 10, 11, 12, 13, 14, 0x11223344],
		fifoAWriteIndex: 7,
		fifoBWriteIndex: 6
	});

	const frost = audio.freeze();
	audio.fifoA = [];
	audio.fifoBWriteBuffer[7] = 0;
	audio.defrost(frost);

	assert.deepEqual(Array.from(audio.fifoA), [0.25, -0.5]);
	assert.deepEqual(Array.from(audio.fifoB), [0.75]);
	assert.equal(audio.fifoASample, 0.125);
	assert.equal(audio.fifoBSample, -0.25);
	assert.deepEqual(Array.from(audio.fifoAInternal), [0.5, 0.625]);
	assert.deepEqual(Array.from(audio.fifoBInternal), [-0.75]);
	assert.equal(audio.fifoAWriteBuffer[7], 0xaabbccdd);
	assert.equal(audio.fifoBWriteBuffer[7], 0x11223344);
	assert.equal(audio.fifoAWriteIndex, 7);
	assert.equal(audio.fifoBWriteIndex, 6);

	audio.appendToFifoA(0x08, 0, 1);
	assert.equal(audio.fifoAWriteBuffer[7], 0xaabbcc08);
	assert.equal(audio.fifoAWriteIndex, 0);
});

test("legacy audio save states initialize missing FIFO state safely", () => {
	const audio = Object.create(Audio.prototype);
	Object.assign(audio, { cpuFrequency: 0x1000000, context: null });
	audio.defrost({ nextSample: 2048 });

	assert.deepEqual(Array.from(audio.fifoA), []);
	assert.deepEqual(Array.from(audio.fifoB), []);
	assert.deepEqual(Array.from(audio.fifoAInternal), []);
	assert.deepEqual(Array.from(audio.fifoBInternal), []);
	assert.equal(audio.fifoAWriteBuffer.length, 8);
	assert.ok(audio.fifoAWriteBuffer.every((word) => word === 0));
	assert.equal(audio.fifoAWriteIndex, 0);
	assert.equal(audio.fifoBWriteIndex, 0);
});

test("CPU polls timers only when the next event has arrived", () => {
	const cpu = new CPU();
	let timerPolls = 0;
	cpu.mmu = {
		wait32() {},
		waitPrefetch32() {},
		wait() {},
		waitPrefetch() {}
	};
	cpu.irq = {
		clear() {},
		nextEvent: 10,
		updateTimers() {
			timerPolls++;
		}
	};
	cpu.resetCPU(0);
	cpu.cycles = 8;
	cpu.loadInstruction = () => {
		const instruction = () => {
			cpu.cycles++;
		};
		instruction.writesPC = false;
		instruction.next = null;
		return instruction;
	};

	cpu.step();
	assert.equal(cpu.cycles, 9);
	assert.equal(timerPolls, 0);
	cpu.step();
	assert.equal(cpu.cycles, 10);
	assert.equal(timerPolls, 1);
});

test("unsupported ARM and Thumb opcodes enter the undefined-instruction vector", () => {
	function makeCpu(armOpcode) {
		const prefetches = [];
		const page = {
			arm: new Array(1024),
			thumb: new Array(2048),
			invalid: false
		};
		const cpu = new CPU();
		cpu.mmu = {
			BASE_OFFSET: 24,
			OFFSET_MASK: 0x00ffffff,
			memory: [{ PAGE_MASK: 0x0fff }],
			addressToPage(region, address) { return address >> 12; },
			accessPage() { return page; },
			load32(address) { return address === 0 ? armOpcode : 0xe1a00000; },
			load16(address) { return address === 0 ? 0xde00 : 0x46c0; },
			wait32() {},
			wait() {},
			waitPrefetch32(address) { prefetches.push([4, address]); },
			waitPrefetch(address) { prefetches.push([2, address]); },
		};
		cpu.irq = { clear() {}, testIRQ() {}, updateTimers() {} };
		cpu.resetCPU(0);
		return { cpu, prefetches };
	}

	{
		const { cpu, prefetches } = makeCpu(0xee000010);
		const originalCpsr = cpu.packCPSR();

		assert.doesNotThrow(() => cpu.step());
		assert.equal(cpu.mode, cpu.MODE_UNDEFINED);
		assert.equal(cpu.execMode, cpu.MODE_ARM);
		assert.equal(cpu.spsr, originalCpsr);
		assert.equal(cpu.gprs[cpu.LR], 4);
		assert.equal(cpu.gprs[cpu.PC], cpu.BASE_UNDEF + cpu.WORD_SIZE_ARM);
		assert.deepEqual(prefetches, [[4, cpu.BASE_UNDEF + cpu.WORD_SIZE_ARM]]);
	}

	{
		const { cpu, prefetches } = makeCpu(0);
		cpu.switchExecMode(cpu.MODE_THUMB);
		cpu.gprs[cpu.PC] = 2;
		const originalCpsr = cpu.packCPSR();

		assert.doesNotThrow(() => cpu.step());
		assert.equal(cpu.mode, cpu.MODE_UNDEFINED);
		assert.equal(cpu.execMode, cpu.MODE_ARM);
		assert.equal(cpu.spsr, originalCpsr);
		assert.equal(cpu.gprs[cpu.LR], 2);
		assert.equal(cpu.gprs[cpu.PC], cpu.BASE_UNDEF + cpu.WORD_SIZE_ARM);
		assert.deepEqual(prefetches, [[4, cpu.BASE_UNDEF + cpu.WORD_SIZE_ARM]]);
	}

	{
		const { cpu, prefetches } = makeCpu(0x0e000010);
		cpu.cpsrZ = false;

		assert.doesNotThrow(() => cpu.step());
		assert.equal(cpu.mode, cpu.MODE_SYSTEM);
		assert.equal(cpu.gprs[cpu.PC], 8);
		assert.equal(cpu.conditionPassed, false);
		assert.deepEqual(prefetches, [[4, 8]]);
	}
});

test("HLE BIOS no-op SWIs return quietly", () => {
	const { irq, cpu, warnings } = softwareInterruptHarness();
	const noOpSwis = [
		0x1a,
		0x1b,
		0x1c,
		0x20,
		0x21,
		0x22,
		0x23,
		0x24,
		0x26
	];
	cpu.gprs.set(Array.from({ length: 16 }, (_, index) => 0x10203040 + index));
	const registers = Array.from(cpu.gprs);

	for (const opcode of noOpSwis) {
		assert.doesNotThrow(() => irq.swi(opcode));
		assert.deepEqual(Array.from(cpu.gprs), registers, `SWI 0x${opcode.toString(16)}`);
	}
	assert.deepEqual(warnings, []);
});

test("unknown SWIs warn once per opcode and return instead of crashing", () => {
	const { irq, warnings } = softwareInterruptHarness();
	for (const opcode of [0x30, 0x31]) {
		assert.doesNotThrow(() => irq.swi(opcode));
		assert.doesNotThrow(() => irq.swi(opcode));
	}
	assert.deepEqual(warnings, [
		"Unimplemented software interrupt: 0x30",
		"Unimplemented software interrupt: 0x31"
	]);

	irq.clear();
	irq.swi(0x30);
	assert.equal(
		warnings.at(-1),
		"Unimplemented software interrupt: 0x30",
		"a reset starts a new warning window"
	);
});

test("SoundDriverGetJumpList returns 36 callable HLE no-op entries", () => {
	const { irq, cpu, mmu, base, warnings } = softwareInterruptHarness();
	const table = base + 0x400;
	const preservedRegister = 0x76543210;
	cpu.gprs[0] = table;
	cpu.gprs[1] = 0x11111111;
	cpu.gprs[2] = 0x22222222;
	cpu.gprs[3] = 0x33333333;
	cpu.gprs[4] = preservedRegister;
	cpu.gprs[10] = 0xaaaaaaaa;

	irq.swi(0x2a);

	assert.equal(cpu.gprs[0], table + 36 * 4);
	assert.equal(cpu.gprs[1], 0);
	assert.equal(cpu.gprs[2], 0x22222222);
	assert.equal(cpu.gprs[3], mmu.HLE_BIOS_NOP_CALL);
	assert.equal(cpu.gprs[4], preservedRegister);
	assert.equal(cpu.gprs[10] >>> 0, 0xaaaaaaaa);
	for (let index = 0; index < 36; ++index) {
		assert.equal(
			mmu.load32(table + index * 4) >>> 0,
			mmu.HLE_BIOS_NOP_CALL,
			`jump-list entry ${index}`
		);
	}
	assert.deepEqual(warnings, []);
});

test("built-in HLE BIOS contains the jump-list BX LR entry", () => {
	const biosContext = vm.createContext({
		ArrayBuffer,
		Buffer,
		DataView,
		Uint8Array,
		window: {
			atob(base64) {
				return Buffer.from(base64, "base64").toString("binary");
			}
		}
	});
	vm.runInContext(
		fs.readFileSync(path.join(root, "resources/biosbin.js"), "utf8") +
			"\nglobalThis.testBiosBin = biosBin;",
		biosContext
	);
	const bios = new BIOSView(biosContext.testBiosBin);
	const mmu = new MMU();
	mmu.loadBios(biosContext.testBiosBin, false);

	assert.equal(mmu.HLE_BIOS_NOP_CALL, 0x00dc);
	assert.equal(mmu.bios.loadInstruction32(mmu.HLE_BIOS_NOP_CALL) >>> 0, 0xe12fff1e);
	assert.equal(bios.buffer.byteLength, 0xe0);
	for (const linkRegister of [0x08001234, 0x08001235]) {
		const cpu = new CPU();
		cpu.mmu = { waitPrefetch32() {} };
		cpu.gprs[cpu.LR] = linkRegister;
		const noOp = cpu.compileArm(
			mmu.bios.loadInstruction32(mmu.HLE_BIOS_NOP_CALL) >>> 0
		);

		noOp();

		assert.equal(cpu.gprs[cpu.PC], linkRegister & 0xfffffffe);
		assert.equal(
			cpu.execMode,
			linkRegister & 1 ? cpu.MODE_THUMB : cpu.MODE_ARM
		);
	}
});

test("browser player defaults to the checksum-pinned emibios release", () => {
	const biosContext = vm.createContext({
		ArrayBuffer,
		Buffer,
		DataView,
		Uint8Array,
		window: {
			atob(base64) {
				return Buffer.from(base64, "base64").toString("binary");
			}
		}
	});
	vm.runInContext(
		fs.readFileSync(path.join(root, "resources/emibiosbin.js"), "utf8"),
		biosContext
	);
	const emibios = Buffer.from(new Uint8Array(biosContext.emibiosBin));
	const upstreamBinary = fs.readFileSync(path.join(root, "resources/emibios.bin"));
	assert.equal(emibios.byteLength, 0x4000);
	assert.deepEqual(emibios, upstreamBinary);
	assert.equal(
		crypto.createHash("sha256").update(emibios).digest("hex"),
		"95e6c8a6c236ed8e2629bdb60bc75791434c4f08ca69ad2305e30ca3f3c29d1b"
	);
	assert.match(indexHtmlSource, /gba\.setBios\(emibiosBin,\s*true\)/);
	assert.match(indexHtmlSource, /默认使用 emibios 0\.2\.2/);
	assert.doesNotMatch(indexHtmlSource, /resources\/biosbin\.js/);
	assert.match(indexHtmlSource, /gba\.setBios\(event\.target\.result,\s*true\)/);
});

test("SoundDriverVSync restarts FIFO DMA only when its frame counter expires", () => {
	const { irq, mmu, base, io } = softwareInterruptHarness();
	const soundArea = base + 0x1000;
	mmu.store32(0x03007ff0, soundArea);
	mmu.store32(soundArea, 0x68736d53);
	mmu.store8(soundArea + 4, 2);
	mmu.store8(soundArea + 0x0b, 3);

	irq.swi(0x1d);
	assert.equal(mmu.loadU8(soundArea + 4), 1);
	assert.deepEqual(io.writes, []);

	irq.swi(0x1d);
	assert.equal(mmu.loadU8(soundArea + 4), 3);
	assert.deepEqual(io.writes, [
		[io.DMA1CNT_HI, 0],
		[io.DMA2CNT_HI, 0],
		[io.DMA1CNT_HI, 0xb600],
		[io.DMA2CNT_HI, 0xb600]
	]);

	mmu.store32(soundArea, 0);
	io.writes.length = 0;
	irq.swi(0x1d);
	assert.deepEqual(io.writes, []);
});

test("SoundDriverVSyncOff clears PCM buffers and VSyncOn restarts FIFO DMA", () => {
	const { irq, mmu, base, bytes, io } = softwareInterruptHarness();
	const soundArea = base + 0x1000;
	mmu.store32(0x03007ff0, soundArea);
	mmu.store32(soundArea, 0x68736d54);
	mmu.store8(soundArea + 4, 4);
	bytes.fill(0x7f, 0x1000 + 0x350, 0x1000 + 0x0fb0);

	irq.swi(0x28);
	assert.equal(mmu.loadU8(soundArea + 4), 0);
	assert.ok(bytes.slice(0x1000 + 0x350, 0x1000 + 0x0fb0).every(value => value == 0));
	assert.deepEqual(io.writes, [
		[io.DMA1CNT_HI, 0],
		[io.DMA2CNT_HI, 0]
	]);

	irq.swi(0x29);
	assert.deepEqual(io.writes.slice(-2), [
		[io.DMA1CNT_HI, 0xb600],
		[io.DMA2CNT_HI, 0xb600]
	]);
});

test("SoundChannelClear stops active voices without clearing the sound routing", () => {
	const { irq, mmu, base, cpu } = softwareInterruptHarness();
	const soundArea = base + 0x1000;
	mmu.store32(0x03007ff0, soundArea);
	mmu.store32(soundArea, 0x68736d53);
	mmu.store32(soundArea + 0x1c, 0x03000200);
	for (let channel = 0; channel < 12; ++channel) {
		mmu.store8(soundArea + 0x50 + channel * 0x40, 0x80 | channel);
	}

	let stops = 0;
	let updates = 0;
	irq.audio = {
		stopPSGChannels() { ++stops; },
		updateTimers() { ++updates; }
	};
	irq.core.irq = { pollNextEvent() {} };

	irq.swi(0x1e);

	assert.equal(stops, 1);
	assert.equal(updates, 1);
	assert.equal(mmu.load32(soundArea), 0x68736d53);
	assert.deepEqual(
		Array.from({ length: 12 }, (_, channel) =>
			mmu.loadU8(soundArea + 0x50 + channel * 0x40)
		),
		new Array(12).fill(0)
	);
	assert.equal(cpu.gprs[0], 0);
});

test("PSG stop preserves channel configuration and stereo routing", () => {
	const audio = Object.create(Audio.prototype);
	Object.assign(audio, {
		squareChannels: [
			{ playing: true, sample: 0.75, frequency: 400 },
			{ playing: true, sample: -0.5, frequency: 800 }
		],
		playingChannel3: true,
		channel3Sample: 0.25,
		channel3Write: true,
		channel3Bank: 1,
		playingChannel4: true,
		channel4: { sample: 0.5, width: 7 },
		masterVolumeLeft: 6,
		masterVolumeRight: 5,
		enabledLeft: 0x0b,
		enabledRight: 0x0d
	});

	audio.stopPSGChannels();

	assert.ok(audio.squareChannels.every((channel) => !channel.playing));
	assert.deepEqual(audio.squareChannels.map((channel) => channel.sample), [0, 0]);
	assert.equal(audio.playingChannel3, false);
	assert.equal(audio.channel3Sample, 0);
	assert.equal(audio.channel3Write, true);
	assert.equal(audio.channel3Bank, 1);
	assert.equal(audio.playingChannel4, false);
	assert.equal(audio.channel4.sample, 0);
	assert.equal(audio.channel4.width, 7);
	assert.equal(audio.masterVolumeLeft, 6);
	assert.equal(audio.masterVolumeRight, 5);
	assert.equal(audio.enabledLeft, 0x0b);
	assert.equal(audio.enabledRight, 0x0d);
});

test("MultiBoot returns the BIOS failure code when no receiver is available", () => {
	const { irq, cpu, warnings } = softwareInterruptHarness();
	cpu.gprs[0] = 0x02000100;
	cpu.gprs[1] = 1;

	irq.swi(0x25);

	assert.equal(cpu.gprs[0], 1);
	assert.deepEqual(warnings, []);
});

test("real BIOS mode forwards sound-driver SWIs to the BIOS vector", () => {
	const { irq, cpu, mmu, warnings } = softwareInterruptHarness();
	mmu.bios.real = true;
	const trapped = [];
	cpu.raiseTrap = () => { trapped.push(cpu.gprs[cpu.PC]); };
	const soundSwis = [
		0x1a,
		0x1b,
		0x1c,
		0x1d,
		0x1e,
		0x20,
		0x21,
		0x22,
		0x23,
		0x24,
		0x28,
		0x29,
		0x2a
	];

	for (const opcode of soundSwis) {
		irq.swi(opcode);
	}

	assert.equal(trapped.length, soundSwis.length);
	assert.deepEqual(warnings, []);
});

test("RegisterRamReset forces blank and resets requested SIO, sound, and system registers", () => {
	const { irq, cpu, warnings } = softwareInterruptHarness();
	const addresses = {
		DISPCNT: 0x000,
		DEFAULT_DISPCNT: 0x0080,
		SIOCNT: 0x128,
		RCNT: 0x134,
		SIOMLT_SEND: 0x12a,
		JOYCNT: 0x140,
		JOY_RECV: 0x150,
		JOY_TRANS: 0x154,
		SOUND1CNT_LO: 0x060,
		SOUND1CNT_HI: 0x062,
		SOUND1CNT_X: 0x064,
		SOUND2CNT_LO: 0x068,
		SOUND2CNT_HI: 0x06c,
		SOUND3CNT_LO: 0x070,
		SOUND3CNT_HI: 0x072,
		SOUND3CNT_X: 0x074,
		SOUND4CNT_LO: 0x078,
		SOUND4CNT_HI: 0x07c,
		SOUNDCNT_LO: 0x080,
		SOUNDCNT_HI: 0x082,
		SOUNDCNT_X: 0x084,
		SOUNDBIAS: 0x088,
		DISPSTAT: 0x004,
		BG0CNT: 0x008,
		BG1CNT: 0x00a,
		BG2CNT: 0x00c,
		BG3CNT: 0x00e,
		BG0HOFS: 0x010,
		BG0VOFS: 0x012,
		BG1HOFS: 0x014,
		BG1VOFS: 0x016,
		BG2HOFS: 0x018,
		BG2VOFS: 0x01a,
		BG3HOFS: 0x01c,
		BG3VOFS: 0x01e,
		BG2PA: 0x020,
		BG2PB: 0x022,
		BG2PC: 0x024,
		BG2PD: 0x026,
		BG2X_LO: 0x028,
		BG2X_HI: 0x02a,
		BG2Y_LO: 0x02c,
		BG2Y_HI: 0x02e,
		BG3PA: 0x030,
		BG3PB: 0x032,
		BG3PC: 0x034,
		BG3PD: 0x036,
		BG3X_LO: 0x038,
		BG3X_HI: 0x03a,
		BG3Y_LO: 0x03c,
		BG3Y_HI: 0x03e,
		WIN0H: 0x040,
		WIN1H: 0x042,
		WIN0V: 0x044,
		WIN1V: 0x046,
		WININ: 0x048,
		WINOUT: 0x04a,
		MOSAIC: 0x04c,
		BLDCNT: 0x050,
		BLDALPHA: 0x052,
		BLDY: 0x054,
		DMA0SAD_LO: 0x0b0,
		DMA3CNT_HI: 0x0de,
		TM0CNT_LO: 0x100,
		TM3CNT_HI: 0x10e,
		IE: 0x200,
		IF: 0x202,
		WAITCNT: 0x204,
		IME: 0x208
	};
	const writes = [];
	const io = Object.assign(addresses, {
		store16(offset, value) { writes.push([16, offset, value]); },
		store32(offset, value) { writes.push([32, offset, value]); }
	});
	irq.io = io;
	irq.audio = { waveData: new Uint8Array(32).fill(0xff) };
	cpu.gprs[0] = 0xe0;
	irq.swi(0x01);

	assert.deepEqual(writes[0], [16, io.DISPCNT, io.DEFAULT_DISPCNT]);
	assert.ok(writes.some(([width, address, value]) => width === 16 && address === io.RCNT && value === 0x8000));
	assert.ok(writes.some(([width, address, value]) => width === 16 && address === io.BG3HOFS && value === 0));
	assert.ok(writes.some(([width, address, value]) => width === 16 && address === io.BG3VOFS && value === 0));
	assert.ok(writes.some(([width, address, value]) => width === 16 && address === io.SOUNDBIAS && value === 0x0200));
	assert.ok(writes.some(([width, address, value]) => width === 16 && address === io.IF && value === 0xffff));
	assert.ok(writes.some(([width, address, value]) => width === 16 && address === io.IME && value === 0));
	assert.ok(irq.audio.waveData.every((value) => value === 0));
	assert.deepEqual(warnings, []);
});

test("RegisterRamReset clears RAM in place and invalidates cached code pages", () => {
	const irq = new IRQ();
	const mmu = new MMU();
	const ram = new MemoryBlock(0x40000, 9);
	const iram = new MemoryBlock(0x8000, 7);
	new Uint8Array(ram.buffer).fill(0xaa);
	new Uint8Array(iram.buffer).fill(0xbb);
	iram.view.setUint8(0x7e00, 0x44);
	ram.icache[0] = { invalid: false };
	iram.icache[0] = { invalid: false };
	mmu.REGION_WORKING_RAM = 2;
	mmu.REGION_WORKING_IRAM = 3;
	mmu.SIZE_WORKING_RAM = 0x40000;
	mmu.SIZE_WORKING_IRAM = 0x8000;
	mmu.memory = [];
	mmu.memory[2] = ram;
	mmu.memory[3] = iram;
	irq.core = { mmu };
	irq.cpu = {
		instruction: function staleInstruction() {},
		page: { invalid: false },
		pageRegion: mmu.REGION_WORKING_RAM
	};
	irq.io = {
		DISPCNT: 0,
		DEFAULT_DISPCNT: 0x80,
		writes: [],
		store16(offset, value) { this.writes.push([offset, value]); }
	};
	irq.registerRamReset(0x03);

	assert.equal(mmu.memory[2], ram);
	assert.equal(mmu.memory[3], iram);
	assert.equal(new Uint8Array(ram.buffer).some((value) => value !== 0), false);
	assert.equal(
		new Uint8Array(iram.buffer, 0, 0x7e00).some((value) => value !== 0),
		false
	);
	assert.equal(iram.view.getUint8(0x7e00), 0x44);
	assert.equal(ram.icache[0].invalid, true);
	assert.equal(iram.icache[0].invalid, true);
	assert.equal(irq.cpu.instruction, null);
	assert.equal(irq.cpu.page, null);
	assert.equal(irq.cpu.pageRegion, -1);
});

test("KEYCNT implements OR/AND keypad interrupt conditions and reads back", () => {
	const { irq, io, keypad, cpu } = keypadHarness();
	io.store16(io.KEYCNT, 0xc003);
	assert.equal(io.loadU16(io.KEYCNT), 0xc003);
	keypad.keyboardHandler({ type: "keydown", keyCode: 90, preventDefault() {} });
	assert.equal(irq.interruptFlags & irq.MASK_KEYPAD, 0);
	keypad.keyboardHandler({ type: "keydown", keyCode: 88, preventDefault() {} });
	assert.equal(irq.interruptFlags & irq.MASK_KEYPAD, irq.MASK_KEYPAD);
	assert.equal(cpu.irqRaised, 1);

	io.store16(io.IF, irq.MASK_KEYPAD);
	keypad.keyboardHandler({ type: "keyup", keyCode: 88, preventDefault() {} });
	keypad.keyboardHandler({ type: "keyup", keyCode: 90, preventDefault() {} });
	io.store16(io.KEYCNT, 0x4001);
	keypad.keyboardHandler({ type: "keydown", keyCode: 90, preventDefault() {} });
	assert.equal(irq.interruptFlags & irq.MASK_KEYPAD, irq.MASK_KEYPAD);

	const active = keypadHarness();
	active.keypad.keyboardHandler({ type: "keydown", keyCode: 90, preventDefault() {} });
	active.io.store16(active.io.KEYCNT, 0x4001);
	assert.equal(
		active.irq.interruptFlags & active.irq.MASK_KEYPAD,
		active.irq.MASK_KEYPAD,
		"enabling a matching keypad interrupt while a key is held still raises it"
	);
});

test("keypad input observers receive only state changes and cannot break input", () => {
	const { keypad, irq } = keypadHarness();
	const changes = [];
	let irqChecks = 0;
	irq.keypadInputChanged = () => { ++irqChecks; };
	keypad.onInputChange = (currentDown, previousDown) => {
		changes.push([currentDown, previousDown]);
	};
	keypad.setGamepadDown(0x03ff);
	assert.equal(irqChecks, 0, "unchanged polled input skips redundant IRQ checks");
	const pressA = { type: "keydown", keyCode: 90, repeat: false, preventDefault() {} };
	keypad.keyboardHandler(pressA);
	keypad.keyboardHandler({ ...pressA, repeat: true });
	keypad.setGamepadDown(0x03fd);
	keypad.keyboardHandler({ type: "keyup", keyCode: 90, preventDefault() {} });
	keypad.setGamepadDown(0x03ff);
	assert.deepEqual(changes, [
		[0x03fe, 0x03ff],
		[0x03fc, 0x03fe],
		[0x03fd, 0x03fc],
		[0x03ff, 0x03fd]
	]);
	assert.equal(irqChecks, 4, "IRQ checks run only for actual combined input transitions");

	keypad.onInputChange = () => { throw new Error("diagnostic unavailable"); };
	assert.doesNotThrow(() => keypad.keyboardHandler(pressA));
	assert.equal(keypad.currentDown & (1 << keypad.A), 0);
});

test("KEYINPUT reads sampled pad state without polling in the CPU hot path", () => {
	const { io, keypad } = keypadHarness();
	let polls = 0;
	const sampledInput = 0x03ff & ~(1 << keypad.A);
	keypad.currentDown = sampledInput;
	keypad.pollGamepads = () => { ++polls; };

	assert.equal(io.loadU16(io.KEYINPUT), sampledInput);
	assert.equal(io.loadU16(io.KEYINPUT), sampledInput);
	assert.equal(polls, 0);
});

test("unused I/O reads return zero while other unmapped reads keep open bus", () => {
	const warnings = [];
	const io = new IO();
	io.registers = new Uint16Array(0x200).fill(0x1234);
	io.core = {
		WARN(message) { warnings.push(message); },
		mmu: { badMemory: { loadU16() { return 0x5a5a; } } }
	};

	for (const address of [
		0x066, 0x06a, 0x06e, 0x076, 0x07a, 0x07e, 0x086, 0x08a,
		0x0b8, 0x0c4, 0x0d0, 0x0dc, 0x136, 0x142, 0x15a, 0x206, 0x302
	]) {
		assert.equal(
			io.loadU16(address),
			0,
			`unused I/O read at 0x${address.toString(16)}`
		);
	}
	assert.equal(io.loadU8(0x067), 0);
	assert.equal(io.loadU16(0x0aa), 0x5a5a);
	assert.deepEqual(warnings, ["Bad I/O register read: 0xaa"]);
});

test("write-only video registers return open bus and BG control reads mask reserved bits", () => {
	const warnings = [];
	const badReads = [];
	const backgroundWrites = [];
	const io = new IO();
	io.registers = new Uint16Array(0x200);
	io.core = {
		WARN(message) { warnings.push(message); },
		mmu: { badMemory: { loadU16(offset) { badReads.push(offset); return 0x5a5a; } } }
	};
	io.video = {
		renderPath: {
			writeBackgroundControl(background, value) {
				backgroundWrites.push([background, value]);
			}
		}
	};
	assert.equal(io.loadU16(io.MOSAIC), 0x5a5a);
	assert.equal(io.loadU16(io.BG0HOFS), 0x5a5a);
	assert.equal(badReads.length, 2);
	assert.deepEqual(warnings, [
		"Read for write-only register: 0x4c",
		"Read for write-only register: 0x10"
	]);

	io.store16(io.BG0CNT, 0xffff);
	io.store16(io.BG1CNT, 0xffff);
	assert.equal(io.loadU16(io.BG0CNT), 0xdfff);
	assert.equal(io.loadU16(io.BG1CNT), 0xdfff);
	assert.deepEqual(backgroundWrites, [[0, 0xdfff], [1, 0xdfff]]);
});

test("open-bus reads use the CPU's prefetched instruction and proper bus lane", () => {
	const cpu = {
		PC: 15,
		MODE_ARM: 0,
		MODE_THUMB: 1,
		execMode: 0,
		instructionWidth: 4,
		gprs: new Int32Array(16)
	};
	cpu.gprs[cpu.PC] = 0x08000008;
	const reads = [];
	const memory = {
		load8(address) { reads.push(["s8", address]); return 0; },
		load16(address) { reads.push(["s16", address]); return 0; },
		loadU8(address) { reads.push(["u8", address]); return 0; },
		loadU16(address) { reads.push(["u16", address]); return 0x1234; },
		load32(address) { reads.push(["u32", address]); return 0x12345678; }
	};
	const badMemory = new BadMemory(memory, cpu);
	badMemory.loadU16(2);
	badMemory.loadU8(3);
	assert.deepEqual(reads, [["u16", 0x0800000a], ["u8", 0x0800000b]]);
	assert.equal(badMemory.load32(0), 0x12345678);
	assert.deepEqual(reads.at(-1), ["u32", 0x08000008]);

	cpu.execMode = cpu.MODE_THUMB;
	assert.equal(badMemory.load32(0), 0x12341234);
	assert.deepEqual(reads.at(-1), ["u16", 0x08000008]);
});

test("gamepad input is sampled once before each emulated frame", () => {
	const events = [];
	const gba = Object.create(GBA.prototype);
	Object.assign(gba, {
		keypad: { pollGamepads() { events.push("poll"); } },
		mmu: { save: null, saveNeedsFlush() { return false; } },
		step() { events.push("step"); },
		seenSave: false,
		audio: null
	});

	GBA.prototype.advanceFrame.call(gba);
	assert.deepEqual(events, ["poll", "step"]);
});

test("WAITCNT preserves PHI controls and clears unused and read-only bits", () => {
	const io = new IO();
	const timingWrites = [];
	io.cpu = {
		mmu: {
			adjustTimings(value) {
				timingWrites.push(value);
			}
		}
	};
	io.registers = new Uint16Array(0x200);

	io.store16(io.WAITCNT, 0xffff);

	assert.equal(io.loadU16(io.WAITCNT), 0x5fff);
	assert.deepEqual(timingWrites, [0x5fff]);
});

test("WAITCNT timing is restored with saved I/O registers", () => {
	const io = new IO();
	const timingWrites = [];
	const renderPath = new Proxy({}, { get: () => () => {} });
	io.cpu = {
		mmu: {
			adjustTimings(value) {
				timingWrites.push(value);
			}
		}
	};
	io.video = new Proxy(
		{ DISPSTAT_MASK: 0xffff, renderPath: renderPath },
		{ get(target, property) {
			return property in target ? target[property] : () => {};
		} }
	);
	io.core = { STUB() {} };
	const savedRegisters = new Uint16Array(0x200);
	savedRegisters[io.WAITCNT >> 1] = 0xe017;

	io.defrost({ registers: savedRegisters.buffer });

	assert.equal(io.loadU16(io.WAITCNT), 0x4017);
	assert.deepEqual(timingWrites, [0x4017]);
});

test("green swap register masks reserved bits and is reapplied after state restore", () => {
	const io = new IO();
	const writes = [];
	io.video = {
		renderPath: {
			writeGreenSwap(value) { writes.push(value); }
		}
	};
	io.registers = new Uint16Array(0x200);

	io.store16(io.GREENSWP, 0xffff);
	assert.equal(io.loadU16(io.GREENSWP), 1);
	assert.equal(io.registers[io.GREENSWP >> 1], 1);
	io.store8(io.GREENSWP + 1, 0xff);
	assert.equal(io.loadU16(io.GREENSWP), 1);
	io.store16(io.GREENSWP, 0xfffe);
	assert.equal(io.loadU16(io.GREENSWP), 0);
	assert.deepEqual(writes, [1, 1, 0]);

	const renderPath = new Proxy({}, { get: () => () => {} });
	const restoreCalls = [];
	const savedIO = new IO();
	savedIO.cpu = { mmu: { adjustTimings() {} } };
	savedIO.core = { STUB() {} };
	savedIO.video = new Proxy(
		{
			DISPSTAT_MASK: 0xffff,
			renderPath: new Proxy({}, {
				get(target, property) {
					if (property === "writeGreenSwap") {
						return (value) => restoreCalls.push(value);
					}
					return renderPath[property] || (() => {});
				}
			})
		},
		{ get(target, property) { return property in target ? target[property] : () => {}; } }
	);
	const registers = new Uint16Array(0x200);
	registers[io.GREENSWP >> 1] = 0xffff;
	savedIO.defrost({ registers: registers.buffer });
	assert.equal(savedIO.loadU16(savedIO.GREENSWP), 1);
	assert.deepEqual(restoreCalls, [1]);
});

test("signed byte reads from I/O return a sign-extended register byte", () => {
	const mmu = new MMU();
	const io = new IO();
	io.registers = new Uint16Array(mmu.SIZE_IO >> 1);
	io.registers[io.POSTFLG >> 1] = 0x0180;
	mmu.memory = [];
	mmu.memory[mmu.REGION_IO] = io;

	assert.equal(mmu.load8(mmu.BASE_IO | io.POSTFLG), -128);
	assert.equal(mmu.load8(mmu.BASE_IO | io.POSTFLG | 1), 1);
});

test("Gamepad input supports browser button objects and disconnect cleanup", () => {
	const keypad = new Keypad();
	const buttons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
	buttons[keypad.GAMEPAD_A] = { pressed: true, value: 1 };
	keypad.gamepadHandler({ buttons });
	assert.equal(keypad.currentDown & (1 << keypad.A), 0);
	assert.notEqual(keypad.currentDown & (1 << keypad.B), 0);
	const connected = { id: "connected", index: 0 };
	const removed = { id: "removed", index: 1 };
	keypad.gamepads = [connected, null, removed];
	keypad.gamepadDisconnectHandler({ gamepad: { id: "removed", index: 1 } });
	assert.equal(keypad.gamepads.length, 1);
	assert.equal(keypad.gamepads[0], connected);
});

test("cartridge sensors can read finite axes from connected standard gamepads", () => {
	const keypad = new Keypad();
	keypad.gamepads = [
		{ mapping: "", axes: [0.95, -0.95, 0.99] },
		{ mapping: "custom", axes: [1, 1, 1] },
		{ mapping: "standard", axes: [-0.4, NaN, 0.75] },
		{ connected: false, mapping: "standard", axes: [0.9, 0.9, 0.9] }
	];
	assert.equal(keypad.getGamepadAxis(0), -0.4);
	assert.equal(keypad.getGamepadAxis(1), null);
	assert.equal(keypad.getGamepadAxis(2), 0.75);
	assert.equal(keypad.getGamepadAxis(-1), null);
	assert.equal(keypad.getGamepadAxis(0.5), null);
	assert.equal(keypad.getGamepadAxis(4), null);
});

test("an idle first gamepad does not hide sensor input from another controller", () => {
	const keypad = new Keypad();
	keypad.gamepads = [
		{ mapping: "standard", axes: [0, 0, 0, 0] },
		{ mapping: "standard", axes: [0.72, -0.2, -0.91, 0] },
		{ mapping: "standard", axes: [-0.3, 0, 0.6, 0] }
	];

	assert.equal(keypad.getGamepadAxis(0), 0.72);
	assert.equal(keypad.getGamepadAxis(2), -0.91);
	keypad.gamepads[1].connected = false;
	assert.equal(keypad.getGamepadAxis(0), -0.3);
	assert.equal(keypad.getGamepadAxis(2), 0.6);
});

test("standard gamepad left stick controls directions with a dead zone", () => {
	const keypad = new Keypad();
	const gamepad = {
		mapping: "standard",
		buttons: Array.from({ length: 17 }, () => ({
			pressed: false,
			value: 0
		})),
		axes: [-0.8, 0.75]
	};

	keypad.gamepadHandler(gamepad);
	assert.equal(keypad.currentDown & (1 << keypad.LEFT), 0);
	assert.equal(keypad.currentDown & (1 << keypad.DOWN), 0);
	assert.notEqual(keypad.currentDown & (1 << keypad.RIGHT), 0);
	assert.notEqual(keypad.currentDown & (1 << keypad.UP), 0);

	gamepad.axes = [0.8, -0.8];
	keypad.gamepadHandler(gamepad);
	assert.notEqual(keypad.currentDown & (1 << keypad.LEFT), 0);
	assert.notEqual(keypad.currentDown & (1 << keypad.DOWN), 0);
	assert.equal(keypad.currentDown & (1 << keypad.RIGHT), 0);
	assert.equal(keypad.currentDown & (1 << keypad.UP), 0);

	gamepad.axes = [-0.24, 0.25];
	keypad.gamepadHandler(gamepad);
	assert.equal(keypad.currentDown, 0x03ff);

	gamepad.axes = [-0.26, 0.3];
	keypad.gamepadHandler(gamepad);
	assert.equal(keypad.currentDown & (1 << keypad.LEFT), 0);
	assert.equal(keypad.currentDown & (1 << keypad.DOWN), 0);
});

test("gamepad input resolves its controller profile once per input poll", () => {
	const keypad = new Keypad();
	const ids = keypad.getKeyIds();
	const pad = {
		id: "profile-lookup-pad",
		index: 0,
		connected: true,
		mapping: "",
		buttons: Array.from({ length: 10 }, () => ({ pressed: false, value: 0 })),
		axes: []
	};
	keypad.gamepadProfiles["id:profile-lookup-pad"] = Object.fromEntries(
		ids.map((id, index) => [id, { type: "button", index }])
	);
	const resolveProfileId = keypad.getGamepadProfileId;
	let profileLookups = 0;
	keypad.getGamepadProfileId = function (gamepad) {
		++profileLookups;
		return resolveProfileId.call(this, gamepad);
	};

	assert.equal(keypad.getGamepadInput(pad), 0);
	assert.equal(profileLookups, 1);
});

test("gamepad dead zone setting persists, affects input, and resets to default", () => {
	const previousWindow = context.window;
	const values = {};
	context.window = {
		localStorage: {
			getItem(key) { return values[key] || null; },
			setItem(key, value) { values[key] = value; }
		}
	};

	try {
		const keypad = new Keypad();
		assert.equal(keypad.GAMEPAD_AXIS_THRESHOLD, 0.25);
		assert.equal(keypad.setGamepadAxisThreshold(0.15), true);
		assert.equal(keypad.GAMEPAD_AXIS_THRESHOLD, 0.15);
		assert.equal(
			JSON.parse(values[keypad.mappingStorageKey]).gamepadAxisThreshold,
			0.15
		);

		const restored = new Keypad();
		assert.equal(restored.GAMEPAD_AXIS_THRESHOLD, 0.15);
		const pad = {
			mapping: "standard",
			buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
			axes: [-0.2, 0]
		};
		restored.gamepadHandler(pad);
		assert.equal(restored.currentDown & (1 << restored.LEFT), 0);

		assert.equal(restored.setGamepadAxisThreshold(0.3), true);
		restored.gamepadHandler(pad);
		assert.notEqual(restored.currentDown & (1 << restored.LEFT), 0);
		assert.equal(restored.setGamepadAxisThreshold(NaN), false);
		restored.resetInputMappings();
		assert.equal(restored.GAMEPAD_AXIS_THRESHOLD, 0.25);
	} finally {
		if (previousWindow === undefined) {
			delete context.window;
		} else {
			context.window = previousWindow;
		}
	}
});

test("each identified gamepad keeps an independent dead zone across reloads", () => {
	const previousWindow = context.window;
	const values = {};
	context.window = {
		localStorage: {
			getItem(key) { return values[key] || null; },
			setItem(key, value) { values[key] = value; }
		}
	};

	try {
		const keypad = new Keypad();
		const firstPad = { id: "first-pad", index: 0, connected: true, mapping: "standard", axes: [-0.2], buttons: [] };
		const secondPad = { id: "second-pad", index: 1, connected: true, mapping: "standard", axes: [-0.2], buttons: [] };
		keypad.gamepads = [firstPad, secondPad];
		keypad.gamepadProfiles["id:first-pad"] = {
			LEFT: { type: "axis", index: 0, direction: -1 }
		};
		keypad.gamepadProfiles["id:second-pad"] = {
			LEFT: { type: "axis", index: 0, direction: -1 }
		};

		assert.equal(keypad.selectGamepadProfile("id:first-pad"), true);
		assert.equal(keypad.setGamepadAxisThreshold(0.15), true);
		assert.equal(keypad.selectGamepadProfile("id:second-pad"), true);
		assert.equal(keypad.setGamepadAxisThreshold(0.4), true);
		assert.equal(keypad.GAMEPAD_AXIS_THRESHOLD, 0.25);
		assert.equal(keypad.isGamepadBindingPressed(firstPad, "LEFT", "id:first-pad"), true);
		assert.equal(keypad.isGamepadBindingPressed(secondPad, "LEFT", "id:second-pad"), false);

		const restored = new Keypad();
		restored.gamepads = [firstPad, secondPad];
		assert.equal(restored.getGamepadAxisThresholdForProfile("id:first-pad"), 0.15);
		assert.equal(restored.getGamepadAxisThresholdForProfile("id:second-pad"), 0.4);
		assert.equal(restored.GAMEPAD_AXIS_THRESHOLD, 0.25);
	} finally {
		if (previousWindow === undefined) {
			delete context.window;
		} else {
			context.window = previousWindow;
		}
	}
});

test("resetting one gamepad profile preserves keyboard and other controller settings", () => {
	const previousWindow = context.window;
	const values = {};
	context.window = {
		localStorage: {
			getItem(key) { return values[key] || null; },
			setItem(key, value) { values[key] = value; }
		}
	};

	try {
		const keypad = new Keypad();
		const firstPad = { id: "first-pad", index: 0, connected: true, mapping: "standard" };
		const secondPad = { id: "second-pad", index: 1, connected: true, mapping: "standard" };
		keypad.gamepads = [firstPad, secondPad];
		const originalKeyboardA = keypad.getKeycode("A");

		keypad.selectGamepadProfile("id:first-pad");
		keypad.remapGamepadBinding("A", { type: "button", index: 3 }, firstPad);
		keypad.setGamepadAxisThreshold(0.15);
		keypad.selectGamepadProfile("id:second-pad");
		keypad.remapGamepadBinding("B", { type: "button", index: 6 }, secondPad);
		keypad.setGamepadAxisThreshold(0.4);

		assert.equal(keypad.resetGamepadProfile("id:first-pad"), true);
		assert.equal(keypad.gamepadProfiles["id:first-pad"], undefined);
		assert.equal(keypad.getGamepadMappingForProfile("id:first-pad", "A").index, keypad.GAMEPAD_A);
		assert.equal(keypad.getGamepadAxisThresholdForProfile("id:first-pad"), 0.25);
		assert.equal(keypad.gamepadProfiles["id:second-pad"].B.index, 6);
		assert.equal(keypad.getGamepadAxisThresholdForProfile("id:second-pad"), 0.4);
		assert.equal(keypad.getKeycode("A"), originalKeyboardA);

		const stored = JSON.parse(values[keypad.mappingStorageKey]);
		assert.equal(stored.gamepadProfiles["id:first-pad"], undefined);
		assert.equal(stored.gamepadProfiles["id:second-pad"].B.index, 6);
	} finally {
		if (previousWindow === undefined) {
			delete context.window;
		} else {
			context.window = previousWindow;
		}
	}
});

test("portable gamepad profiles transfer mappings and dead zone without device identifiers", () => {
	const source = new Keypad();
	const sourcePad = {
		id: "private-source-device-id",
		index: 0,
		connected: true,
		mapping: "standard",
		buttons: [],
		axes: []
	};
	source.gamepads = [sourcePad];
	assert.equal(source.selectGamepadProfile("id:private-source-device-id"), true);
	assert.equal(source.remapGamepadBinding(
		"A",
		{ type: "button", index: 3 },
		sourcePad
	), true);
	assert.equal(source.setGamepadAxisThreshold(0.35), true);

	const backup = source.exportGamepadProfile();
	const parsed = JSON.parse(backup);
	assert.equal(parsed.format, "gbajs2-gamepad-profile");
	assert.equal(parsed.sourceLayout, "standard");
	assert.equal(parsed.axisThreshold, 0.35);
	assert.equal(parsed.mappings.A.index, 3);
	assert.equal(backup.includes("private-source-device-id"), false);

	const target = new Keypad();
	const targetPad = {
		id: "private-target-device-id",
		index: 0,
		connected: true,
		mapping: "standard",
		buttons: [],
		axes: []
	};
	target.gamepads = [targetPad];
	assert.equal(target.selectGamepadProfile("id:private-target-device-id"), true);
	assert.equal(target.applyGamepadProfile(backup), true);
	assert.equal(target.gamepadProfiles["id:private-target-device-id"].A.index, 3);
	assert.equal(target.getGamepadAxisThresholdForProfile("id:private-target-device-id"), 0.35);
	assert.equal(target.GAMEPAD_AXIS_THRESHOLD, 0.25);
});

test("portable profiles retain unmapped controls on nonstandard gamepads", () => {
	const source = new Keypad();
	const sourcePad = {
		id: "custom-source",
		index: 0,
		connected: true,
		mapping: "custom",
		buttons: [],
		axes: []
	};
	source.gamepads = [sourcePad];
	assert.equal(source.selectGamepadProfile("id:custom-source"), true);
	source.remapGamepadBinding("A", { type: "button", index: 2 }, sourcePad);
	const backup = source.exportGamepadProfile();
	assert.deepEqual(Object.keys(JSON.parse(backup).mappings), ["A"]);

	const target = new Keypad();
	const targetPad = {
		id: "custom-target",
		index: 0,
		connected: true,
		mapping: "custom",
		buttons: [],
		axes: []
	};
	target.gamepads = [targetPad];
	target.selectGamepadProfile("id:custom-target");
	assert.equal(target.applyGamepadProfile(backup), true);
	assert.equal(target.isGamepadBindingEnabled(targetPad, "A", "id:custom-target"), true);
	assert.equal(target.isGamepadBindingEnabled(targetPad, "B", "id:custom-target"), false);
});

test("invalid portable gamepad profiles are rejected before replacing a mapping", () => {
	const keypad = new Keypad();
	const pad = {
		id: "validated-target",
		index: 0,
		connected: true,
		mapping: "standard",
		buttons: [],
		axes: []
	};
	keypad.gamepads = [pad];
	keypad.selectGamepadProfile("id:validated-target");
	keypad.remapGamepadBinding("A", { type: "button", index: 2 }, pad);
	const initialThreshold = keypad.GAMEPAD_AXIS_THRESHOLD;
	const invalid = {
		format: "gbajs2-gamepad-profile",
		version: 1,
		sourceLayout: "standard",
		mappings: { A: { type: "button", index: 99 } },
		axisThreshold: 0.4
	};
	assert.throws(() => keypad.applyGamepadProfile(invalid), /无效的按键映射/);
	assert.equal(keypad.gamepadProfiles["id:validated-target"].A.index, 2);
	assert.equal(keypad.getGamepadAxisThresholdForProfile("id:validated-target"), initialThreshold);
	assert.equal(keypad.GAMEPAD_AXIS_THRESHOLD, initialThreshold);
	assert.throws(
		() => keypad.decodeGamepadProfile(" ".repeat(16 * 1024 + 1)),
		/超过 16 KiB/
	);
});

test("initial gamepad polling tolerates IO registers before the first reset", () => {
	const irq = new IRQ();
	irq.io = { KEYCNT: 0x132 };

	assert.doesNotThrow(() => irq.keypadInputChanged(0x03ff, 0x03fe));
});

test("keypad input still raises an IRQ when KEYCNT becomes satisfied", () => {
	const irq = new IRQ();
	const registers = new Uint16Array(0x400);
	irq.io = {
		registers,
		KEYCNT: 0x132,
		IF: 0x202
	};
	registers[irq.io.KEYCNT >> 1] = 0x4001;

	irq.keypadInputChanged(0x03ff, 0x03fe);

	assert.equal(irq.interruptFlags, 1 << irq.IRQ_KEYPAD);
	assert.equal(registers[irq.io.IF >> 1], 1 << irq.IRQ_KEYPAD);
});

test("standard gamepad button positions map to all ten GBA controls", () => {
	const keypad = new Keypad();
	const buttons = Array.from({ length: 17 }, () => ({
		pressed: false,
		value: 0
	}));
	[
		keypad.GAMEPAD_A,
		keypad.GAMEPAD_B,
		keypad.GAMEPAD_SELECT,
		keypad.GAMEPAD_START,
		keypad.GAMEPAD_LEFT,
		keypad.GAMEPAD_UP,
		keypad.GAMEPAD_RIGHT,
		keypad.GAMEPAD_DOWN,
		keypad.GAMEPAD_L,
		keypad.GAMEPAD_R
	].forEach((index) => {
		buttons[index] = { pressed: true, value: 1 };
	});

	keypad.gamepadHandler({ mapping: "standard", buttons });
	assert.equal(keypad.currentDown, 0);
});

test("gamepad polling merges controllers, ignores missing pads, and releases after polling errors", () => {
	const keypad = new Keypad();
	const previousNavigator = context.navigator;
	const firstButtons = Array.from({ length: 17 }, () => ({
		pressed: false,
		value: 0
	}));
	const secondButtons = Array.from({ length: 17 }, () => ({
		pressed: false,
		value: 0
	}));
	firstButtons[keypad.GAMEPAD_B] = { pressed: true, value: 1 };
	secondButtons[keypad.GAMEPAD_A] = { pressed: true, value: 1 };
	const first = {
		index: 0,
		connected: true,
		mapping: "standard",
		buttons: firstButtons
	};
	const second = {
		index: 1,
		connected: true,
		mapping: "standard",
		buttons: secondButtons
	};
	let pads = [null, first, second];
	context.navigator = { getGamepads() { return pads; } };

	try {
		keypad.pollGamepads();
		assert.equal(keypad.currentDown & (1 << keypad.A), 0);
		assert.equal(keypad.currentDown & (1 << keypad.B), 0);

		first.connected = false;
		pads = [null, second];
		keypad.pollGamepads();
		assert.notEqual(keypad.currentDown & (1 << keypad.B), 0);
		assert.equal(keypad.currentDown & (1 << keypad.A), 0);

		context.navigator.getGamepads = function () {
			throw new Error("Gamepad access denied");
		};
		keypad.pollGamepads();
		assert.equal(keypad.currentDown, 0x03ff);
	} finally {
		if (previousNavigator === undefined) {
			delete context.navigator;
		} else {
			context.navigator = previousNavigator;
		}
	}
});

test("incomplete and explicitly unmapped gamepads do not crash or press controls", () => {
	const keypad = new Keypad();
	keypad.gamepadHandler({ connected: true });
	assert.equal(keypad.currentDown, 0x03ff);
	keypad.gamepadHandler({ mapping: "custom", buttons: [{ pressed: true }] });
	assert.equal(keypad.currentDown, 0x03ff);
});

test("manual remapping enables only mapped custom-layout controls and persists until reset", () => {
	const previousWindow = context.window;
	const previousNavigator = context.navigator;
	const values = {};
	const buttons = Array.from({ length: 4 }, () => ({ pressed: false, value: 0 }));
	const pad = {
		id: "custom-layout-pad",
		index: 0,
		connected: true,
		mapping: "",
		buttons,
		axes: []
	};
	context.window = {
		localStorage: {
			getItem(key) { return values[key] || null; },
			setItem(key, value) { values[key] = value; }
		}
	};
	context.navigator = { getGamepads() { return [pad]; } };

	try {
		const keypad = new Keypad();
		keypad.gamepadHandler(pad);
		assert.notEqual(keypad.currentDown & (1 << keypad.A), 0);

		assert.equal(keypad.initGamepadRemap("A"), true);
		keypad.pollGamepads();	// Prime capture so a button held before remapping is ignored.
		buttons[2] = { pressed: true, value: 1 };
		keypad.pollGamepads();
		assert.equal(keypad.gamepadProfiles["id:custom-layout-pad"].A.type, "button");
		assert.equal(keypad.gamepadProfiles["id:custom-layout-pad"].A.index, 2);
		assert.equal(keypad.gamepadMappings.A.index, 1);
		assert.equal(keypad.gamepadManualMapping, false);

		buttons[2] = { pressed: false, value: 0 };
		keypad.pollGamepads();
		buttons[0] = { pressed: true, value: 1 };
		buttons[2] = { pressed: true, value: 1 };
		keypad.pollGamepads();
		assert.equal(keypad.currentDown & (1 << keypad.A), 0);
		assert.notEqual(keypad.currentDown & (1 << keypad.B), 0);

		const stored = JSON.parse(values[keypad.mappingStorageKey]);
		assert.equal(stored.gamepadManualMapping, false);
		assert.equal(stored.gamepadProfiles["id:custom-layout-pad"].A.index, 2);
		const restored = new Keypad();
		assert.equal(restored.gamepadManualMapping, false);
		assert.equal(restored.gamepadProfiles["id:custom-layout-pad"].A.index, 2);
		restored.gamepadHandler(pad);
		assert.equal(restored.currentDown & (1 << restored.A), 0);
		assert.notEqual(restored.currentDown & (1 << restored.B), 0);

		restored.resetInputMappings();
		assert.equal(restored.gamepadManualMapping, false);
		restored.gamepadHandler(pad);
		assert.notEqual(restored.currentDown & (1 << restored.A), 0);
	} finally {
		if (previousWindow === undefined) {
			delete context.window;
		} else {
			context.window = previousWindow;
		}
		if (previousNavigator === undefined) {
			delete context.navigator;
		} else {
			context.navigator = previousNavigator;
		}
	}
});

test("different gamepad models keep independent mappings across reloads", () => {
	const previousWindow = context.window;
	const previousNavigator = context.navigator;
	const values = {};
	const makeButtons = () => Array.from({ length: 17 }, () => ({
		pressed: false,
		value: 0
	}));
	const first = {
		id: "controller-model-one",
		index: 0,
		connected: true,
		mapping: "standard",
		buttons: makeButtons(),
		axes: [0, 0]
	};
	const second = {
		id: "controller-model-two",
		index: 1,
		connected: true,
		mapping: "standard",
		buttons: makeButtons(),
		axes: [0, 0]
	};
	context.window = {
		localStorage: {
			getItem(key) { return values[key] || null; },
			setItem(key, value) { values[key] = value; }
		}
	};
	context.navigator = { getGamepads() { return [first, second]; } };

	try {
		const keypad = new Keypad();
		keypad.pollGamepads();
		assert.equal(keypad.selectedGamepadProfileId, "id:controller-model-one");
		assert.equal(keypad.initGamepadRemap("A"), true);
		keypad.pollGamepads();	// Prime capture before pressing a new button.
		first.buttons[3] = { pressed: true, value: 1 };
		keypad.pollGamepads();

		assert.equal(keypad.gamepadProfiles["id:controller-model-one"].A.index, 3);
		assert.equal(keypad.gamepadMappings.A.index, keypad.GAMEPAD_A);
		first.buttons[3] = { pressed: false, value: 0 };
		first.buttons[keypad.GAMEPAD_A] = { pressed: true, value: 1 };
		second.buttons[keypad.GAMEPAD_A] = { pressed: true, value: 1 };
		keypad.pollGamepads();	// The first pad uses its override; the second uses the default.
		assert.equal(keypad.getGamepadInput(first) & (1 << keypad.A), 0);
		assert.notEqual(keypad.getGamepadInput(second) & (1 << keypad.A), 0);

		const restored = new Keypad();
		assert.equal(restored.gamepadProfiles["id:controller-model-one"].A.index, 3);
		assert.equal(restored.gamepadMappings.A.index, restored.GAMEPAD_A);
		assert.equal(restored.getGamepadInput(first) & (1 << restored.A), 0);
		assert.notEqual(restored.getGamepadInput(second) & (1 << restored.A), 0);
	} finally {
		if (previousWindow === undefined) {
			delete context.window;
		} else {
			context.window = previousWindow;
		}
		if (previousNavigator === undefined) {
			delete context.navigator;
		} else {
			context.navigator = previousNavigator;
		}
	}
});

test("older saved gamepad remaps enable only the bindings that differ from defaults", () => {
	const previousWindow = context.window;
	const values = {};
	context.window = {
		localStorage: {
			getItem(key) { return values[key] || null; },
			setItem(key, value) { values[key] = value; }
		}
	};

	try {
		const defaults = new Keypad().gamepadMappings;
		const legacyMappings = JSON.parse(JSON.stringify(defaults));
		legacyMappings.A = { type: "button", index: 3 };
		values["gbajs2.inputMappings"] = JSON.stringify({ gamepad: legacyMappings });
		const keypad = new Keypad();
		const pad = {
			mapping: "",
			connected: true,
			buttons: [
				{ pressed: true, value: 1 },
				{ pressed: false, value: 0 },
				{ pressed: false, value: 0 },
				{ pressed: true, value: 1 }
			]
		};
		keypad.gamepadHandler(pad);
		assert.equal(keypad.gamepadManualMappings.A, true);
		assert.equal(keypad.gamepadManualMappings.B, undefined);
		assert.equal(keypad.currentDown & (1 << keypad.A), 0);
		assert.notEqual(keypad.currentDown & (1 << keypad.B), 0);
	} finally {
		if (previousWindow === undefined) {
			delete context.window;
		} else {
			context.window = previousWindow;
		}
	}
});

test("gamepad status reports connection changes without repeating every poll", () => {
	const previousNavigator = context.navigator;
	const keypad = new Keypad();
	const reportedCounts = [];
	let pads = [null];
	const pad = {
		id: "test pad",
		index: 0,
		mapping: "standard",
		connected: true,
		buttons: []
	};
	const secondPad = {
		id: "second test pad",
		index: 1,
		mapping: "standard",
		connected: true,
		buttons: []
	};
	context.navigator = { getGamepads() { return pads; } };
	keypad.onGamepadChange = (count) => reportedCounts.push(count);

	try {
		keypad.pollGamepads();
		assert.deepEqual(reportedCounts, [0]);

		pads = [pad];
		keypad.pollGamepads();
		keypad.pollGamepads();
		assert.deepEqual(reportedCounts, [0, 1]);

		pads = [pad, secondPad];
		keypad.pollGamepads();
		pads = [secondPad, pad];
		keypad.pollGamepads();
		assert.deepEqual(reportedCounts, [0, 1, 2]);

		pad.connected = false;
		pads = [null];
		keypad.pollGamepads();
		assert.deepEqual(reportedCounts, [0, 1, 2, 0]);
	} finally {
		if (previousNavigator === undefined) {
			delete context.navigator;
		} else {
			context.navigator = previousNavigator;
		}
	}
});

test("keyboard mapping captures keydown only, updates input, and persists", () => {
	const previousWindow = context.window;
	const values = {};
	context.window = {
		localStorage: {
			getItem(key) { return values[key] || null; },
			setItem(key, value) { values[key] = value; }
		}
	};

	try {
		const keypad = new Keypad();
		keypad.initKeycodeRemap("A");
		keypad.keyboardHandler({ type: "keyup", keyCode: 67, preventDefault() {} });
		assert.equal(keypad.remappingKeyId, "A");
		assert.equal(keypad.KEYCODE_A, 90);

		let prevented = false;
		keypad.keyboardHandler({
			type: "keydown",
			keyCode: 67,
			repeat: false,
			target: { tagName: "BUTTON" },
			preventDefault() { prevented = true; }
		});
		assert.equal(prevented, true);
		assert.equal(keypad.KEYCODE_A, 67);
		assert.equal(keypad.remappingKeyId, "");
		keypad.keyboardHandler({ type: "keydown", keyCode: 67, preventDefault() {} });
		assert.equal(keypad.currentDown & (1 << keypad.A), 0);
		keypad.keyboardHandler({ type: "keyup", keyCode: 67, preventDefault() {} });
		assert.equal(keypad.currentDown, 0x03ff);

		keypad.eatInput = true;
		let buttonDefaultPrevented = false;
		keypad.keyboardHandler({
			type: "keydown",
			keyCode: keypad.KEYCODE_START,
			target: { tagName: "BUTTON" },
			preventDefault() { buttonDefaultPrevented = true; }
		});
		assert.equal(buttonDefaultPrevented, false);
		assert.equal(keypad.currentDown, 0x03ff, "focused buttons do not also press a game key");
		keypad.keyboardHandler({
			type: "keyup",
			keyCode: keypad.KEYCODE_START,
			target: { tagName: "BUTTON" },
			preventDefault() {}
		});
		keypad.remapGamepadBinding("B", {
			type: "axis",
			index: 1,
			direction: -1
		});

		const restored = new Keypad();
		assert.equal(restored.KEYCODE_A, 67);
		assert.equal(restored.gamepadMappings.B.type, "axis");
		assert.equal(restored.gamepadMappings.B.index, 1);
		assert.equal(restored.gamepadMappings.B.direction, -1);
		assert.equal(restored.gamepadMappings.LEFT.alternate.type, "axis");

		restored.resetInputMappings();
		assert.equal(restored.KEYCODE_A, 90);
		assert.equal(restored.gamepadMappings.B.type, "button");
		assert.equal(restored.gamepadMappings.B.index, 0);
	} finally {
		if (previousWindow === undefined) {
			delete context.window;
		} else {
			context.window = previousWindow;
		}
	}
});

test("focused text and range controls do not leak keyboard input into the game", () => {
	const keypad = new Keypad();
	const textInput = { tagName: "INPUT" };
	const rangeInput = { tagName: "INPUT", type: "range" };
	const pressA = (target) => keypad.keyboardHandler({
		type: "keydown",
		keyCode: keypad.KEYCODE_A,
		target,
		preventDefault() {}
	});

	pressA(textInput);
	assert.equal(keypad.currentDown, 0x03ff);
	keypad.keyboardHandler({
		type: "keydown",
		keyCode: keypad.KEYCODE_RIGHT,
		target: rangeInput,
		preventDefault() {}
	});
	assert.equal(keypad.currentDown, 0x03ff);

	keypad.keyboardHandler({
		type: "keydown",
		keyCode: keypad.KEYCODE_A,
		target: null,
		preventDefault() {}
	});
	assert.equal(keypad.currentDown & (1 << keypad.A), 0);
	keypad.keyboardHandler({
		type: "keyup",
		keyCode: keypad.KEYCODE_A,
		target: textInput,
		preventDefault() {}
	});
	assert.equal(keypad.currentDown, 0x03ff, "a keyup still releases a key pressed before focus moved");
});

test("Escape cancels keyboard and gamepad remapping without changing bindings", () => {
	const keypad = new Keypad();
	const originalKeycode = keypad.KEYCODE_A;
	const originalGamepadMapping = JSON.stringify(keypad.gamepadMappings.A);
	let prevented = 0;
	const escape = {
		type: "keydown",
		keyCode: 27,
		repeat: false,
		preventDefault() { ++prevented; }
	};

	keypad.initKeycodeRemap("A");
	keypad.keyboardHandler(escape);
	assert.equal(keypad.remappingKeyId, "");
	assert.equal(keypad.KEYCODE_A, originalKeycode);

	keypad.initGamepadRemap("A");
	keypad.keyboardHandler(escape);
	assert.equal(keypad.remappingGamepadId, "");
	assert.equal(JSON.stringify(keypad.gamepadMappings.A), originalGamepadMapping);
	assert.equal(prevented, 2);
});

test("gamepad remapping captures a pressed button and a left-stick direction", () => {
	const previousNavigator = context.navigator;
	const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
	const pad = { index: 0, connected: true, mapping: "standard", buttons, axes: [0, 0] };
	const otherButtons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
	otherButtons[0] = { pressed: true, value: 1 };
	const otherPad = { index: 1, connected: true, mapping: "standard", buttons: otherButtons, axes: [0, 0] };
	context.navigator = { getGamepads() { return [pad, otherPad]; } };

	try {
		const keypad = new Keypad();
		assert.equal(keypad.initGamepadRemap("A"), true);
		keypad.pollGamepads();
		buttons[3] = { pressed: true, value: 1 };
		keypad.pollGamepads();
		assert.equal(keypad.gamepadProfiles["index:0"].A.type, "button");
		assert.equal(keypad.gamepadProfiles["index:0"].A.index, 3);
		assert.equal(keypad.gamepadMappings.A.index, 1);
		assert.equal(keypad.remappingGamepadId, "");
		assert.notEqual(keypad.currentDown & (1 << keypad.A), 0);
		assert.equal(keypad.currentDown & (1 << keypad.B), 0);
		keypad.pollGamepads();
		assert.notEqual(keypad.currentDown & (1 << keypad.A), 0);
		assert.equal(keypad.currentDown & (1 << keypad.B), 0);

		buttons[3] = { pressed: false, value: 0 };
		keypad.pollGamepads();
		assert.notEqual(keypad.currentDown & (1 << keypad.A), 0);
		assert.equal(keypad.initGamepadRemap("LEFT"), true);
		keypad.pollGamepads();
		pad.axes[0] = 0.9;
		keypad.pollGamepads();
		assert.equal(keypad.gamepadProfiles["index:0"].LEFT.type, "axis");
		assert.equal(keypad.gamepadProfiles["index:0"].LEFT.index, 0);
		assert.equal(keypad.gamepadProfiles["index:0"].LEFT.direction, 1);
		assert.notEqual(keypad.currentDown & (1 << keypad.LEFT), 0);
		assert.equal(keypad.currentDown & (1 << keypad.B), 0);
		keypad.pollGamepads();
		assert.notEqual(keypad.currentDown & (1 << keypad.LEFT), 0);
		assert.equal(keypad.currentDown & (1 << keypad.B), 0);
		pad.axes[0] = 0;
		keypad.pollGamepads();
		assert.notEqual(keypad.currentDown & (1 << keypad.LEFT), 0);
		assert.equal(keypad.currentDown & (1 << keypad.B), 0);
	} finally {
		if (previousNavigator === undefined) {
			delete context.navigator;
		} else {
			context.navigator = previousNavigator;
		}
	}
});

test("gamepad remapping captures and uses axes beyond the standard four", () => {
	const previousNavigator = context.navigator;
	const previousWindow = context.window;
	const storedValues = {};
	const axes = [0, 0, 0, 0, 0, 0];
	const pad = {
		id: "extended-axis-pad",
		index: 0,
		connected: true,
		mapping: "",
		buttons: [],
		axes
	};
	context.window = {
		localStorage: {
			getItem(key) { return storedValues[key] || null; },
			setItem(key, value) { storedValues[key] = value; }
		}
	};
	context.navigator = { getGamepads() { return [pad]; } };

	try {
		const keypad = new Keypad();
		assert.equal(keypad.isValidGamepadMapping({
			type: "axis", index: 15, direction: 1
		}), true);
		assert.equal(keypad.isValidGamepadMapping({
			type: "axis", index: 16, direction: 1
		}), false);
		assert.equal(keypad.initGamepadRemap("B"), true);
		keypad.pollGamepads();
		axes[5] = -0.9;
		keypad.pollGamepads();

		assert.equal(keypad.gamepadProfiles["id:extended-axis-pad"].B.type, "axis");
		assert.equal(keypad.gamepadProfiles["id:extended-axis-pad"].B.index, 5);
		assert.equal(keypad.gamepadProfiles["id:extended-axis-pad"].B.direction, -1);
		assert.equal(keypad.gamepadMappings.B.index, 0);
		assert.equal(keypad.remappingGamepadId, "");
		assert.notEqual(keypad.currentDown & (1 << keypad.B), 0);
		const persistedMappings = JSON.parse(
			storedValues[keypad.mappingStorageKey]
		);
		assert.deepEqual(persistedMappings.gamepadProfiles["id:extended-axis-pad"].B, {
			type: "axis", index: 5, direction: -1
		});
		const restored = new Keypad();
		assert.equal(restored.gamepadProfiles["id:extended-axis-pad"].B.index, 5);

		axes[5] = 0;
		keypad.pollGamepads();
		assert.notEqual(keypad.currentDown & (1 << keypad.B), 0);
		axes[5] = -0.9;
		keypad.pollGamepads();
		assert.equal(keypad.currentDown & (1 << keypad.B), 0);
	} finally {
		if (previousNavigator === undefined) {
			delete context.navigator;
		} else {
			context.navigator = previousNavigator;
		}
		if (previousWindow === undefined) {
			delete context.window;
		} else {
			context.window = previousWindow;
		}
	}
});

test("gamepad remapping re-primes after polling errors without capturing held input", () => {
	const previousNavigator = context.navigator;
	const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
	const pad = { index: 0, connected: true, mapping: "standard", buttons, axes: [0, 0] };
	let shouldThrow = false;
	context.navigator = {
		getGamepads() {
			if (shouldThrow) {
				throw new Error("temporary gamepad polling failure");
			}
			return [pad];
		}
	};

	try {
		const keypad = new Keypad();
		keypad.initGamepadRemap("A");
		keypad.pollGamepads();
		buttons[2] = { pressed: true, value: 1 };
		shouldThrow = true;
		keypad.pollGamepads();
		assert.equal(keypad.remappingGamepadId, "A");

		shouldThrow = false;
		keypad.pollGamepads();
		assert.equal(keypad.remappingGamepadId, "A");
		buttons[2] = { pressed: false, value: 0 };
		keypad.pollGamepads();
		buttons[2] = { pressed: true, value: 1 };
		keypad.pollGamepads();
		assert.equal(keypad.gamepadProfiles["index:0"].A.index, 2);
		assert.equal(keypad.remappingGamepadId, "");
	} finally {
		if (previousNavigator === undefined) {
			delete context.navigator;
		} else {
			context.navigator = previousNavigator;
		}
	}
});

test("keyboard and gamepad states combine and release when a pad disconnects", () => {
	const keypad = new Keypad();
	const previousNavigator = context.navigator;
	const buttons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
	const gamepad = { buttons };
	let pads = [gamepad];
	context.navigator = { getGamepads() { return pads; } };

	try {
		keypad.keyboardHandler({
			type: "keydown",
			keyCode: keypad.KEYCODE_A,
			preventDefault() {}
		});
		buttons[keypad.GAMEPAD_B] = { pressed: true, value: 1 };
		keypad.pollGamepads();
		assert.equal(keypad.currentDown & (1 << keypad.A), 0);
		assert.equal(keypad.currentDown & (1 << keypad.B), 0);

		buttons[keypad.GAMEPAD_B] = { pressed: false, value: 0 };
		keypad.pollGamepads();
		assert.equal(keypad.currentDown & (1 << keypad.A), 0);
		assert.notEqual(keypad.currentDown & (1 << keypad.B), 0);

		buttons[keypad.GAMEPAD_B] = { pressed: true, value: 1 };
		keypad.pollGamepads();
		pads = [];
		keypad.pollGamepads();
		assert.equal(keypad.currentDown & (1 << keypad.A), 0);
		assert.notEqual(keypad.currentDown & (1 << keypad.B), 0);

		pads = [gamepad];
		keypad.pollGamepads();
		keypad.gamepadDisconnectHandler(gamepad);
		assert.equal(keypad.currentDown & (1 << keypad.A), 0);
		assert.notEqual(keypad.currentDown & (1 << keypad.B), 0);

		keypad.keyboardHandler({
			type: "keyup",
			keyCode: keypad.KEYCODE_A,
			preventDefault() {}
		});
		assert.equal(keypad.currentDown, 0x03ff);
	} finally {
		if (previousNavigator === undefined) {
			delete context.navigator;
		} else {
			context.navigator = previousNavigator;
		}
	}
});

test("keyboard input releases on browser blur without clearing gamepad input", () => {
	const keypad = new Keypad();
	const previousWindow = context.window;
	const listeners = {};
	context.window = {
		addEventListener(type, listener) {
			listeners[type] = listener;
		}
	};

	try {
		keypad.registerHandlers();
		keypad.setGamepadDown(0x03ff & ~(1 << keypad.B));
		keypad.keyboardHandler({
			type: "keydown",
			keyCode: keypad.KEYCODE_A,
			preventDefault() {}
		});
		assert.equal(keypad.currentDown & (1 << keypad.A), 0);
		assert.equal(keypad.currentDown & (1 << keypad.B), 0);

		listeners.blur();

		assert.notEqual(keypad.currentDown & (1 << keypad.A), 0);
		assert.equal(keypad.currentDown & (1 << keypad.B), 0);
	} finally {
		if (previousWindow === undefined) {
			delete context.window;
		} else {
			context.window = previousWindow;
		}
	}
});

test("hidden pages release all input and skip polling until visible again", () => {
	const keypad = new Keypad();
	const previousWindow = context.window;
	const previousDocument = context.document;
	const previousNavigator = context.navigator;
	const windowListeners = {};
	const documentListeners = {};
	const buttons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
	buttons[keypad.GAMEPAD_A] = { pressed: true, value: 1 };
	const gamepad = { mapping: "standard", buttons };
	context.window = {
		addEventListener(type, listener) {
			windowListeners[type] = listener;
		}
	};
	context.document = {
		hidden: false,
		addEventListener(type, listener) {
			documentListeners[type] = listener;
		}
	};
	context.navigator = { getGamepads() { return [gamepad]; } };

	try {
		keypad.registerHandlers();
		keypad.pollGamepads();
		keypad.keyboardHandler({
			type: "keydown",
			keyCode: keypad.KEYCODE_B,
			preventDefault() {}
		});
		assert.equal(keypad.currentDown & (1 << keypad.A), 0);
		assert.equal(keypad.currentDown & (1 << keypad.B), 0);

		context.document.hidden = true;
		documentListeners.visibilitychange();
		assert.equal(keypad.currentDown, 0x03ff);
		assert.equal(keypad.pollGamepads(), false);
		assert.equal(keypad.currentDown, 0x03ff, "a throttled hidden-page poll cannot restore held input");

		context.document.hidden = false;
		keypad.pollGamepads();
		assert.equal(keypad.currentDown & (1 << keypad.A), 0, "held gamepad input resumes after the page returns");
		assert.notEqual(keypad.currentDown & (1 << keypad.B), 0, "keyboard input stays released");
	} finally {
		if (previousWindow === undefined) {
			delete context.window;
		} else {
			context.window = previousWindow;
		}
		if (previousDocument === undefined) {
			delete context.document;
		} else {
			context.document = previousDocument;
		}
		if (previousNavigator === undefined) {
			delete context.navigator;
		} else {
			context.navigator = previousNavigator;
		}
	}
});

test("BitUnPack SWI expands packed nibbles and applies bias only as specified", () => {
	const { irq, cpu, mmu, base } = softwareInterruptHarness();
	const source = base + 0x100;
	const dest = base + 0x200;
	const info = base + 0x300;
	mmu.store16(info, 2);
	mmu.store8(info + 2, 4);
	mmu.store8(info + 3, 8);
	mmu.store32(info + 4, 0);
	mmu.store8(source, 0x21);
	mmu.store8(source + 1, 0x04);
	cpu.gprs[0] = source;
	cpu.gprs[1] = dest;
	cpu.gprs[2] = info;
	irq.swi(0x10);
	assert.equal(mmu.load32(dest), 0x00040201);
	assert.equal(cpu.gprs[0], source + 2);
	assert.equal(cpu.gprs[1], dest + 4);

	mmu.store32(info + 4, 0x80000010 | 0);
	mmu.store8(source, 0x20);
	cpu.gprs[0] = source;
	cpu.gprs[1] = dest;
	cpu.gprs[2] = info;
	irq.swi(0x10);
	assert.equal(mmu.load32(dest), 0x10141210);
});

test("difference unfilter SWIs reconstruct 8-bit and 16-bit streams", () => {
	const { irq, cpu, mmu, base } = softwareInterruptHarness();
	const source = base + 0x400;
	const dest = base + 0x500;
	mmu.store32(source, 0x480);
	[10, 1, 1, 255].forEach((value, index) => mmu.store8(source + 4 + index, value));
	cpu.gprs[0] = source;
	cpu.gprs[1] = dest;
	irq.swi(0x16);
	assert.deepEqual(Array.from({ length: 4 }, (_, i) => mmu.loadU8(dest + i)), [10, 11, 12, 11]);

	const source16 = base + 0x600;
	const dest16 = base + 0x700;
	mmu.store32(source16, 0x481);
	mmu.store16(source16 + 4, 100);
	mmu.store16(source16 + 6, 2);
	cpu.gprs[0] = source16;
	cpu.gprs[1] = dest16;
	irq.swi(0x18);
	assert.deepEqual(
		[mmu.loadU16(dest16), mmu.loadU16(dest16 + 2)],
		[100, 102]
	);
});

test("Huffman SWI accepts valid 4-bit streams and rejects invalid widths safely", () => {
	const { irq, mmu, base, warnings } = softwareInterruptHarness();
	mmu.store32(base, 0x00000424);
	mmu.store8(base + 4, 1);
	mmu.store8(base + 5, 0xc0);
	mmu.store8(base + 6, 0x0a);
	mmu.store8(base + 7, 0x0b);
	mmu.store32(base + 8, 0);
	irq.huffman(base, base + 0x100);
	assert.equal(mmu.load32(base + 0x100) >>> 0, 0xaaaaaaaa);
	assert.equal(mmu.load32(base + 0x104), 0);

	mmu.store32(base, 0x00000420);
	assert.doesNotThrow(() => irq.huffman(base, base + 0x100));
	assert.match(warnings.at(-1), /Invalid Huffman symbol width: 0/);
});

test("compressed SWI output lengths are treated as unsigned 24-bit values", () => {
	const { irq, base } = softwareInterruptHarness();
	const sentinel = new Error("decompressor read compressed payload");
	const huffmanMmu = {
		load32(address) {
			if (address === base) return 0x80000024;
			if (address === base + 8) throw sentinel;
			return 0;
		},
		loadU8(address) {
			if (address === base + 4) return 1;
			if (address === base + 5) return 0xc0;
			if (address === base + 6) return 0x0a;
			if (address === base + 7) return 0x0b;
			throw sentinel;
		}
	};
	irq.cpu.mmu = huffmanMmu;
	assert.throws(() => irq.huffman(base, base + 0x100), sentinel);
	irq.cpu.mmu = {
		load32() { return 0x80000010; },
		loadU8() { throw sentinel; },
		store8() {},
		store16() {}
	};
	assert.throws(() => irq.lz77(base, base + 0x100, 1), sentinel);
	assert.throws(() => irq.rl(base, base + 0x100, 1), sentinel);
});

test("LZ77 decompression expands literal and overlapping back-reference data", () => {
	const encoded = [0x10, 0x41, 0x42, 0x43, 0x00, 0x02];
	const { irq, mmu, base } = softwareInterruptHarness();
	const source = base + 0x100;
	const dest = base + 0x200;
	mmu.store32(source, (6 << 8) | 0x10);
	encoded.forEach((value, index) => mmu.store8(source + 4 + index, value));

	irq.lz77(source, dest, 1);
	assert.deepEqual(
		Array.from({ length: 6 }, (_, index) => mmu.loadU8(dest + index)),
		[0x41, 0x42, 0x43, 0x41, 0x42, 0x43]
	);

	const vramHarness = softwareInterruptHarness();
	const vram = new VRAM(0x18000);
	vramHarness.mmu.store32(source, (6 << 8) | 0x10);
	encoded.forEach((value, index) =>
		vramHarness.mmu.store8(source + 4 + index, value)
	);
	const loadU8 = vramHarness.mmu.loadU8.bind(vramHarness.mmu);
	const store8 = vramHarness.mmu.store8.bind(vramHarness.mmu);
	const store16 = vramHarness.mmu.store16.bind(vramHarness.mmu);
	vramHarness.mmu.loadU8 = address => {
		if (address >= 0x06000000 && address < 0x06018000) {
			return vram.loadU8(address - 0x06000000);
		}
		return loadU8(address);
	};
	vramHarness.mmu.store8 = (address, value) => {
		if (address >= 0x06000000 && address < 0x06018000) {
			vram.store8(address - 0x06000000, value);
		} else {
			store8(address, value);
		}
	};
	vramHarness.mmu.store16 = (address, value) => {
		if (address >= 0x06000000 && address < 0x06018000) {
			vram.store16(address - 0x06000000, value);
		} else {
			store16(address, value);
		}
	};
	vramHarness.irq.lz77(source, 0x06000000, 2);
	assert.deepEqual(Array.from(vram.buffer.slice(0, 3)), [0x4241, 0x4143, 0x4342]);
});

test("RLUnCompVram preserves an odd final output byte while padding", () => {
	const { irq, mmu, base } = softwareInterruptHarness();
	const source = base + 0x100;
	const dest = 0x06000000;
	const vram = new VRAM(0x18000);
	vram.buffer.fill(0xcccc);
	mmu.store32(source, (5 << 8) | 0x30);
	mmu.store8(source + 4, 4);
	[0x10, 0x20, 0x30, 0x40, 0x50].forEach((value, index) =>
		mmu.store8(source + 5 + index, value)
	);

	const store8 = mmu.store8.bind(mmu);
	const store16 = mmu.store16.bind(mmu);
	mmu.store8 = (address, value) => {
		if (address >= dest && address < dest + 0x18000) {
			vram.store8(address - dest, value);
		} else {
			store8(address, value);
		}
	};
	mmu.store16 = (address, value) => {
		if (address >= dest && address < dest + 0x18000) {
			vram.store16(address - dest, value);
		} else {
			store16(address, value);
		}
	};

	irq.rl(source, dest, 2);
	assert.deepEqual(
		Array.from(vram.buffer.slice(0, 4)),
		[0x2010, 0x4030, 0x0050, 0x0000]
	);
});

test("8-bit difference unfilter packs byte results into VRAM halfwords", () => {
	const { irq, cpu, mmu, base } = softwareInterruptHarness();
	const source = base + 0x800;
	const dest = base + 0x900;
	mmu.store32(source, 0x480);
	[0x34, 0x12, 1, 1].forEach((value, index) => mmu.store8(source + 4 + index, value));
	cpu.gprs[0] = source;
	cpu.gprs[1] = dest;
	irq.swi(0x17);
	assert.deepEqual(
		[mmu.loadU16(dest), mmu.loadU16(dest + 2)],
		[0x4634, 0x4847]
	);
});

test("8-bit difference unfilter advances past a padded final VRAM halfword", () => {
	const { irq, cpu, mmu, base } = softwareInterruptHarness();
	const source = base + 0xa00;
	const dest = base + 0xb00;
	mmu.store32(source, 0x380);
	[0x20, 0x03, 0x04].forEach((value, index) =>
		mmu.store8(source + 4 + index, value)
	);
	cpu.gprs[0] = source;
	cpu.gprs[1] = dest;
	irq.swi(0x17);
	assert.deepEqual([mmu.loadU16(dest), mmu.loadU16(dest + 2)], [0x2320, 0x2727]);
	assert.equal(cpu.gprs[1], dest + 4);
	assert.equal(cpu.gprs[0], source + 8);
});

test("DMA reads and writes VRAM through its mirror while crossing a mirror boundary", () => {
	const mmu = new MMU();
	const vram = recordingMemory();
	mmu.memory = [];
	mmu.memory[mmu.REGION_VRAM] = vram;
	mmu.memory[mmu.REGION_IO] = { registers: [] };
	mmu.DMA_REGISTER = [0, 1, 2, 3];
	mmu.waitstates = mmu.WAITSTATES;
	mmu.waitstatesSeq = mmu.WAITSTATES_SEQ;
	mmu.waitstates32 = mmu.WAITSTATES_32;
	mmu.waitstatesSeq32 = mmu.WAITSTATES_SEQ_32;
	mmu.cpu = { cycles: 0 };
	mmu.core = { WARN() {} };

	mmu.serviceDma(0, {
		enable: true,
		width: 2,
		srcControl: mmu.DMA_INCREMENT,
		dstControl: mmu.DMA_INCREMENT,
		nextCount: 2,
		nextSource: 0x0601fffe,
		nextDest: 0x0601fffe,
		doIrq: false,
		repeat: false,
		count: 2
	});

	assert.deepEqual(vram.reads, [["loadU16", 0x17ffe], ["loadU16", 0]]);
	assert.deepEqual(vram.writes, [["store16", 0x17ffe, 0x17ffe], ["store16", 0, 0]]);
});

test("FIFO DMA converts programmed halfword transfers into four FIFO words", () => {
	const mmu = new MMU();
	const io = new IO();
	const audio = Object.create(Audio.prototype);
	const sourceReads = [];
	const samples = [];
	const sourceWords = [0x10203040, 0x50607080, 0x90a0b0c0, 0xd0e0f000];
	const source = {
		load32(offset) {
			sourceReads.push(offset);
			return sourceWords[offset >> 2];
		},
		invalidatePage() {}
	};

	mmu.memory = [];
	mmu.memory[mmu.REGION_WORKING_RAM] = source;
	mmu.memory[mmu.REGION_IO] = io;
	mmu.DMA_REGISTER = [0, 1, 2, 3];
	mmu.waitstates = mmu.WAITSTATES;
	mmu.waitstatesSeq = mmu.WAITSTATES_SEQ;
	mmu.waitstates32 = mmu.WAITSTATES_32;
	mmu.waitstatesSeq32 = mmu.WAITSTATES_SEQ_32;
	mmu.cpu = { cycles: 0 };
	mmu.core = { WARN() {} };
	io.registers = new Uint16Array(mmu.SIZE_IO >> 1);
	io.audio = {
		appendToFifoA(value) { samples.push(value); },
		appendToFifoB(value) { samples.push(value); }
	};

	audio.cpu = { mmu, irq: { io } };
	audio.core = { WARN() {} };
	audio.dmaA = -1;
	audio.dmaB = -1;

	const dma = {
		enable: true,
		width: 2,
		srcControl: mmu.DMA_INCREMENT,
		dstControl: mmu.DMA_INCREMENT,
		dest: mmu.BASE_IO | io.FIFO_A_LO,
		nextCount: 4,
		nextSource: mmu.BASE_WORKING_RAM,
		nextDest: mmu.BASE_IO | io.FIFO_A_LO,
		doIrq: false,
		repeat: false,
		count: 4
	};

	audio.scheduleFIFODma(1, dma);
	assert.equal(dma.width, 4);
	assert.equal(dma.dstControl, mmu.DMA_FIXED);
	assert.equal(audio.dmaA, 1);

	mmu.serviceDma(1, dma);

	assert.deepEqual(sourceReads, [0, 4, 8, 12]);
	assert.deepEqual(samples, sourceWords);
});

test("Direct Sound FIFO byte and halfword writes preserve untouched lanes", () => {
	const io = new IO();
	io.registers = new Uint16Array(0x200);
	const audio = Object.create(Audio.prototype);
	Object.assign(audio, {
		fifoA: [],
		fifoB: [],
		fifoAWriteBuffer: new Array(8).fill(0),
		fifoBWriteBuffer: new Array(8).fill(0),
		fifoAWriteIndex: 0,
		fifoBWriteIndex: 0,
		fifoASample: 0,
		fifoBSample: 0
	});
	io.audio = audio;

	const fifoAWords = [
		0x11223344,
		0xaabbccdd,
		0x01020304,
		0x11121314,
		0x21222324,
		0x31323334,
		0x41424344,
		0x51525354
	];
	const fifoBWords = [
		0x55667788,
		0x99aabbcc,
		0x01020304,
		0x11121314,
		0x21222324,
		0x31323334,
		0x41424344,
		0x51525354
	];
	for (const value of fifoAWords) {
		io.store32(io.FIFO_A_LO, value);
	}
	for (const value of fifoBWords) {
		io.store32(io.FIFO_B_LO, value);
	}
	assert.equal(audio.fifoAWriteIndex, 0);
	assert.equal(audio.fifoBWriteIndex, 0);
	assert.equal(audio.fifoA.length, 0, "eighth word overruns channel A");
	assert.equal(audio.fifoB.length, 0, "eighth word overruns channel B");

	const signedSample = (byte) => ((byte << 24) >> 24) / 128;
	io.store8(io.FIFO_A_LO, 0x08);
	assert.deepEqual(
		Array.from(audio.fifoA.slice(-4)),
		[0x08, 0x33, 0x22, 0x11].map(signedSample)
	);
	io.store16(io.FIFO_A_HI, 0xbeef);
	assert.deepEqual(
		Array.from(audio.fifoA.slice(-4)),
		[0xdd, 0xcc, 0xef, 0xbe].map(signedSample)
	);
	io.store8(io.FIFO_B_HI + 1, 0x02);
	assert.deepEqual(
		Array.from(audio.fifoB.slice(-4)),
		[0x88, 0x77, 0x66, 0x02].map(signedSample)
	);

	// FIFO reset returns the pointers to slot zero while the ring's old word
	// remains available for the next partial write.
	io.store16(io.SOUNDCNT_HI, 0x8800);
	io.store8(io.FIFO_A_LO + 3, 0x55);
	assert.deepEqual(
		Array.from(audio.fifoA),
		[0x08, 0x33, 0x22, 0x55].map(signedSample)
	);
	assert.equal(audio.fifoAWriteIndex, 1);
});

test("reassigning a DMA channel moves its FIFO association", () => {
	const mmu = new MMU();
	const io = { FIFO_A_LO: 0x0a0, FIFO_B_LO: 0x0a4 };
	const audio = Object.create(Audio.prototype);
	Object.assign(audio, {
		cpu: { mmu, irq: { io } },
		core: { WARN() {} },
		dmaA: 1,
		dmaB: -1
	});

	const dma = { dest: mmu.BASE_IO | io.FIFO_B_LO };
	audio.scheduleFIFODma(1, dma);

	assert.equal(audio.dmaA, -1);
	assert.equal(audio.dmaB, 1);
	assert.equal(dma.dstControl, mmu.DMA_FIXED);
	assert.equal(dma.width, 4);
});

test("disabled FIFO request channels stay armed for later reconfiguration", () => {
	const mmu = new MMU();
	const io = { FIFO_A_LO: 0x0a0 };
	for (const dma of [
		{
			enable: false,
			timing: mmu.DMA_TIMING_CUSTOM,
			dest: mmu.BASE_IO | io.FIFO_A_LO
		},
		{
			enable: true,
			timing: mmu.DMA_TIMING_NOW,
			dest: mmu.BASE_WORKING_IRAM
		},
	]) {
		let serviceCalls = 0;
		const audio = Object.create(Audio.prototype);
		Object.assign(audio, {
			cpu: { mmu, irq: { io } },
			core: {
				irq: { dma: [null, dma] },
				mmu: { serviceDma() { ++serviceCalls; } }
			},
			dmaA: 1,
			fifoA: new Array(12).fill(0),
			fifoASample: 0
		});

		audio.sampleFifoA();

		assert.equal(serviceCalls, 0);
		assert.equal(audio.dmaA, 1);
		assert.equal(audio.fifoA.length, 8);
	}

	const audio = Object.create(Audio.prototype);
	const dma = {
		enable: true,
		timing: mmu.DMA_TIMING_CUSTOM,
		dest: mmu.BASE_IO | 0x0a4
	};
	let serviceCalls = 0;
	Object.assign(audio, {
		cpu: { mmu, irq: { io: { FIFO_A_LO: 0x0a0, FIFO_B_LO: 0x0a4 } } },
		core: {
			irq: { dma: [null, dma] },
			mmu: { serviceDma() { ++serviceCalls; } }
		},
		dmaA: 1,
		dmaB: 2,
		fifoA: new Array(12).fill(0),
		fifoASample: 0
	});
	audio.scheduleFIFODma(1, dma);
	audio.sampleFifoA();
	assert.equal(serviceCalls, 0);
	assert.equal(audio.dmaA, -1);
	assert.equal(audio.dmaB, 1);
});

test("Direct Sound FIFO requests can trigger DMA to a non-FIFO destination", () => {
	const mmu = new MMU();
	const dma = {
		enable: true,
		timing: mmu.DMA_TIMING_CUSTOM,
		width: 2,
		srcControl: mmu.DMA_INCREMENT,
		dstControl: mmu.DMA_INCREMENT,
		dest: mmu.BASE_WORKING_IRAM,
		nextDest: mmu.BASE_WORKING_IRAM
	};
	const serviceCalls = [];
	const audio = Object.create(Audio.prototype);
	Object.assign(audio, {
		cpu: {
			mmu,
			irq: { io: { FIFO_A_LO: 0x0a0, FIFO_B_LO: 0x0a4 } }
		},
		core: {
			irq: { dma: [null, dma] },
			mmu: {
				serviceDma(number, info) {
					serviceCalls.push([number, info.nextCount, info.dest, info.nextDest]);
				}
			}
		},
		dmaA: 1,
		dmaB: 2,
		fifoA: new Array(12).fill(0),
		fifoAInternal: [],
		fifoASample: 0
	});

	audio.scheduleFIFODma(1, dma);
	assert.equal(dma.width, 4);
	assert.equal(dma.dstControl, mmu.DMA_FIXED);
	assert.equal(dma.dest, mmu.BASE_WORKING_IRAM);
	audio.sampleFifoA();

	assert.deepEqual(serviceCalls, [[1, 4, mmu.BASE_WORKING_IRAM, mmu.BASE_WORKING_IRAM]]);
});

test("Direct Sound FIFO DMA waits for four empty ring words", () => {
	const mmu = new MMU();
	for (const [channel, fifoAddress] of [["A", 0x0a0], ["B", 0x0a4]]) {
		for (const initialLength of [12, 16]) {
			const dmaNumber = channel === "A" ? 1 : 2;
			const io = { FIFO_A_LO: 0x0a0, FIFO_B_LO: 0x0a4 };
			const dma = {
				enable: true,
				timing: mmu.DMA_TIMING_CUSTOM,
				dest: mmu.BASE_IO | fifoAddress
			};
			const audio = Object.create(Audio.prototype);
			let serviceCalls = 0;
			let levelAtRequest = null;
			const fifoKey = "fifo" + channel;
			Object.assign(audio, {
				cpu: { mmu, irq: { io } },
				core: {
					irq: { dma: [null, null, null] },
					mmu: {
						serviceDma() {
							++serviceCalls;
							levelAtRequest = audio[fifoKey].length;
							audio[fifoKey].push(...new Array(16).fill(0));
						}
					}
				},
				dmaA: channel === "A" ? dmaNumber : -1,
				dmaB: channel === "B" ? dmaNumber : -1,
				[fifoKey]: Array.from(
					{ length: initialLength },
					(_, index) => (index + 1) / 32
				),
				["fifo" + channel + "Sample"]: 0
			});
			audio.core.irq.dma[dmaNumber] = dma;

			audio["sampleFifo" + channel]();
			if (initialLength === 12) {
				assert.equal(serviceCalls, 1, `channel ${channel}, three queued words`);
				assert.equal(levelAtRequest, 12);
				assert.equal(audio[fifoKey].length, 24);
				assert.equal(audio["fifo" + channel + "Sample"], 1 / 32);
			} else {
				assert.equal(serviceCalls, 0, `channel ${channel}, four queued words`);
				assert.equal(audio[fifoKey].length, 12);
				audio["sampleFifo" + channel]();
				assert.equal(serviceCalls, 1, `channel ${channel}, low-water request`);
				assert.equal(levelAtRequest, 12);
				assert.equal(audio[fifoKey].length, 28);
				assert.equal(audio["fifo" + channel + "Sample"], 2 / 32);
			}

			audio["sampleFifo" + channel]();
			assert.equal(serviceCalls, 1, `channel ${channel}: no repeated refill`);
		}
	}
});

test("timer overflow services Direct Sound DMA at the FIFO low-water mark", () => {
	const mmu = new MMU();
	const io = new IO();
	const irq = new IRQ();
	const audio = Object.create(Audio.prototype);
	const sourceReads = [];
	const sourceWords = [0x10203040, 0x50607080, 0x90a0b0c0, 0xd0e0f000];
	const source = {
		load32(offset) {
			sourceReads.push(offset);
			return sourceWords[offset >> 2];
		},
		invalidatePage() {}
	};
	const cpu = { cycles: 0, irq };
	const dma = {
		enable: true,
		timing: mmu.DMA_TIMING_CUSTOM,
		srcControl: mmu.DMA_INCREMENT,
		dstControl: mmu.DMA_INCREMENT,
		width: 2,
		repeat: true,
		doIrq: false,
		count: 4,
		nextCount: 4,
		nextSource: mmu.BASE_WORKING_RAM,
		nextDest: mmu.BASE_IO | io.FIFO_A_LO,
		source: mmu.BASE_WORKING_RAM,
		dest: mmu.BASE_IO | io.FIFO_A_LO
	};

	mmu.memory = [];
	mmu.memory[mmu.REGION_WORKING_RAM] = source;
	mmu.memory[mmu.REGION_IO] = io;
	mmu.DMA_REGISTER = [0, 1, 2, 3];
	mmu.waitstates = mmu.WAITSTATES;
	mmu.waitstatesSeq = mmu.WAITSTATES_SEQ;
	mmu.waitstates32 = mmu.WAITSTATES_32;
	mmu.waitstatesSeq32 = mmu.WAITSTATES_SEQ_32;
	mmu.cpu = cpu;
	mmu.core = { WARN(message) { assert.fail(message); } };
	io.registers = new Uint16Array(mmu.SIZE_IO >> 1);
	io.audio = audio;
	io.cpu = { mmu, irq };
	irq.cpu = cpu;
	irq.io = io;
	irq.dma = [
		{ enable: false },
		dma,
		{ enable: false },
		{ enable: false }
	];
	irq.audio = audio;
	irq.timers = [
		{
			reload: 0xff00,
			oldReload: 0,
			countUp: false,
			enable: true,
			doIrq: false
		},
		{ enable: false, countUp: false },
		{ enable: false, countUp: false },
		{ enable: false, countUp: false }
	];
	Object.assign(audio, {
		cpu: { mmu, irq: { io } },
		core: { irq, mmu },
		enabled: true,
		enableChannelA: true,
		soundTimerA: 0,
		dmaA: 1,
		dmaB: -1,
		fifoA: Array.from({ length: 16 }, (_, index) => (index + 1) / 32),
		fifoB: [],
		fifoAInternal: [],
		fifoBInternal: [],
		fifoAWriteBuffer: new Array(8).fill(0),
		fifoBWriteBuffer: new Array(8).fill(0),
		fifoAWriteIndex: 0,
		fifoBWriteIndex: 0,
		fifoASample: 0,
		fifoBSample: 0
	});
	audio.scheduleFIFODma(1, dma);

	irq.processTimerOverflow(0, 0);
	assert.deepEqual(sourceReads, []);
	assert.equal(audio.fifoA.length, 12);
	assert.equal(audio.fifoASample, 1 / 32);

	cpu.cycles = 100;
	irq.processTimerOverflow(0, 100);
	assert.deepEqual(sourceReads, [0, 4, 8, 12]);
	assert.equal(audio.fifoASample, 2 / 32);
	assert.equal(audio.fifoA.length, 28);
	assert.ok(cpu.cycles > 100, "the FIFO DMA transfer stalls the emulated CPU");
});

test("local renderer VRAM mirrors high addresses without out-of-range reads", () => {
	const vram = new context.GameBoyAdvanceVRAMTest(0x18000);
	vram.store16(0x10000, 0x55aa);
	vram.store16(0x18000, 0x1234);
	vram.store16(0x20000, 0xabcd);

	assert.equal(vram.loadU16(0x10000), 0x1234);
	assert.equal(vram.loadU16(0), 0xabcd);
});

test("software renderer save states preserve palette, VRAM, and derived OAM", async () => {
	const source = new Renderer();
	source.clear(new MMU());
	source.palette.store16(0, 0x1234);
	source.palette.store16(0x200, 0x5678);
	source.vram.store16(0x1fffe, 0x9abc);
	source.oam.store16(0, 5);
	source.oam.store16(2, 0x23);
	source.oam.store16(4, 0x1401);
	const restoreSnapshot = source.freeze(undefined, true);
	assert.equal(Object.prototype.toString.call(restoreSnapshot.palette), "[object ArrayBuffer]");
	assert.equal(Object.prototype.toString.call(restoreSnapshot.vram), "[object ArrayBuffer]");
	source.vram.store16(0x1fffe, 0);
	source.defrost(restoreSnapshot);
	assert.equal(source.vram.loadU16(0x17ffe), 0x9abc);

	const serialized = Serializer.serialize(source.freeze());
	const state = Serializer.deserealizeStream(
		new DataView(await serialized.arrayBuffer()),
		new Pointer()
	);
	const restored = new Renderer();
	restored.clear(new MMU());
	restored.defrost(state);

	assert.equal(restored.palette.colors[0][0], 0x1234);
	assert.equal(restored.palette.colors[1][0], 0x5678);
	assert.equal(restored.vram.loadU16(0x17ffe), 0x9abc);
	assert.equal(restored.oam.objs[0].y, 5);
	assert.equal(restored.oam.objs[0].x, 0x23);
	assert.equal(restored.oam.objs[0].tileBase, 1);

	const legacy = new Renderer();
	legacy.clear(new MMU());
	legacy.palette.store16(0, 0x4321);
	legacy.vram.store16(0, 0x8765);
	legacy.defrost({});
	assert.equal(legacy.palette.colors[0][0], 0x4321);
	assert.equal(legacy.vram.loadU16(0), 0x8765);
});

test("software renderer memories rotate unaligned 32-bit reads like the GBA bus", () => {
	const mmu = new MMU();
	const vram = new context.GameBoyAdvanceVRAMTest(0x18000);
	const oam = new OAM(0x400);
	const palette = new Palette();
	const bytes = [0x11, 0x22, 0x33, 0x44];
	new Uint8Array(vram.buffer.buffer).set(bytes, 0x100);
	new Uint8Array(vram.buffer.buffer).set(bytes, 0x10000);
	new Uint8Array(oam.buffer.buffer).set(bytes, 0x100);
	palette.store16(0x100, 0x2211);
	palette.store16(0x102, 0x4433);
	mmu.memory = [];
	mmu.memory[mmu.REGION_PALETTE_RAM] = palette;
	mmu.memory[mmu.REGION_VRAM] = vram;
	mmu.memory[mmu.REGION_OAM] = oam;

	const bases = [0x05000100, 0x06000100, 0x07000100];
	const expected = [0x44332211, 0x11443322, 0x22114433, 0x33221144];
	for (const base of bases) {
		for (let byteOffset = 0; byteOffset < 4; ++byteOffset) {
			assert.equal(mmu.load32(base + byteOffset), expected[byteOffset]);
		}
	}
	assert.equal(mmu.load32(0x06018001), expected[1]);
});

test("software renderer memories align unaligned 32-bit writes like the GBA bus", () => {
	const directMemories = [
		new Palette(),
		new context.GameBoyAdvanceVRAMTest(0x18000),
		new OAM(0x400)
	];
	const value = 0xa1b2c3d4;
	for (const memory of directMemories) {
		memory.store32(0x102, value);
		assert.equal(memory.load32(0x100), value | 0);
		assert.equal(memory.load32(0x104), 0);
	}

	const mmu = new MMU();
	mmu.memory = [];
	mmu.memory[mmu.REGION_PALETTE_RAM] = new Palette();
	mmu.memory[mmu.REGION_VRAM] = new context.GameBoyAdvanceVRAMTest(0x18000);
	mmu.memory[mmu.REGION_OAM] = new OAM(0x400);

	for (const base of [0x05000100, 0x06000100, 0x07000100]) {
		mmu.store32(base + 2, value);
		assert.equal(mmu.load32(base), value | 0);
		assert.equal(mmu.load32(base + 4), 0);
	}
});

test("odd halfword reads use ARM7 rotation and signed-byte behavior", () => {
	const mmu = new MMU();
	const bios = new BIOSView(new ArrayBuffer(0x4000));
	const ram = new MemoryBlock(0x40000, 9);
	const io = new IO();
	const palette = new Palette();
	const vram = new context.GameBoyAdvanceVRAMTest(0x18000);
	const oam = new OAM(0x400);
	io.registers = new Uint16Array(mmu.SIZE_IO >> 1);
	io.registers[io.POSTFLG >> 1] = 0x8011;
	io.video = { readDisplayStat() { return 0x2211; }, vcount: 0x4433 };
	assert.equal(io.loadU8(io.VCOUNT), 0x33);
	assert.equal(io.loadU8(io.VCOUNT + 1), 0x44);
	new Uint8Array(bios.buffer).set([0x11, 0x80], 0x100);
	new Uint8Array(ram.buffer).set([0x11, 0x80], 0x100);
	palette.store16(0x100, 0x8011);
	new Uint8Array(vram.buffer.buffer).set([0x11, 0x80], 0x100);
	new Uint8Array(oam.buffer.buffer).set([0x11, 0x80], 0x100);
	mmu.memory = [];
	mmu.memory[mmu.REGION_BIOS] = bios;
	mmu.memory[mmu.REGION_IO] = io;
	mmu.memory[mmu.REGION_WORKING_RAM] = ram;
	mmu.memory[mmu.REGION_PALETTE_RAM] = palette;
	mmu.memory[mmu.REGION_VRAM] = vram;
	mmu.memory[mmu.REGION_OAM] = oam;

	for (const base of [
		0x00000100,
		0x02000100,
		0x04000300,
		0x05000100,
		0x06000100,
		0x07000100
	]) {
		assert.equal(mmu.loadU16(base), 0x8011);
		assert.equal(mmu.loadU16(base + 1), 0x11000080);
		assert.equal(mmu.load16(base), -32751);
		assert.equal(mmu.load16(base + 1), -128);
	}
	assert.deepEqual(
		[0, 1, 2, 3].map((offset) => mmu.load32(0x04000004 + offset)),
		[0x44332211, 0x11443322, 0x22114433, 0x33221144]
	);
	const workerVram = new MemoryProxy({ memoryDirtied() {} }, 0x18000, 13);
	workerVram.blocks[0].view.setUint8(0x100, 0x11);
	workerVram.blocks[0].view.setUint8(0x101, 0x80);
	mmu.memory[mmu.REGION_VRAM] = workerVram;
	assert.equal(mmu.loadU16(0x06000101), 0x11000080);
	assert.equal(mmu.load16(0x06000101), -128);

	const sramMmu = saveMemoryMmu("SRAM_V");
	sramMmu.store8(0x0e000101, 0x80);
	assert.equal(sramMmu.loadU16(0x0e000101) >>> 0, 0x80000080);
	assert.equal(sramMmu.load16(0x0e000101), -128);
});

test("worker-backed VRAM accesses stay within allocated memory blocks", () => {
	const mmu = new MMU();
	const vram = new MemoryProxy({ memoryDirtied() {} }, 0x18000, 13);
	mmu.memory = [];
	mmu.memory[mmu.REGION_VRAM] = vram;

	mmu.store16(0x06018000, 0xbeef);
	assert.equal(mmu.loadU16(0x06010000), 0xbeef);
	assert.equal(mmu.loadU16(0x06020000), 0);
});

test("OAM ignores byte writes in both render paths", () => {
	const oam = new OAM(0x400);
	oam.store8(0, 0xff);
	assert.equal(oam.buffer[0], 0);
	assert.equal(oam.objs[0].disable, 1);

	const proxy = new MemoryProxy({ memoryDirtied() {} }, 0x400, 0, true);
	proxy.store8(0, 0xff);
	assert.equal(proxy.blocks[0].loadU16(0), 0);
});

test("reserved OBJ shape codes do not render with stale dimensions", () => {
	const oam = new OAM(0x400);
	const obj = oam.objs[0];

	oam.store16(0, 0);
	assert.equal(obj.disable, 0);
	assert.equal(obj.cachedWidth, 8);

	oam.store16(0, 0xc000);
	assert.equal(obj.disable, 1);
	assert.equal(obj.cachedWidth, 8);

	oam.store16(0, 0x4000);
	assert.equal(obj.disable, 0);
	assert.equal(obj.cachedWidth, 16);
});

test("prohibited display modes do not crash rendering or disable BG2 after recovery", () => {
	for (const mode of [6, 7]) {
		const renderer = new Renderer();
		renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
		renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
		renderer.palette.store16(0, 0x03e0);
		renderer.writeDisplayControl(mode | 0x0400);

		assert.equal(renderer.bg[2].enabled, false);
		assert.doesNotThrow(() => renderer.drawScanline(0));
		assert.equal(renderer.pixelData.data[1], 248);

		renderer.writeDisplayControl(0x0080 | 0x0400);
		assert.equal(renderer.bg[2].enabled, 0x0400);
		assert.equal(typeof renderer.bg[2].drawScanline, "function");
	}
});

function renderPixel(renderer, oldStencil, oldColor, incomingMask, incomingColor) {
	const backing = {
		color: new Uint16Array([oldColor]),
		stencil: new Uint8Array([oldStencil])
	};
	const layer = {};
	Renderer.pushPixel.call(
		layer,
		null,
		null,
		renderer,
		incomingColor,
		0,
		0,
		backing,
		incomingMask,
		true
	);
	return { color: backing.color[0], stencil: backing.stencil[0] };
}

test("plain background pixel fast path preserves compositor ordering", () => {
	const scenarios = [
		{ oldStencil: 0, mask: 0x01, expectedColor: 0x1234 },
		{
			oldStencil: 0x80 | 0x01 | (1 << 1),
			mask: 0x01 | (1 << 1),
			expectedColor: 0x1234
		},
		{
			oldStencil: 0x80 | 0x01,
			mask: 0x01 | (1 << 1),
			expectedColor: 0x4321
		},
		{
			oldStencil: 0x80 | (1 << 1),
			mask: 0x01 | (1 << 1),
			expectedColor: 0x4321
		}
	];

	for (const scenario of scenarios) {
		function draw(useFastPath) {
			const renderer = new Renderer();
			renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
			renderer.writeBlendControl(0);
			// Force the original compositor for the reference result while leaving
			// the actual blend registers disabled.
			renderer.hasBlendTargets = !useFastPath;
			let windowChecks = 0;
			let blendChecks = 0;
			const windowRegionAt = renderer.windowRegionAt.bind(renderer);
			renderer.windowRegionAt = (...args) => {
				++windowChecks;
				return windowRegionAt(...args);
			};
			renderer.setBlendEnabled = () => ++blendChecks;
			const backing = {
				color: new Uint16Array([0x4321]),
				stencil: new Uint8Array([scenario.oldStencil])
			};
			Renderer.pushPixel.call(
				{ multipalette: false },
				renderer.LAYER_BG0,
				{},
				renderer,
				0x1234,
				0,
				0,
				backing,
				scenario.mask,
				true
			);
			return { ...backing, windowChecks, blendChecks };
		}

		const fast = draw(true);
		const reference = draw(false);
		assert.deepEqual(
			{ color: fast.color[0], stencil: fast.stencil[0] },
			{ color: reference.color[0], stencil: reference.stencil[0] }
		);
		assert.equal(fast.color[0], scenario.expectedColor);
		assert.equal(fast.windowChecks, 0);
		assert.equal(fast.blendChecks, 0);
		assert.ok(reference.windowChecks > 0);
		assert.ok(reference.blendChecks > 0);
	}
});

test("software renderer packed-pixel fast path preserves RGBA byte order and alpha", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	const data = new Uint8ClampedArray(240 * 160 * 4);
	renderer.setBacking({ data });
	renderer.vcount = 0;
	renderer.scanline.stencil.fill(renderer.WRITTEN_MASK);
	renderer.scanline.color.fill(0x7c1f);
	renderer.scanline.color[1] = 0x03e0;
	renderer.scanline.stencil[2] = 0;
	renderer.palette.store16(0, 0x001f);

	renderer.finishScanline(renderer.scanline);

	assert.deepEqual(Array.from(data.subarray(0, 12)), [
		248, 0, 248, 255,
		0, 248, 0, 255,
		248, 0, 0, 255
	]);
});

test("scanline preparation fills stencil and unadjusted-color buffers", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.palette.store16(0, 0x1234);
	renderer.target2[renderer.LAYER_BACKDROP] = renderer.TARGET2_MASK;
	renderer.scanline.stencil.fill(0);
	renderer.scanline.unadjustedColor.fill(0);
	const backdropColor = renderer.palette.colors[0][0];

	renderer.prepareScanline(renderer.scanline);

	assert.ok(
		renderer.scanline.stencil.every(
			(value) => value === renderer.TARGET2_MASK
		)
	);
	assert.ok(
		renderer.scanline.unadjustedColor.every(
			(value) => value === backdropColor
		)
	);
});

test("window selection gives WIN0, then WIN1, OBJWIN, and outside priority", () => {
	const renderer = new Renderer();
	Object.assign(renderer, {
		win0: true,
		win1: true,
		objwin: true,
		win0Left: 10,
		win0Right: 30,
		win0Top: 5,
		win0Bottom: 20,
		win1Left: 20,
		win1Right: 40,
		win1Top: 10,
		win1Bottom: 30
	});

	assert.equal(renderer.windowRegionAt(25, 15, renderer.OBJWIN_MASK), 0);
	assert.equal(renderer.windowRegionAt(35, 15, renderer.OBJWIN_MASK), 1);
	assert.equal(renderer.windowRegionAt(5, 15, renderer.OBJWIN_MASK), 3);
	assert.equal(renderer.windowRegionAt(50, 15, 0), 2);
});

test("window edges wrap across screen boundaries on both axes", () => {
	const renderer = new Renderer();
	renderer.writeWin0H(0xE60A);
	renderer.writeWin0V(0x960A);
	renderer.win0 = true;

	assert.equal(renderer.windowRegionAt(5, 5, 0), 0);
	assert.equal(renderer.windowRegionAt(235, 5, 0), 0);
	assert.equal(renderer.windowRegionAt(5, 155, 0), 0);
	assert.equal(renderer.windowRegionAt(235, 155, 0), 0);
	assert.equal(renderer.windowRegionAt(100, 5, 0), 2);
	assert.equal(renderer.windowRegionAt(5, 80, 0), 2);
	assert.equal(renderer.windowRegionAt(100, 80, 0), 2);
});

test("normal and empty window ranges keep inclusive-start exclusive-end edges", () => {
	const renderer = new Renderer();
	renderer.win0 = true;
	renderer.writeWin0H(0x0A1E);
	renderer.writeWin0V(0x0514);

	assert.equal(renderer.windowRegionAt(10, 5, 0), 0);
	assert.equal(renderer.windowRegionAt(29, 19, 0), 0);
	assert.equal(renderer.windowRegionAt(30, 19, 0), 2);
	assert.equal(renderer.windowRegionAt(10, 20, 0), 2);

	renderer.writeWin0H(0x1414);
	assert.equal(renderer.windowRegionAt(20, 10, 0), 2);
});

test("OBJ-window pixels build coverage even when WINOUT hides OBJ", () => {
	const renderer = new Renderer();
	Object.assign(renderer, {
		vcount: 0,
		blendMode: 0,
		target1: new Array(6).fill(0),
		target2: new Array(6).fill(0),
		windows: Array.from({ length: 4 }, () => ({
			enabled: new Array(6).fill(false),
			special: false
		})),
		setBlendEnabled() {}
	});
	const layer = { multipalette: false };
	const backing = {
		color: new Uint16Array([0x7fff]),
		stencil: new Uint8Array(1)
	};

	Renderer.pushPixel.call(
		layer,
		renderer.LAYER_OBJ,
		{ palette: 0 },
		renderer,
		1,
		0,
		0,
		backing,
		renderer.OBJWIN_MASK,
		false
	);

	assert.equal(backing.stencil[0] & renderer.OBJWIN_MASK, renderer.OBJWIN_MASK);
	assert.equal(backing.stencil[0] & renderer.WRITTEN_MASK, 0);
	assert.equal(backing.color[0], 0x7fff);
});

test("scanline window cache includes OBJ-window coverage before drawing layers", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.writeDisplayControl(0x9000);
	renderer.writeWinOut(0x0100);
	renderer.writeBlendControl(0);
	renderer.setBacking({
		data: new Uint8ClampedArray(
		renderer.HORIZONTAL_PIXELS * renderer.VERTICAL_PIXELS * 4
		)
	});
	renderer.objwinLayer.drawScanline = (backing) => {
		backing.stencil[0] |= renderer.OBJWIN_MASK;
	};
	const bgLayer = {
		index: renderer.LAYER_BG0,
		enabled: true,
		bg: false,
		drawScanline(backing) {
			for (let x = 0; x < 2; ++x) {
				Renderer.pushPixel.call(
					{},
					renderer.LAYER_BG0,
					null,
					renderer,
					0x001f,
					0,
					x,
					backing,
					renderer.BACKGROUND_MASK,
					true
				);
			}
		}
	};
	renderer.drawLayers = [renderer.objwinLayer, bgLayer];

	renderer.drawScanline(0);

	assert.equal(renderer.scanline.color[0], 0x001f);
	assert.equal(renderer.scanline.color[1], 0);
	assert.equal(renderer.windowRegionCache, null);
});

test("window-clipped mosaic text backgrounds start from the snapped scroll tile", () => {
	const scenarios = [
		{ scroll: 7, start: 11, expected: [248, 0, 0] },
		{ scroll: 250, start: 10, expected: [0, 0, 248] }
	];

	for (const scenario of scenarios) {
		const renderer = new Renderer();
		renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
		renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
		renderer.writeDisplayControl(0x0100 | 0x2000);
		renderer.writeBackgroundControl(0, 0x0044);
		renderer.writeBackgroundHOffset(0, scenario.scroll);
		renderer.writeWinIn(0x0001);
		renderer.writeWin0H((scenario.start << 8) | (scenario.start + 10));
		renderer.writeMosaic(0x000F);
		renderer.palette.store16(0x002, 0x001F);
		renderer.palette.store16(0x004, 0x03E0);
		renderer.palette.store16(0x006, 0x7C00);
		renderer.vram.store16(0, 0);
		renderer.vram.store16(2, 1);
		renderer.vram.store16(4, 2);
		renderer.vram.store16(62, 31);
		renderer.vram.store32(0x4000, 0x11111111);
		renderer.vram.store32(0x4040, 0x22222222);
		renderer.vram.store32(0x43E0, 0x33333333);

		renderer.drawScanline(0);

		const pixel = scenario.start * 4;
		assert.deepEqual(
			Array.from(renderer.pixelData.data.slice(pixel, pixel + 3)),
			scenario.expected,
			`incorrect mosaic tile for scroll ${scenario.scroll}`
		);
	}
});

test("8bpp text backgrounds prefetch the correct tile half at a clipped start", () => {
	function render(scroll, start, useWindow, hflip = false) {
		const renderer = new Renderer();
		renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
		renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
		renderer.writeDisplayControl(useWindow ? 0x2100 : 0x0100);
		renderer.writeBackgroundControl(0, 0x0880);
		renderer.writeBackgroundHOffset(0, scroll);
		if (useWindow) {
			renderer.writeWin0H((start << 8) | (start + 2));
			renderer.writeWin0V(1);
			renderer.writeWinIn(1);
			renderer.writeWinOut(0);
		}
		renderer.palette.store16(0x004, 0x001F);
		renderer.palette.store16(0x006, 0x001F);
		renderer.palette.store16(0x00C, 0x03E0);
		renderer.palette.store16(0x010, 0x7C00);
		renderer.vram.store16(0x4000, hflip ? 0x0400 : 0);
		renderer.vram.store32(0, 0x04030201);
		renderer.vram.store32(4, 0x08070605);

		renderer.drawScanline(0);
		return renderer.scanline.color[start];
	}

	assert.equal(render(5, 0, false), 0x03E0);
	assert.equal(render(4, 1, true), 0x03E0);
	assert.equal(render(0, 0, false, true), 0x7C00);
});

test("clipped 4bpp text background spans match the full scanline", () => {
	function render(scroll, windowStart) {
		const renderer = new Renderer();
		renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
		renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
		renderer.writeDisplayControl(0x0100 | (windowStart === null ? 0 : 0x2000));
		renderer.writeBackgroundControl(0, 0x0100);
		renderer.writeBackgroundHOffset(0, scroll);
		if (windowStart !== null) {
			renderer.writeWin0H((windowStart << 8) | (windowStart + 24));
			renderer.writeWin0V(0x00A0);
			renderer.writeWinIn(0x0001);
		}
		for (let index = 0; index < 16; ++index) {
			renderer.palette.store16(index * 2, (index * 0x421) & 0x7fff);
		}
		for (let tile = 1; tile <= 4; ++tile) {
			for (let word = 0; word < 8; ++word) {
				renderer.vram.store32(
					tile * 32 + word * 4,
					(0x76543210 ^ ((tile & 0xF) * 0x11111111)) >>> 0
				);
			}
		}
		for (let column = 0; column < 32; ++column) {
			renderer.vram.store16(0x0800 + column * 2, (column % 4) + 1);
		}
		renderer.drawScanline(0);
		return renderer.scanline.color;
	}

	for (const scroll of [0, 1, 3, 7, 255, 511]) {
		const full = render(scroll, null);
		for (let start = 0; start <= 216; ++start) {
			const clipped = render(scroll, start);
			for (let x = start; x < start + 24; ++x) {
				assert.equal(
					clipped[x],
					full[x],
					`scroll=${scroll}, clipped start=${start}, x=${x}`
				);
			}
		}
	}
});

test("clipped 8bpp text background spans match across tile and map wraps", () => {
	function render(scroll, windowStart) {
		const renderer = new Renderer();
		renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
		renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
		renderer.writeDisplayControl(0x0100 | (windowStart === null ? 0 : 0x2000));
		renderer.writeBackgroundControl(0, 0x0180);
		renderer.writeBackgroundHOffset(0, scroll);
		if (windowStart !== null) {
			renderer.writeWin0H((windowStart << 8) | (windowStart + 24));
			renderer.writeWin0V(0x00A0);
			renderer.writeWinIn(0x0001);
		}
		for (let index = 0; index < 256; ++index) {
			renderer.palette.store16(index * 2, (index * 0x421) & 0x7fff);
		}
		for (let tile = 1; tile <= 4; ++tile) {
			for (let row = 0; row < 8; ++row) {
				renderer.vram.store32(
					tile * 64 + row * 8,
					0x04030201 ^ (tile * 0x11111111)
				);
				renderer.vram.store32(
					tile * 64 + row * 8 + 4,
					0x08070605 ^ (tile * 0x11111111)
				);
			}
		}
		for (let column = 0; column < 32; ++column) {
			renderer.vram.store16(0x0800 + column * 2, (column % 4) + 1);
		}
		renderer.drawScanline(0);
		return renderer.scanline.color;
	}

	for (const scroll of [0, 1, 3, 7, 255, 511]) {
		const full = render(scroll, null);
		for (let start = 0; start <= 216; ++start) {
			const clipped = render(scroll, start);
			for (let x = start; x < start + 24; ++x) {
				assert.equal(
					clipped[x],
					full[x],
					`scroll=${scroll}, clipped start=${start}, x=${x}`
				);
			}
		}
	}
});

test("text BG scrolling selects the correct screen blocks for large maps", () => {
	function makeRenderer(size, hOffset, vOffset, entries) {
		const renderer = new Renderer();
		renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
		renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
		renderer.writeDisplayControl(0x0100);
		renderer.writeBackgroundControl(0, 0x0100 | (size << 14));
		renderer.writeBackgroundHOffset(0, hOffset);
		renderer.writeBackgroundVOffset(0, vOffset);
		const colors = [0, 0x001f, 0x03e0, 0x7c00, 0x7c1f];
		for (let tile = 1; tile <= 4; ++tile) {
			renderer.palette.store16(tile * 2, colors[tile]);
			for (let row = 0; row < 8; ++row) {
				renderer.vram.store32(tile * 32 + row * 4, 0x11111111 * tile);
			}
		}
		for (const [address, tile] of entries) {
			renderer.vram.store16(address, tile);
		}
		return renderer;
	}

	const horizontal = makeRenderer(1, 255, 0, [
		[0x083e, 1],
		[0x1000, 2]
	]);
	horizontal.drawScanline(0);
	assert.equal(horizontal.scanline.color[0], 0x001f);
	assert.equal(horizontal.scanline.color[1], 0x03e0);

	const vertical = makeRenderer(2, 0, 255, [
		[0x0fc0, 1],
		[0x1000, 3]
	]);
	vertical.drawScanline(0);
	assert.equal(vertical.scanline.color[0], 0x001f);
	vertical.drawScanline(1);
	assert.equal(vertical.scanline.color[0], 0x7c00);

	const large = makeRenderer(3, 255, 255, [
		[0x0ffe, 1],
		[0x17c0, 2],
		[0x183e, 3],
		[0x2000, 4]
	]);
	assert.equal(large.bg[0].screenBase, 0x800);
	assert.equal(large.bg[0].size, 3);
	large.drawScanline(0);
	assert.equal(large.scanline.color[0], 0x001f);
	assert.equal(large.scanline.color[1], 0x03e0);
	large.drawScanline(1);
	assert.equal(large.scanline.color[0], 0x7c00);
	assert.equal(large.scanline.color[1], 0x7c1f);
});

test("real OBJ-window sprites mask the following scanline layers", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.writeDisplayControl(0x9100);
	renderer.writeWinOut(0x0100);
	renderer.writeBlendControl(0);
	renderer.setBacking({
		data: new Uint8ClampedArray(
			renderer.HORIZONTAL_PIXELS * renderer.VERTICAL_PIXELS * 4
		)
	});

	// OBJ 0 is an 8x8 OBJ-window sprite at the origin. Give its first row
	// nontransparent indices so it creates coverage during the normal path.
	renderer.oam.store16(0, 0x0800);
	renderer.oam.store16(2, 0);
	renderer.oam.store16(4, 0);
	renderer.vram.store32(0x10000, 0x11111111);

	const bgLayer = {
		index: renderer.LAYER_BG0,
		enabled: true,
		bg: false,
		drawScanline(backing) {
			for (const x of [0, 8]) {
				Renderer.pushPixel.call(
					{},
					renderer.LAYER_BG0,
					null,
					renderer,
					0x001f,
					0,
					x,
					backing,
					renderer.BACKGROUND_MASK,
					true
				);
			}
		}
	};
	renderer.drawLayers = [renderer.objwinLayer, bgLayer];

	renderer.drawScanline(0);

	assert.equal(renderer.scanline.stencil[0] & renderer.OBJWIN_MASK, renderer.OBJWIN_MASK);
	assert.equal(renderer.scanline.color[0], 0x001f);
	assert.equal(renderer.scanline.stencil[8] & renderer.WRITTEN_MASK, 0);
});

test("transparent OBJ-window priority promotion respects OAM and OBJ priority", () => {
	function resultingPriority(selectedIndex, selectedPriority, windowIndex, windowPriority) {
		const renderer = new Renderer();
		renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
		renderer.objIndex[0] = selectedIndex;
		renderer.objPriority[0] = selectedPriority;
		renderer.objMode[0] = 0x10;
		renderer.objPriorityPass = "objwin";
		Renderer.pushPixel.call(
			{
				index: windowIndex,
				priority: windowPriority,
				multipalette: false,
				mode: renderer.OBJWIN_MASK
			},
			renderer.LAYER_OBJ,
			{ palette: 0 },
			renderer,
			0,
			0,
			0,
			{ color: new Uint16Array(1), stencil: new Uint8Array(1) },
			renderer.OBJWIN_MASK,
			false
		);
		return {
			priority: renderer.objPriority[0],
			mode: renderer.objMode[0]
		};
	}

	assert.deepEqual(resultingPriority(0, 2, 1, 0), { priority: 0, mode: 0x10 });
	assert.deepEqual(resultingPriority(1, 2, 0, 0), { priority: 2, mode: 0x10 });
	assert.deepEqual(resultingPriority(0, 2, 1, 2), { priority: 2, mode: 0x10 });
});

test("transparent OBJ-window pixels can promote a later OBJ over the BG", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.writeDisplayControl(0x9100);
	renderer.writeBackgroundControl(0, 1);
	renderer.writeWinOut(0x0011);
	renderer.writeBlendControl(0);
	renderer.palette.store16(2, 0x03e0);
	renderer.palette.store16(0x202, 0x7c00);
	renderer.vram.store16(0, 1);
	renderer.vram.store32(32, 0x11111111);
	renderer.vram.store32(0x10000, 0x11111111);
	renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });

	// OBJ 0 is an opaque, lower-priority sprite. OBJ 1 is an OBJ-window sprite
	// with a transparent texel and higher priority. Hardware carries that
	// transparent OBJ-window priority through the sprite buffer.
	renderer.oam.store16(0, 0);
	renderer.oam.store16(2, 0);
	renderer.oam.store16(4, 0x0800);
	renderer.oam.store16(8, 0x0800);
	renderer.oam.store16(10, 0);
	renderer.oam.store16(12, 1);
	for (let i = 2; i < 128; ++i) {
		renderer.oam.store16(i * 8, 0x0200);
	}

	renderer.drawScanline(0);

	assert.equal(renderer.scanline.color[0], 0x7c00);
});

test("prohibited OBJ mode does not generate OBJ-window coverage", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.writeDisplayControl(0x9100);
	renderer.writeWinOut(0x0100);
	renderer.writeBlendControl(0);
	renderer.setBacking({
		data: new Uint8ClampedArray(
			renderer.HORIZONTAL_PIXELS * renderer.VERTICAL_PIXELS * 4
		)
	});

	// OBJ mode 3 is prohibited. A nontransparent texel must not turn it into
	// an OBJ-window pixel that reveals BG0 inside the OBJ window.
	renderer.oam.store16(0, 0x0c00);
	renderer.oam.store16(2, 0);
	renderer.oam.store16(4, 0);
	renderer.vram.store32(0x10000, 0x11111111);

	const bgLayer = {
		index: renderer.LAYER_BG0,
		enabled: true,
		bg: false,
		drawScanline(backing) {
			Renderer.pushPixel.call(
				{},
				renderer.LAYER_BG0,
				null,
				renderer,
				0x001f,
				0,
				0,
				backing,
				renderer.BACKGROUND_MASK,
				true
			);
		}
	};
	renderer.drawLayers = [renderer.objwinLayer, bgLayer];

	renderer.drawScanline(0);

	assert.equal(renderer.scanline.stencil[0] & renderer.OBJWIN_MASK, 0);
	assert.equal(renderer.scanline.stencil[0] & renderer.WRITTEN_MASK, 0);
	assert.equal(renderer.scanline.color[0], 0);
});

test("window masks clip layers and gate raw-pixel brightness effects", () => {
	const renderer = new Renderer();
	Object.assign(renderer, {
		vcount: 0,
		win0: true,
		win1: false,
		objwin: false,
		win0Left: 0,
		win0Right: 8,
		win0Top: 0,
		win0Bottom: 1,
		blendMode: 2,
		target1: [renderer.TARGET1_MASK, 0, 0, 0, 0, 0],
		target2: new Array(6).fill(0),
		windows: Array.from({ length: 4 }, () => ({
			enabled: new Array(6).fill(false),
			special: false
		})),
		palette: {
			adjustColor(color) { return color + 1; },
			accessColor() { return 0; },
			mix() { return 0; }
		},
		setBlendEnabled() {}
	});
	renderer.windows[0].special = false;
	renderer.windows[2].enabled[renderer.LAYER_BG0] = true;
	renderer.windows[2].special = true;
	const layer = {};
	function drawAt(x) {
		const backing = {
			color: new Uint16Array(16),
			stencil: new Uint8Array(16)
		};
		Renderer.pushPixel.call(
			layer,
			renderer.LAYER_BG0,
			null,
			renderer,
			7,
			0,
			x,
			backing,
			renderer.BACKGROUND_MASK,
			true
		);
		return backing;
	}

	const clipped = drawAt(4);
	const outside = drawAt(10);
	assert.equal(clipped.stencil[4] & renderer.WRITTEN_MASK, 0);
	assert.equal(outside.color[10], 8);
	assert.notEqual(outside.stencil[10] & renderer.WRITTEN_MASK, 0);
});

test("scanline rendering applies window clipping and brightness to bitmap pixels", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.writeDisplayControl(0x2403);
	renderer.writeWin0H(0x0008);
	renderer.writeWin0V(0x0001);
	renderer.writeWinIn(0x0004);
	renderer.writeWinOut(0x0024);
	renderer.writeBlendControl(0x0084);
	renderer.writeBlendY(16);
	for (let x = 0; x < renderer.HORIZONTAL_PIXELS; ++x) {
		renderer.vram.store16(x << 1, 0x0010);
	}
	const data = new Uint8ClampedArray(
		renderer.HORIZONTAL_PIXELS * renderer.VERTICAL_PIXELS * 4
	);
	renderer.setBacking({ data });
	renderer.drawScanline(0);

	const inside = 4 * 4;
	const outside = 10 * 4;
	assert.deepEqual(Array.from(data.slice(inside, inside + 3)), [128, 0, 0]);
	assert.deepEqual(Array.from(data.slice(outside, outside + 3)), [248, 248, 248]);
});

test("mode 5 selects the second framebuffer at the correct VRAM address", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
	renderer.writeDisplayControl(0x0415);
	renderer.vram.store16(0x0000, 0x001F);
	renderer.vram.store16(0xA000, 0x03E0);
	renderer.vram.store16(0x14000, 0x7C00);

	renderer.drawScanline(0);

	assert.equal(renderer.scanline.color[0], 0x03E0);
});

test("forced blank paints only the current scanline white", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	const width = renderer.HORIZONTAL_PIXELS;
	const height = renderer.VERTICAL_PIXELS;
	renderer.pixelData = { data: new Uint8ClampedArray(width * height * 4) };
	renderer.forcedBlank = 1;
	const y = 7;

	renderer.drawScanline(y);

	const rowStart = y * width * 4;
	assert.ok(
		renderer.pixelData.data
			.slice(rowStart, rowStart + width * 4)
			.every((value) => value === 0xff)
	);
	assert.ok(renderer.pixelData.data.slice(0, rowStart).every((value) => value === 0));
	assert.equal(renderer.vcount, y);
});

test("mode 4 palette index zero is transparent to lower-priority objects", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.writeDisplayControl(0x1404);
	renderer.palette.store16(0, 0x1234);
	renderer.palette.store16(0x202, 0x7c00);
	renderer.vram.store32(0x14000, 0x11111111);
	renderer.oam.store16(0, 0);
	renderer.oam.store16(2, 0);
	renderer.oam.store16(4, 0x0400 | 512);
	renderer.setBacking({
		data: new Uint8ClampedArray(
			renderer.HORIZONTAL_PIXELS * renderer.VERTICAL_PIXELS * 4
		)
	});

	renderer.drawScanline(0);

	assert.equal(renderer.scanline.color[0], 0x7c00);
	assert.ok(renderer.scanline.stencil[0] & renderer.WRITTEN_MASK);
	assert.equal(
		renderer.scanline.stencil[0] & renderer.BACKGROUND_MASK,
		0
	);
});

test("zero-index text-background pixels reveal a lower-priority background", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
	renderer.writeDisplayControl(0x0300);
	renderer.writeBackgroundControl(0, 0x0100);
	renderer.writeBackgroundControl(1, 0x0205);
	renderer.palette.store16(2, 0x001f);
	for (let row = 0; row < 8; ++row) {
		renderer.vram.store32(0x4000 + row * 4, 0x11111111);
	}

	renderer.drawScanline(0);

	assert.equal(renderer.scanline.color[0], 0x001f);
	assert.equal(renderer.scanline.color[7], 0x001f);
});

test("bitmap modes hide OBJ tiles below tile 512", () => {
	for (const mode of [3, 4, 5]) {
		for (const multipalette of [false, true]) {
			for (const tile of [0, 511]) {
				const renderer = new Renderer();
				renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
				renderer.writeDisplayControl(0x1000 | mode);
				renderer.palette.store16(0, 0x03e0);
				renderer.palette.store16(0x202, 0x7c00);
				const alignedTile = multipalette ? tile & 0x03fe : tile;
				renderer.vram.store32(
					0x10000 + (alignedTile << 5),
					0x11111111
				);
				renderer.oam.store16(0, multipalette ? 0x2000 : 0);
				renderer.oam.store16(2, 0);
				renderer.oam.store16(4, 0x0400 | tile);
				renderer.setBacking({
					data: new Uint8ClampedArray(
						renderer.HORIZONTAL_PIXELS * renderer.VERTICAL_PIXELS * 4
					)
				});

				renderer.drawScanline(0);

				const description = `mode ${mode}, ${multipalette ? "8bpp" : "4bpp"}, tile ${tile}`;
				assert.equal(renderer.pixelData.data[0], 0, description);
				assert.equal(renderer.pixelData.data[1], 248, description);
				assert.equal(renderer.pixelData.data[2], 0, description);
			}
		}
	}
});

test("affine bitmap modes sample the floored x and y texel separately", () => {
	for (const mode of [3, 4, 5]) {
		const renderer = new Renderer();
		renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
		renderer.writeDisplayControl(0x0400 | mode);
		const bg = renderer.bg[2];
		bg.dx = 1.5;
		bg.dy = 0;
		bg.sx = 0.5;
		bg.sy = 0.5;
		if (mode === 3) {
			renderer.vram.store16(2 * 2, 3);
		} else if (mode === 4) {
			renderer.vram.store16(2, 1);
			renderer.palette.store16(2, 3);
		} else {
			renderer.vram.store16(2 * 2, 3);
		}

		renderer.setBacking({
			data: new Uint8ClampedArray(
				renderer.HORIZONTAL_PIXELS * renderer.VERTICAL_PIXELS * 4
			)
		});
		renderer.drawScanline(0);
		assert.equal(renderer.scanline.color[1], 3, `mode ${mode}`);
	}
});

test("mode 4 unscaled affine rows preserve pixels at fractional origins and window edges", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.writeDisplayControl(0x2c04);
	renderer.writeWin0H((5 << 8) | 10);
	renderer.writeWin0V(0x00a0);
	renderer.writeWinIn(0x0000);
	renderer.writeWinOut(0x0004);
	const bg = renderer.bg[2];
	bg.dx = 1;
	bg.dy = 0;
	bg.sx = 0.5;
	bg.sy = 37.75;
	for (let i = 0; i < 256; ++i) {
		renderer.palette.store16(
			i << 1,
			((i * 3) & 0x1f) | (((i * 5) & 0x1f) << 5) | (((i * 7) & 0x1f) << 10)
		);
	}
	const bitmap = new Uint8Array(renderer.vram.buffer.buffer, 0, 240 * 160);
	for (let i = 0; i < bitmap.length; ++i) {
		bitmap[i] = (i % 255) + 1;
	}
	renderer.setBacking({
		data: new Uint8ClampedArray(240 * 160 * 4)
	});
	assert.equal(renderer.backgroundMode, 4);
	assert.ok(renderer.bg[2].enabled);
	assert.equal(renderer.forcedBlank, 0);
	assert.equal(renderer.bg[2].drawScanline, renderer.drawScanlineBGMode4);
	const sourceX = bg.sx;
	const sourceY = bg.sy;

	renderer.drawScanline(0);
	const row = Math.floor(sourceY);
	const win0Backdrop = renderer.palette.colors[0][0];
	const expand = (color) => [
		(color & 0x1f) << 3,
		(color & 0x3e0) >> 2,
		(color & 0x7c00) >> 7
	];
	for (let x = 0; x < renderer.HORIZONTAL_PIXELS; ++x) {
		const insideDisabledWindow = x >= 5 && x < 10;
		const localX = Math.floor(x + sourceX);
		const index =
			!insideDisabledWindow &&
			row >= 0 &&
			row < renderer.VERTICAL_PIXELS &&
			localX >= 0 &&
			localX < renderer.HORIZONTAL_PIXELS
				? bitmap[row * renderer.HORIZONTAL_PIXELS + localX]
				: 0;
		const expected = expand(
			index ? renderer.palette.colors[0][index] : win0Backdrop
		);
		const pixelOffset = x * 4;
		assert.deepEqual(
			Array.from(renderer.pixelData.data.slice(pixelOffset, pixelOffset + 3)),
			expected,
			`pixel ${x}`
		);
	}
});

test("mode 4 unscaled affine rows honor the selected framebuffer page", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.writeDisplayControl(0x0414);
	renderer.bg[2].dx = 1;
	renderer.bg[2].dy = 0;
	renderer.palette.store16(2, 0x001f);
	renderer.palette.store16(4, 0x03e0);
	const vram = new Uint8Array(renderer.vram.buffer.buffer);
	vram[0] = 2;
	vram[0xa000] = 1;
	renderer.setBacking({
		data: new Uint8ClampedArray(240 * 160 * 4)
	});

	renderer.drawScanline(0);

	assert.deepEqual(
		Array.from(renderer.pixelData.data.slice(0, 3)),
		[248, 0, 0]
	);
});

test("affine BG reference coordinates use signed 28-bit registers", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.writeBackgroundRefX(2, 0x08000000);
	renderer.writeBackgroundRefY(2, 0x0fffffff);

	assert.equal(renderer.bg[2].refx, -0x80000);
	assert.equal(renderer.bg[2].sx, -0x80000);
	assert.equal(renderer.bg[2].refy, -1 / 256);
	assert.equal(renderer.bg[2].sy, -1 / 256);
});

test("IO affine reference writes agree across word and halfword accesses", () => {
	const registers = [
		["BG2X_LO", 2, "x"],
		["BG2Y_LO", 2, "y"],
		["BG3X_LO", 3, "x"],
		["BG3Y_LO", 3, "y"]
	];
	const values = [0, 0x00000100, 0x07ffff00, 0x08000000, 0x0fffff00, 0xffffffff];

	for (const [registerName, bgIndex, axis] of registers) {
		for (const value of values) {
			const makeHarness = () => {
				const io = new IO();
				io.registers = new Uint16Array(0x200);
				const renderer = new Renderer();
				renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
				io.video = { renderPath: renderer };
				return { io, renderer };
			};
			const { io: halves, renderer: halfRenderer } = makeHarness();
			const { io: word, renderer: wordRenderer } = makeHarness();
			const offset = halves[registerName];
			halves.store16(offset, value & 0xffff);
			halves.store16(offset + 2, value >>> 16);
			word.store32(word[registerName], value);

			const property = axis == "x" ? "refx" : "refy";
			assert.equal(
				halfRenderer.bg[bgIndex][property],
				wordRenderer.bg[bgIndex][property],
				`${registerName} value 0x${value.toString(16)}`
			);
		}
	}
});

test("affine BG reference coordinates advance while disabled or forced blank", () => {
	for (const forcedBlank of [false, true]) {
		const renderer = new Renderer();
		renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
		renderer.writeDisplayControl(
			2 | (forcedBlank ? 0x0480 : 0)
		);
		renderer.bg[2].sx = 10;
		renderer.bg[2].sy = 20;
		renderer.bg[2].dmx = 2;
		renderer.bg[2].dmy = -1;
		renderer.bg[3].sx = -5;
		renderer.bg[3].sy = 7;
		renderer.bg[3].dmx = 0.5;
		renderer.bg[3].dmy = 1.5;
		renderer.setBacking({
			data: new Uint8ClampedArray(240 * 160 * 4)
		});

		renderer.drawScanline(0);

		assert.equal(renderer.bg[2].sx, 12, `BG2 sx, forcedBlank=${forcedBlank}`);
		assert.equal(renderer.bg[2].sy, 19, `BG2 sy, forcedBlank=${forcedBlank}`);
		assert.equal(renderer.bg[3].sx, -4.5, `BG3 sx, forcedBlank=${forcedBlank}`);
		assert.equal(renderer.bg[3].sy, 8.5, `BG3 sy, forcedBlank=${forcedBlank}`);
	}
});

test("affine BG reference origins reload when a frame finishes", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	const origins = [
		{ refx: 12.25, refy: -5.5, dmx: 0.5, dmy: 1 },
		{ refx: -7.75, refy: 18.125, dmx: -0.25, dmy: 0.75 }
	];
	for (let i = 0; i < origins.length; ++i) {
		Object.assign(renderer.bg[i + 2], origins[i]);
	}

	for (let y = 0; y < renderer.VERTICAL_PIXELS; ++y) {
		renderer.advanceAffineReferencePoints();
	}
	assert.notEqual(renderer.bg[2].sx, origins[0].refx);
	assert.notEqual(renderer.bg[3].sy, origins[1].refy);

	renderer.finishDraw({ finishDraw() {} });
	for (let i = 0; i < origins.length; ++i) {
		assert.equal(renderer.bg[i + 2].sx, origins[i].refx);
		assert.equal(renderer.bg[i + 2].sy, origins[i].refy);
	}
});

test("an affine reference write in H-Blank sets the next line origin directly", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.writeDisplayControl(0x0402);
	renderer.writeBackgroundControl(2, 0);
	renderer.writeBackgroundRefX(2, 10 * 256);
	renderer.bg[2].dx = 0;
	renderer.bg[2].dy = 0;
	renderer.bg[2].dmx = 2;
	renderer.bg[2].dmy = 0;
	renderer.setBacking({
		data: new Uint8ClampedArray(240 * 160 * 4)
	});
	const mapX = [];
	renderer.accessMapMode1 = (_base, _size, x, _yBase, out) => {
		mapX.push(x);
		out.tile = 0;
	};
	renderer.vram.loadU8 = () => 1;
	renderer.bg[2].pushPixel = () => {};

	renderer.drawScanline(0);
	assert.equal(mapX[0], 10);
	assert.equal(renderer.bg[2].sx, 12);

	// Model an H-Blank write after line 0 has advanced its internal origin.
	renderer.writeBackgroundRefX(2, 50 * 256);
	renderer.drawScanline(1);
	assert.equal(mapX[240], 50);
	assert.equal(renderer.bg[2].sx, 52);
});

test("negative fractional affine tile coordinates wrap from the map edge", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.writeDisplayControl(0x0402);
	renderer.writeBackgroundControl(2, 0x2000);
	const bg = renderer.bg[2];
	bg.dx = 0;
	bg.dy = 0;
	bg.sx = -0.5;
	bg.sy = 0;
	const mapX = [];
	renderer.accessMapMode1 = (base, size, x, yBase, out) => {
		mapX.push(x);
		out.tile = 0;
	};
	renderer.vram.loadU8 = () => 1;
	bg.pushPixel = () => {};
	bg.drawScanline(renderer.scanline, bg, 0, 1);

	assert.deepEqual(mapX, [127]);
});

test("window-clipped affine backgrounds preserve absolute screen coordinates", () => {
	function render(mode, clipped, mosaic) {
		const renderer = new Renderer();
		renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
		renderer.writeDisplayControl(
			0x0400 | mode | (clipped ? 0x2000 : 0)
		);
		renderer.writeBackgroundControl(
			2,
			0x0100 | 0x0004 | (mode === 2 ? 0x2000 : 0) | (mosaic ? 0x0040 : 0)
		);
		renderer.writeMosaic(0x0024);
		if (clipped) {
			renderer.writeWin0H((13 << 8) | 181);
			renderer.writeWin0V(0x00a0);
			renderer.writeWinIn(0x0004);
		}

		const bg = renderer.bg[2];
		bg.dx = -1.5;
		bg.dy = 0.625;
		bg.dmx = 0.375;
		bg.dmy = -0.25;
		bg.sx = 37.25;
		bg.sy = -12.5;
		for (let i = 0; i < 256; ++i) {
			renderer.palette.store16(i * 2, (i * 0x421) & 0x7fff);
		}
		if (mode === 2) {
			for (let tile = 0; tile < 256; ++tile) {
				for (let word = 0; word < 16; ++word) {
					renderer.vram.store32(
						0x4000 + tile * 64 + word * 4,
						((tile + word) * 0x01010101) >>> 0
					);
				}
			}
			for (let entry = 0; entry < 256; ++entry) {
				renderer.vram.store16(0x0800 + entry * 2, entry & 0xff);
			}
		} else {
			for (let i = 0; i < 0x14000; i += 2) {
				renderer.vram.store16(i, (i * 37) & 0xffff);
			}
		}
		renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
		renderer.drawScanline(2);
		return renderer.scanline.color;
	}

	for (const mode of [2, 3, 4, 5]) {
		for (const mosaic of [false, true]) {
			const full = render(mode, false, mosaic);
			const clipped = render(mode, true, mosaic);
			for (let x = 13; x < 181; ++x) {
				assert.equal(
					clipped[x],
					full[x],
					`mode=${mode}, mosaic=${mosaic}, x=${x}`
				);
			}
		}
	}
});

test("semi-transparent OBJ blending suppresses brightness on both targets", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.writeDisplayControl(0x1100);
	renderer.writeBackgroundControl(0, 0);
	renderer.writeBlendControl(0x01d1);
	renderer.writeBlendAlpha(0x0808);
	renderer.writeBlendY(8);
	renderer.palette.store16(2, 0x0010);
	renderer.palette.store16(0x202, 0x001f);
	renderer.vram.store16(0, 1);
	renderer.vram.store32(32, 0x11111111);
	renderer.vram.store32(0x10000, 0x11111111);
	renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
	renderer.oam.store16(0, 0x0400);
	renderer.oam.store16(2, 0);
	renderer.oam.store16(4, 0);
	for (let i = 1; i < 128; ++i) {
		renderer.oam.store16(i * 8, 0x0200);
	}

	renderer.drawScanline(0);

	// The background's raw red value (16) is the second target. The semi-OBJ
	// forces alpha blending, so its 50% fade must not darken that target first.
	assert.equal(renderer.scanline.color[0], 0x0017);
});

test("palette alpha mix fixed-point path matches all GBA coefficient and channel pairs", () => {
	const palette = new Palette();
	for (let a = 0; a <= 16; ++a) {
		for (let b = 0; b <= 16; ++b) {
			for (let top = 0; top <= 31; ++top) {
				for (let bottom = 0; bottom <= 31; ++bottom) {
					const topColor = top | (top << 5) | (top << 10);
					const bottomColor = bottom | (bottom << 5) | (bottom << 10);
					const channel = Math.min(
						Math.floor((a * top + b * bottom) / 16),
						31
					);
					const expected = channel | (channel << 5) | (channel << 10);
					assert.equal(
						palette.mix(a / 16, topColor, b / 16, bottomColor),
						expected
					);
				}
			}
		}
	}

	const topColor = 0x6B5A;
	const bottomColor = 0x2D13;
	const channel = (color, shift) => (color >> shift) & 0x1F;
	const expected = [0, 5, 10].reduce((result, shift) => {
		const mixed = Math.min(
			0.3 * channel(topColor, shift) + 0.7 * channel(bottomColor, shift),
			31
		);
		return result | (mixed << shift);
	}, 0);
	assert.equal(palette.mix(0.3, topColor, 0.7, bottomColor), expected);
});

test("semi-transparent OBJ alpha blends against the backdrop second target", () => {
	for (const mode of [0, 1, 2, 3]) {
		const renderer = new Renderer();
		renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
		renderer.writeDisplayControl(0x1000);
		renderer.writeBlendControl(0x2010 | (mode << 6));
		renderer.writeBlendAlpha(0x0808);
		renderer.writeBlendY(8);
		renderer.palette.store16(0, 0x0010);
		renderer.palette.store16(0x202, 0x001f);
		renderer.vram.store32(0x10000, 0x11111111);
		renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
		renderer.oam.store16(0, 0x0400);
		renderer.oam.store16(2, 0);
		renderer.oam.store16(4, 0);
		for (let i = 1; i < 128; ++i) {
			renderer.oam.store16(i * 8, 0x0200);
		}

		renderer.drawScanline(0);

		// Backdrop red 16 is selected as target 2; the semitransparent OBJ red
		// 31 must alpha blend with it in every BLDCNT effect mode.
		assert.equal(renderer.scanline.color[0], 0x0017, `mode=${mode}`);
		assert.equal(renderer.pixelData.data[0], 184, `output mode=${mode}`);
	}
});

test("semi-transparent OBJ stays opaque when no second target is selected", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.writeDisplayControl(0x1000);
	renderer.writeBlendControl(0x00d0);
	renderer.writeBlendAlpha(0x0808);
	renderer.writeBlendY(8);
	renderer.palette.store16(0x202, 0x001f);
	renderer.vram.store32(0x10000, 0x11111111);
	renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
	renderer.oam.store16(0, 0x0400);
	renderer.oam.store16(2, 0);
	renderer.oam.store16(4, 0);
	for (let i = 1; i < 128; ++i) {
		renderer.oam.store16(i * 8, 0x0200);
	}

	renderer.drawScanline(0);

	// With no selected second target, semi-transparency has nothing to mix
	// against. The independent OBJ brightness effect still applies.
	assert.equal(renderer.scanline.color[0], 0x000f);
});

test("semi-transparent OBJ pixels force alpha blending over a second target", () => {
	const renderer = new Renderer();
	const blendCalls = [];
	Object.assign(renderer, {
		vcount: 0,
		blendMode: 2,
		blendA: 0.5,
		blendB: 0.5,
		target1: new Array(6).fill(0),
		target2: new Array(6).fill(0),
		windows: Array.from({ length: 4 }, () => ({
			enabled: new Array(6).fill(true),
			special: true
		})),
		palette: {
			accessColor() { return 0x7c00; },
			mix(a, top, b, bottom) {
				blendCalls.push([a, top, b, bottom]);
				return 0x1234;
			}
		},
		setBlendEnabled(...args) { blendCalls.push(args); }
	});
	const backing = {
		color: new Uint16Array([0x001f]),
		stencil: new Uint8Array([
			renderer.WRITTEN_MASK |
				renderer.TARGET2_MASK |
				renderer.BACKGROUND_MASK |
				(1 << 1)
		])
	};
	Renderer.pushPixel.call(
		{ multipalette: false, mode: 0x10 },
		renderer.LAYER_OBJ,
		{ palette: 0 },
		renderer,
		1,
		0,
		0,
		backing,
		0,
		false
	);

	assert.equal(backing.color[0], 0x1234);
	assert.deepEqual(blendCalls.at(-1), [0.5, 0x7c00, 0.5, 0x001f]);
});

test("semi-transparent OBJ alpha blending uses unadjusted colors in reverse layer order", () => {
	const renderer = new Renderer();
	const bgColors = new Array(0x100).fill(0);
	const objColors = new Array(0x100).fill(0);
	bgColors[1] = 0x0010;
	objColors[1] = 0x001f;
	Object.assign(renderer, {
		vcount: 0,
		blendMode: 3,
		blendA: 0.75,
		blendB: 0.25,
		target1: new Array(6).fill(0),
		target2: new Array(6).fill(0),
		windows: Array.from({ length: 4 }, () => ({
			enabled: new Array(6).fill(true),
			special: true
		})),
		palette: {
			colors: [bgColors, objColors],
			accessColor() { return 0x0008; },
			mix(a, top, b, bottom) {
				const r = Math.min(a * (top & 0x1f) + b * (bottom & 0x1f), 0x1f);
				const g = Math.min(a * ((top >> 5) & 0x1f) + b * ((bottom >> 5) & 0x1f), 0x1f);
				const blue = Math.min(a * ((top >> 10) & 0x1f) + b * ((bottom >> 10) & 0x1f), 0x1f);
				return r | (g << 5) | (blue << 10);
			}
		},
		setBlendEnabled() {}
	});
	renderer.target2[renderer.LAYER_BG0] = renderer.TARGET2_MASK;
	const backing = {
		color: new Uint16Array([0x001f]),
		unadjustedColor: new Uint16Array([0x001f]),
		stencil: new Uint8Array([
			renderer.WRITTEN_MASK | renderer.TARGET1_MASK
		])
	};
	Renderer.pushPixel.call(
		{ multipalette: false, mode: 0 },
		renderer.LAYER_BG0,
		{},
		renderer,
		1,
		0,
		0,
		backing,
		renderer.TARGET2_MASK | renderer.BACKGROUND_MASK | (1 << 1),
		false
	);

	// The existing OBJ is the first target (31); the incoming BG is the second
	// target (16), even though its displayed brightness lookup returns 8.
	assert.equal(backing.color[0], 0x001b);
	assert.equal(backing.unadjustedColor[0], 0x001b);
});

test("renderer gives OBJ pixels priority over BG pixels at the same level", () => {
	const renderer = new Renderer();
	Object.assign(renderer, {
		blendMode: 0,
		alphaEnabled: false,
		target1: new Array(6).fill(0),
		target2: new Array(6).fill(0),
		palette: { accessColor() {}, mix() {} },
		setBlendEnabled() {}
	});
	const priority = 2 << 1;
	const written = renderer.WRITTEN_MASK;
	const bg = renderer.BACKGROUND_MASK;
	const bgPixel = 0x03e0;
	const objPixel = 0x001f;

	assert.equal(
		renderPixel(renderer, written | priority | bg, bgPixel, priority, objPixel).color,
		objPixel
	);
	assert.equal(
		renderPixel(renderer, written | priority, objPixel, priority | bg, bgPixel).color,
		objPixel
	);
	assert.equal(
		renderPixel(renderer, written | priority, objPixel, priority, bgPixel).color,
		objPixel
	);
	assert.equal(
		renderPixel(renderer, written | priority | bg, bgPixel, priority | bg, objPixel).color,
		objPixel
	);
});

test("lower-numbered backgrounds win equal-priority ties", () => {
	function render(bg0Priority, bg1Priority) {
		const renderer = new Renderer();
		renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
		renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
		renderer.writeDisplayControl(0x0100 | 0x0200);
		renderer.writeBackgroundControl(0, 0x0100 | bg0Priority);
		renderer.writeBackgroundControl(1, 0x0200 | 0x0004 | bg1Priority);
		renderer.palette.store16(0x002, 0x001f);
		renderer.palette.store16(0x004, 0x03e0);
		renderer.vram.store16(0x0800, 0);
		renderer.vram.store16(0x1000, 0);
		for (let row = 0; row < 8; ++row) {
			renderer.vram.store32(row * 4, 0x11111111);
			renderer.vram.store32(0x4000 + row * 4, 0x22222222);
		}

		renderer.drawScanline(0);
		return renderer.scanline.color[0];
	}

	assert.equal(render(0, 0), 0x001f, "BG0 wins a priority tie with BG1");
	assert.equal(render(1, 0), 0x03e0, "priority beats BG number");
});

test("lower OAM index wins when OBJ pixels have equal priority", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
	renderer.writeDisplayControl(0x1000);
	renderer.palette.store16(0x202, 0x001f);
	renderer.palette.store16(0x204, 0x03e0);
	for (let row = 0; row < 8; ++row) {
		renderer.vram.store32(0x10000 + row * 4, 0x11111111);
		renderer.vram.store32(0x10020 + row * 4, 0x22222222);
	}
	renderer.oam.store16(0, 0);
	renderer.oam.store16(2, 0);
	renderer.oam.store16(4, 0);
	renderer.oam.store16(8, 0);
	renderer.oam.store16(10, 0);
	renderer.oam.store16(12, 1);

	renderer.drawScanline(0);

	assert.equal(renderer.pixelData.data[0], 248);
	assert.equal(renderer.pixelData.data[1], 0);
});

test("higher OBJ priority wins when a later OAM entry overlaps", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
	renderer.writeDisplayControl(0x1000);
	renderer.palette.store16(0x202, 0x001f);
	renderer.palette.store16(0x204, 0x03e0);
	for (let row = 0; row < 8; ++row) {
		renderer.vram.store32(0x10000 + row * 4, 0x11111111);
		renderer.vram.store32(0x10020 + row * 4, 0x22222222);
	}
	renderer.oam.store16(0, 0);
	renderer.oam.store16(2, 0);
	renderer.oam.store16(4, 1 << 10);
	renderer.oam.store16(8, 0);
	renderer.oam.store16(10, 0);
	renderer.oam.store16(12, 1);

	renderer.drawScanline(0);

	assert.equal(renderer.pixelData.data[0], 0);
	assert.equal(renderer.pixelData.data[1], 248);
});

test("OBJ ordering uses the latched priority values for the current scanline", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
	renderer.writeDisplayControl(0x1000);
	renderer.palette.store16(0x202, 0x001f);
	renderer.palette.store16(0x204, 0x03e0);
	for (let row = 0; row < 8; ++row) {
		renderer.vram.store32(0x10000 + row * 4, 0x11111111);
		renderer.vram.store32(0x10020 + row * 4, 0x22222222);
	}
	renderer.oam.store16(0, 0);
	renderer.oam.store16(2, 0);
	renderer.oam.store16(4, 2 << 10);
	renderer.oam.store16(8, 0);
	renderer.oam.store16(10, 0);
	renderer.oam.store16(12, 1 << 10 | 1);

	renderer.drawScanline(0);
	// This live OAM write must not change the priority comparison until line 2.
	renderer.oam.store16(4, 0);
	renderer.drawScanline(1);

	assert.equal(renderer.pixelData.data[240 * 4], 0);
	assert.equal(renderer.pixelData.data[240 * 4 + 1], 248);
	assert.equal(renderer.pixelData.data[240 * 4 + 2], 0);
});

test("higher-priority later OBJ shows above BG when the earlier OBJ is behind BG", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
	renderer.writeDisplayControl(0x1100);
	renderer.writeBackgroundControl(0, 0x0005);
	renderer.vram.store16(0, 0);
	renderer.vram.store32(0x4000, 0x11111111);
	renderer.vram.store32(0x10000, 0x11111111);
	renderer.vram.store32(0x10020, 0x22222222);
	renderer.palette.store16(0x002, 0x7c00);
	renderer.palette.store16(0x202, 0x001f);
	renderer.palette.store16(0x204, 0x03e0);
	renderer.oam.store16(0, 0);
	renderer.oam.store16(2, 0);
	renderer.oam.store16(4, 2 << 10);
	renderer.oam.store16(8, 0);
	renderer.oam.store16(10, 0);
	renderer.oam.store16(12, 1);

	renderer.drawScanline(0);

	assert.equal(renderer.pixelData.data[0], 0);
	assert.equal(renderer.pixelData.data[1], 248);
	assert.equal(renderer.pixelData.data[2], 0);
});

test("transparent higher-priority OBJ promotes an existing OBJ over the BG", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
	renderer.writeDisplayControl(0x1100);
	renderer.writeBackgroundControl(0, 0x0006);
	renderer.vram.store16(0, 0);
	renderer.vram.store32(0x4000, 0x11111111);
	renderer.palette.store16(0x002, 0x7c00);
	renderer.palette.store16(0x202, 0x001f);
	renderer.vram.store32(0x10000, 0x11111111);
	renderer.vram.store32(0x10020, 0x00000000);
	renderer.oam.store16(0, 0);
	renderer.oam.store16(2, 0);
	renderer.oam.store16(4, 3 << 10);
	renderer.oam.store16(8, 0);
	renderer.oam.store16(10, 0);
	renderer.oam.store16(12, 2 << 10 | 1);

	renderer.drawScanline(0);

	assert.equal(renderer.pixelData.data[0], 248, "the first OBJ keeps its color");
	assert.equal(renderer.pixelData.data[1], 0);
	assert.equal(renderer.pixelData.data[2], 0);
});

test("transparent semi-transparent OBJ promotes the existing OBJ blend flag", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
	renderer.writeDisplayControl(0x1100);
	renderer.writeBackgroundControl(0, 0x0006);
	renderer.writeBlendControl(0x0110);
	renderer.writeBlendAlpha(0x0808);
	renderer.vram.store16(0, 0);
	renderer.vram.store32(0x4000, 0x11111111);
	renderer.palette.store16(0x002, 0x7c00);
	renderer.palette.store16(0x202, 0x001f);
	renderer.vram.store32(0x10000, 0x11111111);
	renderer.vram.store32(0x10020, 0x00000000);
	renderer.oam.store16(0, 0);
	renderer.oam.store16(2, 0);
	renderer.oam.store16(4, 3 << 10);
	renderer.oam.store16(8, 1 << 10);
	renderer.oam.store16(10, 0);
	renderer.oam.store16(12, 2 << 10 | 1);

	renderer.drawScanline(0);

	assert.ok(renderer.pixelData.data[0] > 0, "OBJ red is blended into the pixel");
	assert.ok(renderer.pixelData.data[2] > 0, "BG blue remains in the pixel");
	assert.equal(renderer.pixelData.data[1], 0);
});

test("transparent lower-index OBJ pixels let later OAM entries show through", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
	renderer.writeDisplayControl(0x1000);
	renderer.palette.store16(0x204, 0x03e0);
	for (let row = 0; row < 8; ++row) {
		renderer.vram.store32(0x10020 + row * 4, 0x22222222);
	}
	renderer.oam.store16(0, 0);
	renderer.oam.store16(2, 0);
	renderer.oam.store16(4, 0);
	renderer.oam.store16(8, 0);
	renderer.oam.store16(10, 0);
	renderer.oam.store16(12, (1 << 10) | 1);

	renderer.drawScanline(0);

	assert.equal(renderer.pixelData.data[0], 0);
	assert.equal(renderer.pixelData.data[1], 248);
	assert.equal(renderer.pixelData.data[2], 0);
});

test("OBJ mosaic fills the clipped first block from the sprite edge", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
	renderer.writeDisplayControl(0x1000);
	renderer.writeMosaic(0x0300);
	for (let index = 1; index <= 8; ++index) {
		renderer.palette.store16(0x200 + (index << 1), index);
	}
	renderer.vram.store32(0x10000, 0x87654321);
	renderer.oam.store16(0, 0x1000);
	renderer.oam.store16(2, 1);
	renderer.oam.store16(4, 0);

	renderer.drawScanline(0);

	const redAt = (x) => renderer.pixelData.data[x * 4];
	const firstBlock = [
		redAt(1), redAt(2), redAt(3), redAt(4),
		redAt(5), redAt(6), redAt(7), redAt(8)
	];
	assert.equal(redAt(0), 0);
	assert.deepEqual(firstBlock, [8, 8, 8, 32, 32, 32, 32, 64]);

	renderer.oam.store16(2, 0x1001);
	renderer.drawScanline(0);
	assert.deepEqual(
		[
			redAt(1), redAt(2), redAt(3), redAt(4),
			redAt(5), redAt(6), redAt(7), redAt(8)
		],
		[64, 64, 64, 40, 40, 40, 40, 8]
	);
});

test("affine OBJ mosaic aligns to the same screen grid as normal OBJ mosaic", () => {
	function render(affine, spriteY, mosaicY) {
		const renderer = new Renderer();
		renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
		renderer.writeDisplayControl(0x1000);
		renderer.writeMosaic((mosaicY - 1) << 12);
		renderer.palette.store16(0x202, 0x001f);
		for (let row = 0; row < 8; ++row) {
			renderer.vram.store32(0x10000 + row * 4, 0x11111111);
		}
		renderer.oam.store16(0, spriteY | 0x1000 | (affine ? 0x0100 : 0));
		renderer.oam.store16(2, 1);
		renderer.oam.store16(4, 0);
		const data = new Uint8ClampedArray(240 * 160 * 4);
		renderer.setBacking({ data });
		renderer.drawScanline(0);
		renderer.drawScanline(1);
		return Array.from(data.slice(0, 240 * 2 * 4));
	}

	assert.deepEqual(render(true, 0, 1), render(false, 0, 1));
	const affineMosaic = render(true, 1, 2);
	const normalMosaic = render(false, 1, 2);
	assert.deepEqual(affineMosaic, normalMosaic);
});

test("OBJ scanline cycle limits honor DISPCNT H-Blank Interval Free", () => {
	const scenarios = [
		{ hblankFree: true, index: 14, visible: true },
		{ hblankFree: true, index: 15, visible: false },
		{ hblankFree: false, index: 18, visible: true },
		{ hblankFree: false, index: 19, visible: false },
		{ hblankFree: true, index: 14, visible: false, affineIndex: 13 }
	];

	for (const scenario of scenarios) {
		const renderer = new Renderer();
		renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
		renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
		renderer.writeDisplayControl(
			0x1000 | (scenario.hblankFree ? 0x0020 : 0)
		);
		renderer.palette.store16(0x202, 0x001f);
		for (let row = 0; row < 8; ++row) {
			renderer.vram.store32(0x10020 + row * 4, 0x11111111);
		}

		for (let i = 0; i <= scenario.index; ++i) {
			renderer.oam.store16(
				i * 8,
				i === scenario.affineIndex ? 0x0100 : 0
			);
			renderer.oam.store16(i * 8 + 2, 0xc000);
			renderer.oam.store16(i * 8 + 4, i === scenario.index ? 1 : 0);
		}

		renderer.drawScanline(0);
		assert.equal(
			renderer.pixelData.data[0] === 248,
			scenario.visible,
			`H-Blank Interval Free=${scenario.hblankFree}, OAM index=${scenario.index}`
		);
	}
});

test("OBJ scanline cycle limits also cover OBJ-window sprites", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
	renderer.writeDisplayControl(0x1000 | 0x8000 | 0x0020);
	for (let row = 0; row < 8; ++row) {
		renderer.vram.store32(0x10020 + row * 4, 0x11111111);
	}

	for (let i = 0; i <= 15; ++i) {
		renderer.oam.store16(i * 8, i === 15 ? 0x0800 : 0);
		renderer.oam.store16(i * 8 + 2, 0xc000);
		renderer.oam.store16(i * 8 + 4, i === 15 ? 1 : 0);
	}

	renderer.drawScanline(0);
	assert.equal(renderer.scanline.stencil[0] & renderer.OBJWIN_MASK, 0);
});

test("OBJ attributes and affine matrices are not resynchronized without OAM writes", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	let matrixReads = 0;
	let affineA = renderer.oam.scalerot[0].a;
	Object.defineProperty(renderer.oam.scalerot[0], "a", {
		configurable: true,
		get() {
			++matrixReads;
			return affineA;
		},
		set(value) {
			affineA = value;
		}
	});

	renderer.stageObjOam();
	assert.equal(matrixReads, 0);
	assert.equal(renderer.objOam.objs[0].disable, 1);

	renderer.oam.store16(0, 0x0200);
	renderer.stageObjOam();
	assert.ok(matrixReads > 0);
	assert.equal(renderer.objOam.objs[0].disable, 0x0200);
});

test("OBJ attribute changes take one scanline to reach the renderer", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
	renderer.writeDisplayControl(0x1000);
	renderer.palette.store16(0x202, 0x001f);
	for (let row = 0; row < 8; ++row) {
		renderer.vram.store32(0x10020 + row * 4, 0x11111111);
	}

	// Keep the OBJ disabled for line 0, then enable it for line 1 after the
	// line-0 OAM evaluation has already latched the next scanline's attributes.
	renderer.oam.store16(0, 0x0200);
	renderer.oam.store16(2, 0);
	renderer.oam.store16(4, 1);
	renderer.drawScanline(0);
	renderer.oam.store16(0, 1);
	renderer.drawScanline(1);

	assert.equal(renderer.pixelData.data[240 * 4], 0);
	renderer.drawScanline(2);
	assert.equal(renderer.pixelData.data[240 * 2 * 4], 248);
});

test("line-zero OBJ attributes are sampled during the final V-Blank line", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
	renderer.writeDisplayControl(0x1000);
	renderer.palette.store16(0x202, 0x001f);
	for (let row = 0; row < 8; ++row) {
		renderer.vram.store32(0x10020 + row * 4, 0x11111111);
	}

	renderer.oam.store16(0, 0x0200);
	renderer.oam.store16(2, 0);
	renderer.oam.store16(4, 1);
	renderer.primeObjOamForLineZero();
	renderer.oam.store16(0, 1);
	renderer.drawScanline(0);

	assert.equal(renderer.pixelData.data[0], 0);
	renderer.drawScanline(1);
	assert.equal(renderer.pixelData.data[240 * 4], 248);
});

test("renderer save states preserve pending one-scanline OBJ updates", async () => {
	const source = new Renderer();
	source.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	source.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
	source.writeDisplayControl(0x1000);
	source.palette.store16(0x202, 0x001f);
	for (let row = 0; row < 8; ++row) {
		source.vram.store32(0x10020 + row * 4, 0x11111111);
	}
	source.oam.store16(0, 0x0200);
	source.oam.store16(2, 0);
	source.oam.store16(4, 1);
	source.drawScanline(0);
	source.oam.store16(0, 1);

	const serialized = Serializer.serialize(source.freeze());
	const state = Serializer.deserealizeStream(
		new DataView(await serialized.arrayBuffer()),
		new Pointer()
	);
	const restored = new Renderer();
	restored.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	restored.defrost(state);
	restored.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
	restored.writeDisplayControl(0x1000);

	restored.drawScanline(1);
	assert.equal(restored.pixelData.data[240 * 4], 0);
	restored.drawScanline(2);
	assert.equal(restored.pixelData.data[240 * 2 * 4], 248);
});

test("right-offscreen OBJs consume full cycles while left-clipped OBJs save cycles", () => {
	for (const scenario of [
		{ firstX: 240, expectedRed: 0 },
		{ firstX: 452, expectedRed: 248 }
	]) {
		const renderer = new Renderer();
		renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
		renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
		renderer.writeDisplayControl(0x1000 | 0x0020);
		renderer.palette.store16(0x202, 0x001f);
		for (let row = 0; row < 8; ++row) {
			renderer.vram.store32(0x10020 + row * 4, 0x11111111);
		}

		for (let i = 0; i <= 15; ++i) {
			const x = i === 0 ? scenario.firstX : i === 15 ? 0 : scenario.firstX === 240 ? 240 : 447;
			renderer.oam.store16(i * 8, 1 << 14);
			renderer.oam.store16(i * 8 + 2, x | (3 << 14));
			renderer.oam.store16(i * 8 + 4, i === 15 ? 1 : 0);
		}

		renderer.drawScanline(0);
		assert.equal(
			renderer.pixelData.data[0],
			scenario.expectedRed,
			`unexpected later OBJ visibility with first OAM x=${scenario.firstX}`
		);
	}
});

test("left-wrapped OBJs ending at x=0 still reduce the scanline OBJ budget", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.writeDisplayControl(0x1000 | 0x0020);

	for (let i = 0; i < 30; ++i) {
		renderer.oam.store16(i * 8, 0);
		renderer.oam.store16(i * 8 + 2, 448 | (3 << 14));
		renderer.oam.store16(i * 8 + 4, 0);
	}
	renderer.oam.store16(30 * 8, 0);
	renderer.oam.store16(30 * 8 + 2, 0);
	renderer.oam.store16(30 * 8 + 4, 0);

	renderer.prepareObjCycles(0);

	assert.equal(renderer.objCycleAllowed[30], 0);
});

test("left-wrapped affine OBJs reduce their cycle cost", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.writeDisplayControl(0x1000 | 0x0020);

	for (let i = 0; i <= 38; ++i) {
		renderer.oam.store16(i * 8, 0x0100);
		renderer.oam.store16(i * 8 + 2, i === 0 ? 500 : 0);
		renderer.oam.store16(i * 8 + 4, 0);
	}

	renderer.prepareObjCycles(0);

	assert.equal(renderer.objCycleAllowed[37], 1);
	assert.equal(renderer.objCycleAllowed[38], 0);
});

test("fully left-clipped affine OBJs cannot add to the scanline cycle budget", () => {
	function visibleNormalObjects(withFarLeftAffine) {
		const renderer = new Renderer();
		renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
		renderer.writeDisplayControl(0x1000 | 0x0020);
		for (let i = 0; i < 128; ++i) {
			renderer.oam.store16(i * 8, 0);
			renderer.oam.store16(i * 8 + 2, 0);
			renderer.oam.store16(i * 8 + 4, 0);
		}
		if (withFarLeftAffine) {
			renderer.oam.store16(0, 0x0100);
			renderer.oam.store16(2, 0xc100);
		}

		renderer.prepareObjCycles(0);
		return renderer.objCycleAllowed.reduce(
			(count, allowed, index) => count + (index > 0 && allowed ? 1 : 0),
			0
		);
	}

	const visibleWithoutAffine = visibleNormalObjects(false);
	const visibleWithFarLeftAffine = visibleNormalObjects(true);
	assert.ok(visibleWithoutAffine > 0);
	assert.ok(
		visibleWithFarLeftAffine <= visibleWithoutAffine,
		`far-left affine OBJ allowed ${visibleWithFarLeftAffine} normal OBJs, baseline ${visibleWithoutAffine}`
	);
});

test("OBJ scan time includes earlier sprites outside the current scanline", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.writeDisplayControl(0x1000 | 0x0020);

	for (let i = 0; i < 42; ++i) {
		const y = i < 14 ? 0 : 1;
		renderer.oam.store16(i * 8, y);
		renderer.oam.store16(i * 8 + 2, i < 14 ? 0xc000 : 0);
		renderer.oam.store16(i * 8 + 4, 0);
	}
	renderer.oam.store16(42 * 8, 0);
	renderer.oam.store16(42 * 8 + 2, 0);
	renderer.oam.store16(42 * 8 + 4, 0);

	renderer.prepareObjCycles(0);

	assert.equal(renderer.objCycleAllowed[42], 0);
});

test("64x64 affine OBJs charge OAM scan time across intervening entries", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.writeDisplayControl(0x1000 | 0x0020);

	for (let i = 0; i <= 70; ++i) {
		const largeAffine = i <= 50 && i % 10 === 0;
		renderer.oam.store16(i * 8, largeAffine ? 0x0100 : 0x0200);
		renderer.oam.store16(i * 8 + 2, largeAffine ? 0xc000 : 0);
		renderer.oam.store16(i * 8 + 4, 0);
	}
	// The last entry is an ordinary 8x8 OBJ after six 64x64 affine OBJs.
	renderer.oam.store16(70 * 8, 0);
	renderer.oam.store16(70 * 8 + 2, 0);
	renderer.oam.store16(70 * 8 + 4, 0);

	renderer.prepareObjCycles(0);

	assert.equal(renderer.objCycleAllowed[50], 1);
	assert.equal(renderer.objCycleAllowed[70], 0);
});

test("double-size affine OBJs wrap their tail to the top of the screen", () => {
	function render(y, line = 0) {
		const renderer = new Renderer();
		renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
		renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
		renderer.writeDisplayControl(0x1000);
		renderer.palette.store16(0x202, 0x001f);
		// A zero matrix samples the center texel throughout the output field.
		renderer.oam.store16(0, y | 0x0100 | 0x0200);
		renderer.oam.store16(2, 0xc000);
		renderer.oam.store16(4, 0);
		renderer.oam.store16(6, 0);
		renderer.oam.store16(14, 0);
		renderer.oam.store16(22, 0);
		renderer.oam.store16(30, 0);
		renderer.vram.store32(0x10000 + (132 << 5), 0x11111111);

		renderer.drawScanline(line);
		return renderer.pixelData.data[line * 240 * 4];
	}

	assert.equal(render(129), 248);
	// At Y=128 the field ends exactly at line 256 and has no wrapped tail.
	assert.equal(render(128), 0);
	// At Y=159, the wrapped tail covers lines 0..30 and stops at line 31.
	assert.equal(render(159, 30), 248);
	assert.equal(render(159, 31), 0);
});

test("2D-mapped OBJs wrap horizontal tile fetches within each VRAM row", () => {
	function lastTileFetched({ affine, line, multipalette, oneDimensional }) {
		const tiles = [];
		const video = {
			HORIZONTAL_PIXELS: 240,
			LAYER_OBJ: 4,
			TARGET1_MASK: 0x10,
			OBJWIN_MASK: 0x20,
			target1: new Array(6).fill(0),
			target2: new Array(6).fill(0),
			blendMode: 0,
			alphaEnabled: false,
			objCharacterMapping: oneDimensional,
			objMosaicX: 1,
			objMosaicY: 1,
			accessTile(_base, tile) {
				tiles.push(tile);
				return 0;
			}
		};
		const obj = new OBJ({ video }, 0);
		obj.x = 0;
		obj.y = 0;
		obj.cachedWidth = 16;
		obj.cachedHeight = 16;
		obj.tileBase = 63;
		obj.disable = false;
		obj.multipalette = multipalette;
		obj.scalerotOam = { a: 1, b: 0, c: 0, d: 1 };
		obj.pushPixel = () => {};

		if (affine) {
			obj.drawScanlineAffine(null, line, 0, 0, 16);
		} else {
			obj.drawScanlineNormal(null, line, 0, 0, 16);
		}
		return tiles[tiles.length - 1];
	}

	for (const affine of [false, true]) {
		for (const multipalette of [false, true]) {
			for (const line of [0, 8]) {
				assert.equal(
					lastTileFetched({ affine, line, multipalette, oneDimensional: false }),
					line === 0 ? 32 : 64,
					`2D ${affine ? "affine" : "normal"} ${multipalette ? "8bpp" : "4bpp"} line ${line}`
				);
			}
		}
	}
	assert.equal(
		lastTileFetched({ affine: false, line: 0, multipalette: false, oneDimensional: true }),
		64,
		"1D mapping remains linear"
	);
	assert.equal(
		lastTileFetched({ affine: false, line: 8, multipalette: false, oneDimensional: true }),
		66,
		"1D mapping advances to the next tile row"
	);
});

test("clipped 8bpp OBJ scanlines start from the correct half of the tile row", () => {
	const accessedBases = [];
	const accessedTiles = [];
	const video = {
		HORIZONTAL_PIXELS: 240,
		LAYER_OBJ: 4,
		TARGET1_MASK: 0x10,
		target1: new Array(6).fill(0),
		target2: new Array(6).fill(0),
		blendMode: 0,
		alphaEnabled: false,
		objCharacterMapping: false,
		objMosaicX: 1,
		accessTile(base, tile) {
			accessedBases.push(base);
			accessedTiles.push(tile);
			return base;
		}
	};
	const obj = new OBJ({ video }, 0);
	obj.x = 0;
	obj.cachedWidth = 16;
	obj.cachedHeight = 8;
	obj.multipalette = true;
	obj.tileBase = 5;
	obj.disable = false;
	obj.pushPixel = (_layer, _map, _video, row, _x, _offset) => row;

	obj.drawScanlineNormal(null, 0, 0, 5, 12);

	assert.equal(accessedBases[0], obj.TILE_OFFSET + 4);
	assert.equal(accessedTiles[0], 4);
	assert.ok(accessedTiles.every((tile) => !(tile & 1)));
});

test("8bpp affine OBJ rendering ignores the low tile-number bit", () => {
	const accessedTiles = [];
	const video = {
		HORIZONTAL_PIXELS: 240,
		LAYER_OBJ: 4,
		target1: new Array(6).fill(0),
		target2: new Array(6).fill(0),
		blendMode: 0,
		alphaEnabled: false,
		objCharacterMapping: false,
		objMosaicX: 1,
		objMosaicY: 1,
		accessTile(_base, tile) {
			accessedTiles.push(tile);
			return 0;
		}
	};
	const obj = new OBJ({ video }, 0);
	obj.x = 0;
	obj.cachedWidth = 8;
	obj.cachedHeight = 8;
	obj.multipalette = true;
	obj.tileBase = 5;
	obj.scalerotOam = { a: 0, b: 0, c: 0, d: 0 };
	obj.pushPixel = () => {};

	obj.drawScanlineAffine(null, 4, 0, 0, 8);

	assert.ok(accessedTiles.length > 0);
	assert.ok(accessedTiles.every((tile) => !(tile & 1)));
});

test("OBJ pixels wrap across the left edge without losing the visible tile tail", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
	renderer.writeDisplayControl(0x1000);
	renderer.palette.store16(0x202, 0x001f);
	for (let row = 0; row < 8; ++row) {
		renderer.vram.store32(0x10000 + row * 4, 0x11111111);
	}
	renderer.oam.store16(0, 0);
	const obj = renderer.oam.objs[0];
	for (let x = 0; x < 512; ++x) {
		renderer.oam.store16(2, x);
		renderer.drawScanline(0);
		const screenX = x >= 256 ? x - 512 : x;
		const visibleStart = Math.max(0, screenX);
		const visibleEnd = Math.min(
			renderer.HORIZONTAL_PIXELS,
			screenX + obj.cachedWidth
		);
		for (let pixel = 0; pixel < 240; ++pixel) {
			const expected =
				pixel >= visibleStart && pixel < visibleEnd ? 248 : 0;
			assert.equal(renderer.pixelData.data[pixel * 4], expected);
		}
	}
});

test("wide OBJ pixels wrap cleanly at the left and right screen edges", () => {
	const renderer = new Renderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	renderer.setBacking({ data: new Uint8ClampedArray(240 * 160 * 4) });
	renderer.writeDisplayControl(0x1000);
	renderer.palette.store16(0x202, 0x001f);
	for (let offset = 0; offset < 0x800; offset += 4) {
		renderer.vram.store32(0x10000 + offset, 0x11111111);
	}
	renderer.oam.store16(0, 0);
	renderer.oam.store16(2, 3 << 14);
	renderer.oam.store16(4, 0);

	for (const x of [0, 1, 230, 233, 239, 240, 255, 256, 447, 448, 449, 495, 496, 503, 504, 511]) {
		renderer.oam.store16(2, x | (3 << 14));
		renderer.drawScanline(0);
		const screenX = x >= 256 ? x - 512 : x;
		const visibleStart = Math.max(0, screenX);
		const visibleEnd = Math.min(renderer.HORIZONTAL_PIXELS, screenX + 64);
		for (let pixel = 0; pixel < renderer.HORIZONTAL_PIXELS; ++pixel) {
			const expected = pixel >= visibleStart && pixel < visibleEnd ? 248 : 0;
			assert.equal(
				renderer.pixelData.data[pixel * 4],
				expected,
				`wide OBJ at OAM x=${x}, screen x=${pixel}`
			);
		}
	}
});

test("RTC encodes every hour correctly in 12-hour and 24-hour modes", () => {
	const rtc = new RTC({});
	for (let hour = 0; hour < 24; ++hour) {
		const date = new Date(2024, 0, 2, hour, 34, 56);
		rtc.control = 0x40;
		rtc.updateClock(date);
		assert.equal(
			rtc.time[4],
			rtc.bcd(hour),
			`24-hour mode at hour ${hour}`
		);

		rtc.control = 0;
		rtc.updateClock(date);
		const expected12Hour =
			rtc.bcd(hour % 12) | (hour >= 12 ? 0x80 : 0);
		assert.equal(
			rtc.time[4],
			expected12Hour,
			`12-hour mode at hour ${hour}`
		);
	}
});

test("RTC GPIO starts a transfer only when chip select rises with SCK high", () => {
	const rtc = new RTC({ outputPins() {} });
	rtc.direction = 2;

	rtc.setPins(1); // SCK high, CS low: begin handshake.
	assert.equal(rtc.transferStep, 1);
	rtc.setPins(4); // CS rises while SCK is low: invalid start, reset handshake.
	assert.equal(rtc.transferStep, 0);
	rtc.setPins(5); // Both high cannot start without the preceding low-CS phase.
	assert.equal(rtc.transferStep, 0);

	rtc.setPins(1);
	rtc.setPins(5);
	assert.equal(rtc.transferStep, 2);
});

test("RTC GPIO reads the complete date-time command least-significant bit first", () => {
	const drivenPins = [];
	const rtc = new RTC({ outputPins(pins) { drivenPins.push(pins); } });
	const expected = [0x24, 0x12, 0x31, 0x02, 0x81, 0x59, 0x58];
	rtc.direction = 2;
	rtc.updateClock = function () { this.time = expected.slice(); };

	function clockInputBit(bit) {
		rtc.setPins(4 | ((bit & 1) << 1));
		rtc.setPins(5 | ((bit & 1) << 1));
	}
	function sendByte(value) {
		for (let bit = 0; bit < 8; ++bit) {
			clockInputBit(value >> bit);
		}
	}

	rtc.setPins(1);
	rtc.setPins(5);
	sendByte(0xa6); // Date/time read command.
	assert.equal(rtc.command, 2);
	assert.equal(rtc.bytesRemaining, 7);

	const received = [];
	for (let byte = 0; byte < 7; ++byte) {
		let value = 0;
		for (let bit = 0; bit < 8; ++bit) {
			rtc.setPins(4);
			rtc.setPins(5);
			value |= ((drivenPins.at(-1) >> 1) & 1) << bit;
		}
		received.push(value);
	}

	assert.deepEqual(received, expected);
	assert.equal(rtc.command, 2, "the command remains active until chip select falls");
	assert.equal(rtc.bytesRemaining, 7, "the date-time read window wraps");
});

test("RTC state snapshots resume an in-flight serial read exactly", () => {
	const rtc = new RTC({});
	rtc.pins = 5;
	rtc.direction = 7;
	rtc.transferStep = 2;
	rtc.reading = 0x80;
	rtc.bitsRead = 4;
	rtc.bits = 0xa5;
	rtc.command = 2;
	rtc.bytesRemaining = 5;
	rtc.control = 0xea;
	rtc.timeOffsetSeconds = 3600;
	rtc.lastLatch = 1717171200;
	rtc.time = [0x24, 0x12, 0x31, 0x02, 0x81, 0x59, 0x58];
	const snapshot = rtc.freeze();

	rtc.pins = 0;
	rtc.transferStep = 0;
	rtc.bitsRead = 0;
	rtc.command = -1;
	rtc.bytesRemaining = 0;
	rtc.time.fill(0);

	assert.equal(rtc.defrost(snapshot), true);
	assert.deepEqual(Array.from(rtc.time), [0x24, 0x12, 0x31, 0x02, 0x81, 0x59, 0x58]);
	assert.equal(rtc.pins, 5);
	assert.equal(rtc.direction, 7);
	assert.equal(rtc.transferStep, 2);
	assert.equal(rtc.reading, 0x80);
	assert.equal(rtc.bitsRead, 4);
	assert.equal(rtc.bits, 0xa5);
	assert.equal(rtc.command, 2);
	assert.equal(rtc.bytesRemaining, 5);
	assert.equal(rtc.control, 0xea);
	assert.equal(rtc.timeOffsetSeconds, 3600);
	assert.equal(rtc.lastLatch, 1717171200);

	const invalid = { ...snapshot, time: [0, 1] };
	assert.equal(rtc.defrost(invalid), false);
	assert.equal(rtc.command, 2, "invalid state data leaves the RTC unchanged");
});

test("RTC control writes preserve the documented writable bits", () => {
	const rtc = new RTC({});
	rtc.command = 4;
	rtc.bits = 0xea;
	rtc.bytesRemaining = 1;
	rtc.processByte();

	assert.equal(rtc.control, 0xea, "the power-off bit is retained for readback");
	rtc.command = 4;
	assert.equal(rtc.sioOutputPin(), 0);
	rtc.bitsRead = 1;
	assert.equal(rtc.sioOutputPin(), 1);
});

test("RTC battery trailer follows mGBA layout and resumes the saved clock offset", () => {
	const savedAt = new Date(2024, 4, 31, 12, 15, 30);
	const source = new RTC({});
	source.control = 0x40;
	source.timeOffsetSeconds = 3600;
	const trailer = source.getBatteryTrailer(savedAt.getTime());
	assert.equal(trailer.byteLength, 16);
	assert.deepEqual(Array.from(trailer.subarray(0, 8)), [
		0x24, 0x05, 0x31, savedAt.getDay(), 0x13, 0x15, 0x30, 0x40
	]);
	const trailerView = new DataView(
		trailer.buffer,
		trailer.byteOffset,
		trailer.byteLength
	);
	assert.equal(
		trailerView.getUint32(8, true) + trailerView.getUint32(12, true) * 0x100000000,
		Math.floor(savedAt.getTime() / 1000),
		"the 64-bit last-latch field is little-endian Unix seconds"
	);

	const restored = new RTC({});
	assert.equal(restored.loadBatteryTrailer(trailer), true);
	assert.equal(restored.timeOffsetSeconds, 3600);
	assert.deepEqual(Array.from(restored.time), Array.from(trailer.subarray(0, 7)));
	const flashGBXTrailer = trailer.slice();
	flashGBXTrailer[4] = 0x97;
	flashGBXTrailer[5] = 0x14;
	flashGBXTrailer[6] = 0x15;
	flashGBXTrailer[7] = 1;
	const flashGBXLatch = Math.floor(
		new Date(2024, 4, 31, 16, 14, 15).getTime() / 1000
	);
	const flashGBXView = new DataView(flashGBXTrailer.buffer);
	flashGBXView.setUint32(8, flashGBXLatch, true);
	flashGBXView.setUint32(12, 0, true);
	const flashGBXRestore = new RTC({});
	assert.equal(flashGBXRestore.loadBatteryTrailer(flashGBXTrailer), true);
	assert.equal(flashGBXRestore.control, 0x40);
	assert.equal(flashGBXRestore.timeOffsetSeconds, 3600);
	assert.equal(flashGBXRestore.time[4], 0x97, "the hour's PM marker remains part of the raw footer");
	const resumedAt = savedAt.getTime() + 2 * 60 * 60 * 1000;
	const resumedTrailer = restored.getBatteryTrailer(resumedAt);
	assert.equal(resumedTrailer[4], 0x15, "the emulated clock advances while paused");
	assert.equal(restored.timeOffsetSeconds, 3600, "export keeps the same clock offset");
});

test("RTC clock reads request browser persistence at most once per minute", () => {
	const save = { writePending: false };
	const rtc = new RTC({ core: { mmu: { save } } });
	rtc.lastPersistenceAt = Date.now() - 60001;
	rtc.command = -1;
	rtc.bits = 0xa6;
	rtc.processByte();
	assert.equal(rtc.command, 2);
	assert.equal(save.writePending, true);

	save.writePending = false;
	rtc.lastPersistenceAt = Date.now();
	rtc.command = -1;
	rtc.bits = 0xa6;
	rtc.processByte();
	assert.equal(save.writePending, false, "frequent RTC reads do not keep rewriting battery storage");
});

test("RTC .sav export and import preserve the mGBA footer without changing raw save memory", () => {
	const sourceMMU = saveMemoryMmu("SRAM_V", "TEST", null, "SIIRTC_V");
	const source = Object.create(GBA.prototype);
	source.mmu = sourceMMU;
	source.WARN = () => {};
	sourceMMU.save.view.setUint8(0, 0x42);
	sourceMMU.save.view.setUint8(sourceMMU.save.buffer.byteLength - 1, 0x24);
	const sourceRTC = source.getCartridgeRTC();
	sourceRTC.timeOffsetSeconds = 900;
	const exported = source.getSavedataExportView();
	assert.equal(exported.byteLength, sourceMMU.save.buffer.byteLength + 16);
	assert.equal(source.getSavedataView().byteLength, sourceMMU.save.buffer.byteLength);
	let storedBytes = null;
	source.savedataStorage = {
		write(code, bytes) {
			assert.equal(code, "TEST");
			storedBytes = Uint8Array.from(bytes);
		}
	};
	assert.equal(source.storeSavedata(), true);
	assert.equal(storedBytes.byteLength, sourceMMU.save.buffer.byteLength + 16);
	assert.equal(
		new DataView(storedBytes.buffer).getUint8(sourceMMU.save.buffer.byteLength + 7),
		0x40,
		"browser battery storage includes RTC trailer data"
	);

	const destinationMMU = saveMemoryMmu("SRAM_V", "TEST", null, "SIIRTC_V");
	const destination = Object.create(GBA.prototype);
	destination.mmu = destinationMMU;
	destination.WARN = () => {};
	destination.setSavedata(
		new Uint8Array(exported.buffer, exported.byteOffset, exported.byteLength)
	);
	assert.equal(destinationMMU.save.view.getUint8(0), 0x42);
	assert.equal(
		destinationMMU.save.view.getUint8(destinationMMU.save.buffer.byteLength - 1),
		0x24
	);
	assert.equal(destination.getCartridgeRTC().timeOffsetSeconds, 900);

	const ordinaryMMU = saveMemoryMmu("SRAM_V", "TEST");
	const ordinary = Object.create(GBA.prototype);
	ordinary.mmu = ordinaryMMU;
	assert.equal(
		ordinary.getSavedataExportView().byteLength,
		ordinaryMMU.save.buffer.byteLength,
		"non-RTC saves retain their original byte length"
	);
});

test("RTC import accepts 512-byte EEPROM plus its trailer and ignores invalid metadata safely", () => {
	const sourceMMU = saveMemoryMmu("EEPROM_V", "U3IE");
	sourceMMU.save.realSize = 0x200;
	sourceMMU.save.exportSize = 0x200;
	const source = Object.create(GBA.prototype);
	source.mmu = sourceMMU;
	source.WARN = () => {};
	sourceMMU.save.view.setUint8(0, 0x61);
	const exported = source.getSavedataExportView();
	assert.equal(exported.byteLength, 0x210);

	const smallEEPROM = saveMemoryMmu("EEPROM_V", "U3IE");
	const imported = Object.create(GBA.prototype);
	imported.mmu = smallEEPROM;
	imported.WARN = () => {};
	imported.setSavedata(exported.buffer);
	assert.equal(smallEEPROM.save.exportSize, 0x200);
	assert.equal(smallEEPROM.save.view.getUint8(0), 0x61);
	assert.equal(imported.getCartridgeRTC().timeOffsetSeconds, 0);

	const rtcMMU = saveMemoryMmu("SRAM_V", "TEST", null, "SIIRTC_V");
	const rtcGBA = Object.create(GBA.prototype);
	const warnings = [];
	rtcGBA.mmu = rtcMMU;
	rtcGBA.WARN = (message) => warnings.push(message);
	const invalid = new Uint8Array(rtcMMU.save.buffer.byteLength + 16);
	invalid.fill(0x5a, 0, rtcMMU.save.buffer.byteLength);
	invalid.set(
		new Uint8Array(exported.buffer, exported.byteOffset + 0x200, 16),
		rtcMMU.save.buffer.byteLength
	);
	invalid[rtcMMU.save.buffer.byteLength] = 0xfa;
	rtcGBA.setSavedata(invalid);
	assert.equal(rtcMMU.save.view.getUint8(0), 0x5a);
	assert.equal(rtcGBA.getCartridgeRTC().timeOffsetSeconds, 0);
	assert.match(warnings[0], /invalid RTC metadata/);
});

test("RTC read commands are not mistaken for CPU-to-RTC data", () => {
	const outputPins = [];
	const rtc = new RTC({ outputPins: (pins) => outputPins.push(pins) });
	rtc.transferStep = 2;
	rtc.command = 4;
	rtc.reading = 0x80;
	rtc.direction = 2;
	rtc.control = 0x40;
	rtc.bytesRemaining = 1;
	rtc.pins = 5;

	rtc.setPins(5);
	assert.deepEqual(outputPins, [], "repeated high levels do not clock data");
	rtc.setPins(4);
	assert.deepEqual(outputPins, [0], "the output bit is driven on the falling edge");
	assert.equal(rtc.bitsRead, 1);
	rtc.setPins(4);
	assert.equal(rtc.bitsRead, 1, "repeated low levels do not clock data");
});

test("RTC input advances only on SCK rising edges", () => {
	const rtc = new RTC({ outputPins() {} });
	rtc.transferStep = 2;
	rtc.direction = 2;
	rtc.pins = 4;

	rtc.setPins(6); // SCK low, SIO high: latch bit 0.
	rtc.setPins(7); // Rising edge accepts the bit.
	assert.equal(rtc.bitsRead, 1);
	rtc.setPins(7); // A repeated high write is not another clock edge.
	assert.equal(rtc.bitsRead, 1);
	rtc.setPins(4); // Low phase prepares bit 1.
	rtc.setPins(5); // The next rising edge accepts it.
	assert.equal(rtc.bitsRead, 2);
});

test("RTC SIO changes on the rising edge follow command and data race behavior", () => {
	const rtc = new RTC({ outputPins() {} });
	rtc.transferStep = 2;
	rtc.direction = 2;
	rtc.pins = 4;

	rtc.setPins(6); // SIO rises during the low phase.
	rtc.setPins(5); // SIO falls as SCK rises; command keeps the sampled high bit.
	assert.equal(rtc.bits & 1, 1);
	assert.equal(rtc.bitsRead, 1);

	rtc.command = 4;
	rtc.bits = 0;
	rtc.bitsRead = 0;
	rtc.pins = 4;
	rtc.setPins(6); // Sample a high data bit before the clock edge.
	rtc.setPins(5); // The same race during command data is read as zero.
	assert.equal(rtc.bits & 1, 0);
	assert.equal(rtc.bitsRead, 1);
});

test("RTC chip-select aborts low-clock transfers and allows a clean restart", () => {
	const outputPins = [];
	const rtc = new RTC({ outputPins: (pins) => outputPins.push(pins) });
	rtc.transferStep = 2;
	rtc.command = 4;
	rtc.bitsRead = 3;
	rtc.bytesRemaining = 1;

	rtc.setPins(0);
	assert.equal(rtc.transferStep, 0);
	assert.equal(rtc.command, -1);
	assert.equal(rtc.bitsRead, 0);
	assert.equal(rtc.bytesRemaining, 0);
	assert.equal(outputPins.at(-1), 2);

	rtc.setPins(1);
	assert.equal(rtc.transferStep, 1);
	rtc.setPins(5);
	assert.equal(rtc.transferStep, 2);
});

test("GPIO readback keeps direction and control registers independent", () => {
	const rom = { view: new DataView(new ArrayBuffer(0x100)) };
	const gpio = new GPIO({}, rom);

	gpio.store16(0xc8, 1);
	assert.equal(rom.view.getUint16(0xc8, true), 1);

	gpio.store16(0xc6, 7);
	assert.equal(rom.view.getUint16(0xc6, true), 7);
	gpio.store16(0xc6, 1);
	assert.equal(rom.view.getUint16(0xc6, true), 1);
});

test("cartridge GPIO merges peripheral input pins and masks CPU writes by direction", () => {
	const { gpio, rom } = makeCartridgeGPIO("TEST");
	gpio.store16(0xc6, 0x5); // Pins 0 and 2 are outputs; pins 1 and 3 are inputs.
	const drivenPins = [];
	gpio.device.setPins = (pins) => drivenPins.push(pins);

	gpio.store16(0xc8, 1);
	gpio.outputPins(0xa);
	assert.equal(rom.view.getUint16(0xc4, true), 0xa);

	gpio.store16(0xc4, 0x5);
	assert.deepEqual(drivenPins, [0xf], "CPU can change only its output pins");
	assert.equal(rom.view.getUint16(0xc4, true), 0xf);

	gpio.store16(0xc4, 0);
	assert.deepEqual(drivenPins, [0xf, 0xa], "peripheral input levels remain asserted");
	assert.equal(rom.view.getUint16(0xc4, true), 0xa);

	const snapshot = gpio.freeze();
	gpio.pinState = 0;
	assert.equal(gpio.defrost(snapshot), true);
	assert.equal(gpio.pinState, 0xa, "save states retain the mixed GPIO pin state");
	const legacySnapshot = { ...snapshot };
	delete legacySnapshot.pinState;
	gpio.pinState = 0;
	assert.equal(gpio.defrost(legacySnapshot), true);
	assert.equal(gpio.pinState, 0xa, "older readback-enabled states retain pin levels");

	gpio.store16(0xc8, 0);
	assert.deepEqual(
		[0xc4, 0xc6, 0xc8].map((offset) => rom.view.getUint16(offset, true)),
		[0, 0, 0],
		"GPIO registers read as zero in write-only mode"
	);
	gpio.store16(0xc8, 1);
	assert.deepEqual(
		[0xc4, 0xc6, 0xc8].map((offset) => rom.view.getUint16(offset, true)),
		[0xa, 0x5, 1],
		"enabling readback restores the pin, direction, and control registers"
	);
});

test("cartridge GPIO retains its output latch across direction changes and state restores", () => {
	const { gpio } = makeCartridgeGPIO("TEST");
	gpio.store16(0xc4, 0x5); // Preload output bits while all pins are inputs.
	assert.equal(gpio.pinState, 0);
	assert.equal(gpio.writeLatch, 0x5);

	const snapshot = gpio.freeze();
	gpio.writeLatch = 0;
	assert.equal(gpio.defrost(snapshot), true);
	assert.equal(gpio.writeLatch, 0x5);

	gpio.store16(0xc6, 0x5);
	assert.equal(gpio.pinState, 0x5);
	assert.equal(gpio.device.pins, 0x5);

	const legacySnapshot = { ...snapshot };
	delete legacySnapshot.writeLatch;
	legacySnapshot.direction = 0x5;
	legacySnapshot.pinState = 0x5;
	assert.equal(gpio.defrost(legacySnapshot), true);
	assert.equal(gpio.writeLatch, 0x5, "older states infer the driven output latch");
	gpio.store16(0xc6, 0x5);
	assert.equal(gpio.pinState, 0x5);
});

test("cartridge GPIO snapshots preserve gyro progress and ROM register latches", () => {
	const { gpio, rom } = makeCartridgeGPIO("RZWJ");
	gpio.readWrite = 1;
	gpio.direction = 0x0b;
	gpio.pinState = 9;
	gpio.device.pins = 9;
	gpio.device.sample = 0x9e3;
	gpio.device.clockCount = 8;
	rom.view.setUint16(0xc4, 9, true);
	rom.view.setUint16(0xc6, 0x0b, true);
	rom.view.setUint16(0xc8, 1, true);
	const snapshot = gpio.freeze();

	gpio.device.pins = 0;
	gpio.device.sample = 0x6c0;
	gpio.device.clockCount = 0;
	rom.view.setUint16(0xc4, 0, true);
	rom.view.setUint16(0xc6, 0, true);
	rom.view.setUint16(0xc8, 0, true);

	assert.equal(gpio.defrost(snapshot), true);
	assert.equal(gpio.readWrite, 1);
	assert.equal(gpio.direction, 0x0b);
	assert.equal(gpio.device.pins, 9);
	assert.equal(gpio.device.sample, 0x9e3);
	assert.equal(gpio.device.clockCount, 8);
	assert.deepEqual(
		[0xc4, 0xc6, 0xc8].map((offset) => rom.view.getUint16(offset, true)),
		[9, 0x0b, 1]
	);
});

test("Boktai GPIO snapshots retain light sensor calibration and pulse phase", () => {
	const { gpio } = makeCartridgeGPIO("U3IE", { cartridgeLightLevel: 84 });
	const sensor = gpio.device.lightSensor;
	gpio.pinState = 3;
	sensor.pins = 3;
	sensor.direction = 0x0b;
	sensor.counter = 37;
	sensor.edge = true;
	sensor.sample = 0x56;
	const snapshot = gpio.freeze();

	sensor.counter = 0;
	sensor.edge = false;
	sensor.sample = 0xff;
	sensor.setLightLevel(0);

	assert.equal(gpio.defrost(snapshot), true);
	assert.equal(sensor.pins, 3);
	assert.equal(sensor.direction, 0x0b);
	assert.equal(sensor.counter, 37);
	assert.equal(sensor.edge, true);
	assert.equal(sensor.sample, 0x56);
	assert.equal(sensor.lightLevel, 84);
});

function makeCartridgeGPIO(code, core = {}) {
	const rom = {
		view: new DataView(new ArrayBuffer(0x100)),
		mmu: { cart: { code } }
	};
	return { gpio: new GPIO(core, rom), rom };
}

function readGyroStream(axis, keypadOverrides = {}) {
	const keypad = {
		LEFT: 5,
		RIGHT: 4,
		currentDown: 0x03ff,
		getGamepadAxis(index) {
			return index === 2 ? axis : null;
		},
		...keypadOverrides
	};
	const { gpio, rom } = makeCartridgeGPIO("RZWE", { keypad });
	gpio.store16(0xc6, 0x0b); // Start, clock, and rumble outputs; data input.
	gpio.store16(0xc8, 1);
	gpio.store16(0xc4, 3); // Start conversion with the serial clock high.
	gpio.store16(0xc4, 2); // Lower start while keeping the clock high.
	const bits = [];
	for (let i = 0; i < 16; ++i) {
		bits.push((rom.view.getUint16(0xc4, true) >> 2) & 1);
		gpio.store16(0xc4, 0);
		gpio.store16(0xc4, 2);
	}
	return bits;
}

test("GPIO selects known WarioWare, Drill Dozer, Goodboy Galaxy, and Boktai peripherals", () => {
	for (const code of ["RZWJ", "RZWE", "RZWP"]) {
		assert.ok(makeCartridgeGPIO(code).gpio.device instanceof WarioGPIO, code);
	}
	for (const code of ["V49J", "V49E", "V49P", "2GBP"]) {
		assert.ok(
			makeCartridgeGPIO(code).gpio.device instanceof CartridgeRumble,
			code
		);
	}
	for (const code of ["U3IJ", "U3IE", "U3IP", "U32J", "U32E", "U32P", "U33J"]) {
		const gpio = makeCartridgeGPIO(code).gpio;
		assert.ok(gpio.device instanceof BoktaiGPIO, code);
		assert.ok(gpio.device.rtc instanceof RTC, code);
		assert.ok(gpio.device.lightSensor instanceof LightSensor, code);
	}
	assert.ok(makeCartridgeGPIO("TEST").gpio.device instanceof RTC);
});

test("Boktai light sensor counts clock edges using the selected light level", () => {
	const outputs = [];
	const sensor = new LightSensor({ outputPins: (pins) => outputs.push(pins) }, 100);
	sensor.setPins(2); // Reset and sample the brightest configured light level.
	sensor.setPins(0);
	for (let i = 0; i < 49; ++i) {
		sensor.setPins(1);
		sensor.setPins(0);
	}
	assert.equal(outputs.at(-1) & 8, 0, "49 pulses are below the brightest threshold");
	sensor.setPins(1);
	assert.equal(outputs.at(-1) & 8, 8, "the fiftieth pulse reaches the threshold");

	sensor.setLightLevel(0);
	sensor.setPins(2);
	sensor.setPins(0);
	assert.equal(sensor.sample, 233, "darkest virtual level matches mGBA's ambient reading");
	for (let i = 0; i < 232; ++i) {
		sensor.setPins(1);
		sensor.setPins(0);
	}
	assert.equal(outputs.at(-1) & 8, 0, "232 pulses remain below the darkest virtual threshold");
	sensor.setPins(1);
	assert.equal(outputs.at(-1) & 8, 8, "the 233rd pulse reaches the darkest virtual threshold");

	const expectedSamples = [233, 228, 222, 215, 206, 191, 171, 149, 124, 94, 50];
	for (let index = 0; index < expectedSamples.length; ++index) {
		sensor.setLightLevel(index * 10);
		sensor.setPins(2);
		assert.equal(sensor.sample, expectedSamples[index], `mGBA light level ${index}`);
	}
	sensor.setLightLevel(55);
	sensor.setPins(2);
	assert.equal(sensor.sample, 181, "intermediate slider values interpolate between mGBA levels");
});

test("Goodboy Galaxy product code selects its SRAM save hardware", () => {
	const mmu = saveMemoryMmu("", "2GBP");
	assert.equal(mmu.cart.saveType, "SRAM_V");
	assert.equal(mmu.save.buffer.byteLength, mmu.SIZE_CART_SRAM);
	assert.equal(
		mmu.memory[mmu.REGION_CART_SRAM_MIRROR],
		mmu.memory[mmu.REGION_CART_SRAM]
	);
});

test("WarioWare GPIO returns four dummy bits followed by a 12-bit gyro sample", () => {
	const bits = readGyroStream(1);
	const sample = 0x9e3;
	const expected = [0, 0, 0, 0];
	for (let bit = 11; bit >= 0; --bit) {
		expected.push((sample >> bit) & 1);
	}
	assert.deepEqual(bits, expected);
	assert.deepEqual(readGyroStream(-1).slice(4), Array.from(
		{ length: 12 },
		(_, index) => (0x354 >> (11 - index)) & 1
	));
});

test("WarioWare gyro uses the neutral sample and D-pad fallback", () => {
	assert.deepEqual(readGyroStream(0), [
		0, 0, 0, 0,
		...Array.from({ length: 12 }, (_, index) => (0x6c0 >> (11 - index)) & 1)
	]);
	const rightPressed = 0x03ff & ~(1 << 4);
	const bits = readGyroStream(0, { currentDown: rightPressed });
	assert.equal(bits.slice(4).join(""), (0x9e3).toString(2).padStart(12, "0"));
});

test("GPIO rumble requires an output pin and resets safely when released", async () => {
	const calls = [];
	const actuator = {
		playEffect(type, options) {
			calls.push([type, options]);
			return Promise.resolve("complete");
		},
		reset() {
			calls.push(["reset"]);
			return Promise.resolve("complete");
		}
	};
	const { gpio } = makeCartridgeGPIO("V49E", {
		keypad: { gamepads: [{ connected: true, vibrationActuator: actuator }] }
	});
	gpio.store16(0xc4, 8);
	assert.equal(calls.length, 0, "input pins must not trigger rumble");
	gpio.store16(0xc6, 8);
	gpio.store16(0xc4, 8);
	gpio.store16(0xc4, 8);
	assert.equal(calls.length, 1, "held rumble is throttled");
	assert.equal(calls[0][0], "dual-rumble");
	gpio.store16(0xc4, 0);
	assert.equal(calls.at(-1)[0], "reset");
	await Promise.resolve();
});

test("GPIO rumble follows the selected gamepad and stops the previous actuator", () => {
	const calls = [];
	function makeActuator(name) {
		return {
			playEffect() {
				calls.push(name + ":play");
				return Promise.resolve();
			},
			reset() {
				calls.push(name + ":reset");
				return Promise.resolve();
			}
		};
	}
	const firstPad = { id: "rumble-first", connected: true, vibrationActuator: makeActuator("first") };
	const secondPad = { id: "rumble-second", connected: true, vibrationActuator: makeActuator("second") };
	const keypad = {
		gamepads: [firstPad, secondPad],
		selectedGamepadProfileId: "id:rumble-first",
		getGamepadProfileId(gamepad) { return "id:" + gamepad.id; }
	};
	const { gpio } = makeCartridgeGPIO("V49E", { keypad });
	gpio.store16(0xc6, 8);
	gpio.store16(0xc4, 8);
	assert.deepEqual(calls, ["first:play"]);

	keypad.selectedGamepadProfileId = "id:rumble-second";
	gpio.device.lastRumbleAt = -Infinity;
	gpio.store16(0xc4, 8);
	assert.deepEqual(calls, ["first:play", "first:reset", "second:play"]);

	gpio.store16(0xc4, 0);
	assert.deepEqual(calls, ["first:play", "first:reset", "second:play", "second:reset"]);
});

test("GPIO state restore stops old haptics without replaying them immediately", () => {
	const calls = [];
	const actuator = {
		playEffect() {
			calls.push("play");
			return Promise.resolve();
		},
		reset() {
			calls.push("reset");
			return Promise.resolve();
		}
	};
	const { gpio } = makeCartridgeGPIO("V49E", {
		keypad: { gamepads: [{ connected: true, vibrationActuator: actuator }] }
	});
	gpio.store16(0xc6, 8);
	gpio.store16(0xc4, 8);
	assert.deepEqual(calls, ["play"]);
	const snapshot = gpio.freeze();

	assert.equal(gpio.defrost(snapshot), true);
	assert.deepEqual(calls, ["play", "reset"]);
	assert.equal(gpio.device.rumbleActive, false);

	gpio.device.lastRumbleAt = -Infinity;
	gpio.store16(0xc4, 8);
	assert.deepEqual(calls, ["play", "reset", "play"]);
});

test("GPIO reset contains unsupported rumble actuator failures", () => {
	let attempts = 0;
	const { gpio } = makeCartridgeGPIO("RZWJ", {
		keypad: {
			gamepads: [{
				connected: true,
				vibrationActuator: {
					playEffect() {
						++attempts;
						throw new Error("unsupported");
					}
				}
			}]
		}
	});
	gpio.store16(0xc6, 8);
	assert.doesNotThrow(() => gpio.store16(0xc4, 8));
	assert.doesNotThrow(() => gpio.dispose());
	assert.equal(attempts, 1);
});

test("MMU clear disposes the previous cartridge peripheral", () => {
	const mmu = saveMemoryMmu("SRAM_V");
	const oldCart = mmu.memory[mmu.REGION_CART0];
	let disposed = false;
	oldCart.gpio = { dispose() { disposed = true; } };
	mmu.clear();
	assert.equal(disposed, true);
});

test("tilt cartridge commands sample the gamepad without touching save storage", () => {
	const keypad = {
		getGamepadAxis(index) {
			return index === 0 ? 1 : index === 1 ? -1 : null;
		}
	};
	const mmu = saveMemoryMmu("EEPROM_V", "KYGE", keypad);
	assert.ok(mmu.cart.tiltSensor instanceof TiltSensor);
	assert.equal(mmu.loadU8(0x0e008200), 0x92);
	assert.equal(mmu.loadU8(0x0e008300), 0x83);
	const saveWritePending = mmu.save.writePending;

	mmu.store8(0x0e008000, 0x55);
	mmu.store8(0x0e008100, 0xaa);

	assert.equal(mmu.loadU8(0x0e008200), 0x77);
	assert.equal(mmu.loadU8(0x0e008300), 0x84);
	assert.equal(mmu.loadU8(0x0e008400), 0xc3);
	assert.equal(mmu.loadU8(0x0e008500), 0x02);
	assert.equal(mmu.save.writePending, saveWritePending);
});

test("tilt sensor maps stick travel to typical cartridge axis ranges", () => {
	let axes = [0, 0];
	const sensor = new TiltSensor({ getGamepadAxis(index) { return axes[index]; } });
	assert.equal(sensor.x, 0x392, "X starts at its documented neutral value");
	assert.equal(sensor.y, 0x3a0, "Y starts at its documented neutral value");

	for (const [x, y, expectedX, expectedY] of [
		[-1, -1, 0x2af, 0x2c3],
		[0, 0, 0x392, 0x3a0],
		[1, 1, 0x477, 0x480]
	]) {
		axes = [x, y];
		sensor.sample();
		assert.equal(sensor.x, expectedX);
		assert.equal(sensor.y, expectedY);
	}
});

test("tilt sensor activation is restricted to known product codes", () => {
	const recognized = saveMemoryMmu("EEPROM_V", "KHPJ");
	assert.ok(recognized.cart.tiltSensor instanceof TiltSensor);
	const ordinary = saveMemoryMmu("SRAM_V", "TEST");
	ordinary.store8(0x0e008000, 0x55);
	assert.equal(ordinary.loadU8(0x0e000000), 0x55);
});

test("RTC encodes two-digit years and Sunday-based weekday numbers", () => {
	const rtc = new RTC({});
	const sunday = new Date(2024, 0, 7, 12, 0, 0);
	rtc.updateClock(sunday);
	assert.equal(rtc.time[0], 0x24);
	assert.equal(rtc.time[3], 0);

	const monday = new Date(2024, 0, 8, 12, 0, 0);
	rtc.updateClock(monday);
	assert.equal(rtc.time[0], 0x24);
	assert.equal(rtc.time[3], 1);

	const lastYear = new Date(1999, 11, 31, 12, 0, 0);
	rtc.updateClock(lastYear);
	assert.equal(rtc.time[0], 0x99);
	assert.equal(rtc.time[3], 5);
});
