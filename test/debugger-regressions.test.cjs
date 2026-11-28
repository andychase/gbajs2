const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const mainHtml = fs.readFileSync(path.join(root, "index.html"), "utf8");
const debuggerHtml = fs.readFileSync(path.join(root, "debugger.html"), "utf8");
const consoleSource = fs.readFileSync(
	path.join(root, "resources/console.js"),
	"utf8"
);
const inlineScript = debuggerHtml.match(/<script>\s*([\s\S]*?)<\/script>/)[1];

test("game panel exposes the debugger and explains popup failures", () => {
	assert.match(mainHtml, /id="openDebug"[^>]*>调试器<\/button>/);
	assert.match(mainHtml, /id="debugger-status"[^>]*role="status"/);
	assert.match(mainHtml, /if \(debug && debug\.closed\)/);
	assert.match(mainHtml, /浏览器拦截了调试器窗口/);
	assert.match(mainHtml, /pauseButton\.textContent = gba\.paused \? '继续' : '暂停'/);
	assert.match(debuggerHtml, /id="tileColorDepth"/);
	assert.match(debuggerHtml, /id="tilePalette"/);
	assert.match(debuggerHtml, /id="tileSource"/);
});

test("debugger tile viewer renders 4bpp palettes and 8bpp tiles accurately", () => {
	let canvas;
	const paletteReads = [];
	const tileReads = [];
	const context = vm.createContext({
		document: {
			createElement(name) {
				assert.equal(name, "canvas");
				const drawingContext = {
					clearRect() {},
					createImageData(width, height) {
						return {
							width,
							height,
							data: new Uint8ClampedArray(width * height * 4)
						};
					},
					putImageData(image) {
						canvas.lastImage = image;
					}
				};
				canvas = {
					setAttribute(name, value) {
						this[name] = name === "class" ? value : Number(value);
					},
					getContext() {
						return drawingContext;
					}
				};
				return canvas;
			}
		}
	});
	vm.runInContext(
		consoleSource + "\nglobalThis.TileViewerForTest = TileViewer;",
		context
	);
	const vram = {
		load32(offset) {
			tileReads.push(offset);
			return offset === 0 || offset === 0x10000 || offset === 0x14000 ? 1 : 0;
		},
		loadU8(offset) {
			tileReads.push(offset);
			return offset === 0 || offset === 0x10000 || offset === 0x14000 ? 200 : 0;
		}
	};
	const palette = {
		loadU16(offset) {
			paletteReads.push(offset);
			return 0x001f;
		}
	};
	const viewer = new context.TileViewerForTest(vram, palette);

	assert.equal(viewer.setPalette(2), true);
	assert.equal(paletteReads[0], 66, "4bpp palette 2 starts 32 bytes into BG palette RAM");
	assert.deepEqual(Array.from(canvas.lastImage.data.slice(0, 4)), [248, 0, 0, 255]);
	assert.equal(viewer.view.height, 512, "4bpp shows 2,048 32-byte tiles");

	paletteReads.length = 0;
	assert.equal(viewer.setColorDepth(8), true);
	assert.equal(viewer.view.height, 256, "8bpp shows 1,024 64-byte tiles");
	assert.equal(canvas.lastImage.height, 256);
	assert.equal(paletteReads[0], 400, "8bpp uses color 200 in the shared palette");
	assert.deepEqual(Array.from(canvas.lastImage.data.slice(0, 4)), [248, 0, 0, 255]);

	paletteReads.length = 0;
	tileReads.length = 0;
	assert.equal(viewer.setSource("obj"), true);
	assert.equal(viewer.view.height, 128, "tiled-mode OBJ memory contains 512 8bpp tiles");
	assert.equal(tileReads[0], 0x10000);
	assert.equal(paletteReads[0], 0x200 + 400, "OBJ pixels use the OBJ palette bank");

	paletteReads.length = 0;
	tileReads.length = 0;
	assert.equal(viewer.setColorDepth(4), true);
	assert.equal(viewer.view.height, 256, "tiled-mode OBJ memory contains 1,024 4bpp tiles");
	assert.equal(tileReads[0], 0x10000);
	assert.equal(paletteReads[0], 0x200 + 66);

	vram.video = { backgroundMode: 3 };
	tileReads.length = 0;
	assert.equal(viewer.setSource("obj"), true);
	assert.equal(viewer.view.height, 128, "bitmap modes reserve 16 KiB for OBJ tiles");
	assert.equal(tileReads[0], 0x14000);
	assert.equal(viewer.setSource("invalid"), false);
	assert.equal(viewer.setColorDepth(16), false);
	assert.equal(viewer.setPalette(16), false);
});

function makeDebuggerWindow(parent) {
	const connectionStatus = { textContent: "" };
	const window = {
		location: { origin: "https://emulator.example" },
		opener: parent,
		document: {
			getElementById(id) {
				return id === "connectionStatus" ? connectionStatus : null;
			}
		},
		closed: false,
		close() {
			this.closed = true;
			this.onunload();
		}
	};
	window.window = window;
	window.console = { log() {} };
	window.connectionStatus = connectionStatus;
	window.Console = function Console(gba) {
		this.gba = gba;
		this.stopDebuggerLoop = function () {
			this.gba.debuggerLoopStopped = true;
		};
		this.restoreLogger = function () {
			this.gba.loggerRestored = true;
		};
	};
	vm.runInNewContext(inlineScript, window);
	return window;
}

test("loading a savestate pauses before starting asynchronous decoding", () => {
	let paused = false;
	let defrosted = null;
	const file = { name: "state.png" };
	const window = makeDebuggerWindow(null);
	window.gba = {
		ERROR() {},
		DEBUG() {},
		defrost(state) {
			assert.equal(paused, true);
			defrosted = state;
		}
	};
	window.gbaCon = {
		pause() {
			paused = true;
		}
	};
	window.Serializer = {
		deserializePNG(stateFile, callback) {
			assert.equal(stateFile, file);
			assert.equal(paused, true);
			callback({ cpu: "restored" }, null);
		}
	};

	window.loadSavestate(file);

	assert.equal(paused, true);
	assert.deepEqual(defrosted, { cpu: "restored" });
});

test("parent disconnect restores the emulator hook and closes without a null access", () => {
	const messages = [];
	const gba = {
		LOG_ERROR: 1,
		LOG_WARN: 2,
		LOG_DEBUG: 16,
		doStep() {},
		waitFrame() {},
		DEBUG() {}
	};
	const parent = {
		gba,
		postMessage(...message) {
			messages.push(message);
		}
	};
	const window = makeDebuggerWindow(parent);
	window.onmessage({
		source: parent,
		origin: window.location.origin,
		data: "connect"
	});
	assert.equal(messages[0][0], "connected");

	assert.doesNotThrow(() => {
		window.onmessage({
			source: parent,
			origin: window.location.origin,
			data: "disconnect"
		});
	});

	assert.equal(gba.doStep, gba.waitFrame);
	assert.equal(gba.debuggerLoopStopped, true);
	assert.equal(gba.loggerRestored, true);
	assert.equal(window.closed, true);
	assert.equal(window.gba, null);
});

test("reconnecting the debugger restores the prior logger before replacing its console", () => {
	const messages = [];
	const parent = {
		gba: {
			LOG_ERROR: 1,
			LOG_WARN: 2,
			LOG_DEBUG: 16,
			logLevel: 1,
			rom: { title: "Test game" },
			DEBUG() {},
			waitFrame() {},
			doStep() {}
		},
		postMessage(...message) { messages.push(message); }
	};
	const window = makeDebuggerWindow(parent);
	const connect = () => window.onmessage({
		source: parent,
		origin: window.location.origin,
		data: "connect"
	});

	connect();
	const firstConsole = window.gbaCon;
	connect();

	assert.equal(parent.gba.loggerRestored, true);
	assert.equal(parent.gba.debuggerLoopStopped, true);
	assert.notEqual(window.gbaCon, firstConsole);
	assert.equal(messages.length, 2);
});

test("manually closing the debugger restores its logger and stepping hook", () => {
	const window = makeDebuggerWindow(null);
	const core = {
		waitFrame() {},
		doStep() {}
	};
	let restored = 0;
	window.gba = core;
	window.gbaCon = { restoreLogger() { ++restored; } };
	window.gbaCon.stopDebuggerLoop = function () { ++restored; };

	window.onunload();

	assert.equal(restored, 2);
	assert.equal(core.doStep, core.waitFrame);
});

test("debugger restores the prior logger and log level when it disconnects", () => {
	const { ConsoleForTest } = makeConsoleHarness();
	const previousLogger = function () {};
	const debugLogger = function () {};
	const core = {
		log: debugLogger,
		logLevel: 19,
		setLogger(logger) { this.log = logger; }
	};
	const debuggerConsole = Object.create(ConsoleForTest.prototype);
	debuggerConsole.gba = core;
	debuggerConsole.logger = debugLogger;
	debuggerConsole.previousLogger = previousLogger;
	debuggerConsole.previousLogLevel = 3;

	debuggerConsole.restoreLogger();

	assert.equal(core.log, previousLogger);
	assert.equal(core.logLevel, 3);
});

function makeConsoleHarness() {
	const nodes = Object.create(null);
	const timers = [];
	const panel = () => ({
		attributes: Object.create(null),
		setAttribute(name, value) {
			this.attributes[name] = value;
		},
		removeAttribute(name) {
			delete this.attributes[name];
		}
	});
	nodes.registers = panel();
	nodes.memory = panel();
	const consoleList = {
		children: [],
		scrollTop: 0,
		scrollHeight: 100,
		offsetHeight: 50,
		get firstChild() {
			return this.children[0] || null;
		},
		appendChild(node) {
			this.children.push(node);
			return node;
		},
		removeChild(node) {
			const index = this.children.indexOf(node);
			if (index !== -1) {
				this.children.splice(index, 1);
			}
			return node;
		}
	};
	nodes.console = consoleList;
	const breakpointList = {
		children: [],
		appendChild(node) {
			this.children.push(node);
			if (node.id) {
				nodes[node.id] = node;
			}
			return node;
		}
	};
	const document = {
		getElementById(id) {
			return id === "breakpointView" ? breakpointList : nodes[id] || null;
		},
		createElement(tagName) {
			return {
				tagName,
				children: [],
				setAttribute(name, value) {
					this[name] = value;
				},
				addEventListener(name, callback) {
					this[name] = callback;
				},
				appendChild(node) {
					this.children.push(node);
					return node;
				}
			};
		},
		createTextNode(textContent) {
			return { textContent };
		}
	};
	const context = vm.createContext({
		document,
		setTimeout(callback) {
			timers.push(callback);
			return timers.length;
		},
		hex: (number) =>
			"0x" + (number >>> 0).toString(16).toUpperCase().padStart(8, "0")
	});
	vm.runInContext(
		`${consoleSource}\nglobalThis.ConsoleForTest = Console;\nglobalThis.MemoryForTest = Memory;`,
		context
	);
	return {
		breakpointList,
		consoleList,
		ConsoleForTest: context.ConsoleForTest,
		MemoryForTest: context.MemoryForTest,
		timers
	};
}

test("debugger keeps only the newest log entries in memory and in the log view", () => {
	const { consoleList, ConsoleForTest } = makeConsoleHarness();
	const debuggerConsole = Object.create(ConsoleForTest.prototype);
	debuggerConsole.gba = {
		LOG_ERROR: 1,
		LOG_WARN: 2,
		LOG_STUB: 4,
		LOG_INFO: 8,
		LOG_DEBUG: 16
	};
	debuggerConsole.logQueue = [];
	debuggerConsole.stillRunning = true;
	debuggerConsole.ul = consoleList;

	for (let index = 0; index < ConsoleForTest.MAX_LOG_ENTRIES + 5; ++index) {
		debuggerConsole.log(debuggerConsole.gba.LOG_INFO, "pending-" + index);
	}
	assert.equal(debuggerConsole.logQueue.length, ConsoleForTest.MAX_LOG_ENTRIES);
	assert.equal(debuggerConsole.logQueue[0], "[INFO] pending-5");

	debuggerConsole.flushLog();
	debuggerConsole.stillRunning = false;
	for (let index = 0; index < 10; ++index) {
		debuggerConsole.log(debuggerConsole.gba.LOG_INFO, "live-" + index);
	}

	assert.equal(consoleList.children.length, ConsoleForTest.MAX_LOG_ENTRIES);
	assert.equal(consoleList.children[0].textContent, "[INFO] pending-15");
	assert.equal(consoleList.children.at(-1).textContent, "[INFO] live-9");
	assert.equal(debuggerConsole.logQueue.length, 0);
});

test("memory viewer preserves unsigned GBA addresses and wraps only at 32-bit bounds", () => {
	const { MemoryForTest } = makeConsoleHarness();
	const rows = [{ offset: 0 }, { offset: 16 }, { offset: 32 }];
	const memory = Object.create(MemoryForTest.prototype);
	memory.ul = { children: rows, parentElement: { scrollTop: 0 } };
	memory.scrollTop = 10;
	memory.rowHeight = 16;
	memory.refresh = () => {};

	assert.equal(memory.scrollTo(0x80000000), true);
	assert.deepEqual(rows.map((row) => row.offset), [0x7ffffff0, 0x80000000, 0x80000010]);
	assert.equal(memory.ul.parentElement.scrollTop, 26);

	assert.equal(memory.scrollTo(0xffffffff), true);
	assert.deepEqual(rows.map((row) => row.offset), [0xffffffe0, 0xfffffff0, 0]);
	assert.equal(memory.scrollTo(-1), false);
	assert.equal(memory.scrollTo(0x100000000), false);
	assert.equal(memory.scrollTo(Number.MAX_SAFE_INTEGER + 1), false);
});

test("adding a breakpoint twice creates one entry and stops at its address", () => {
	const { breakpointList, ConsoleForTest } = makeConsoleHarness();
	const debuggerConsole = Object.create(ConsoleForTest.prototype);
	const address = 0x08000000;
	let hitCount = 0;
	debuggerConsole.breakpoints = Object.create(null);
	debuggerConsole.cpu = { PC: 15, instructionWidth: 4, gprs: new Array(16).fill(0) };
	debuggerConsole.cpu.gprs[debuggerConsole.cpu.PC] = address + 4;
	debuggerConsole.gba = { waitFrame: () => true };
	debuggerConsole.breakpointHit = () => {
		hitCount++;
	};

	assert.equal(debuggerConsole.addBreakpoint("08000000"), true);
	assert.equal(debuggerConsole.addBreakpoint("0x08000000"), true);
	assert.equal(breakpointList.children.length, 1);
	assert.equal(breakpointList.children[0].id, "bp" + address);
	assert.equal(debuggerConsole.testBreakpoints(), false);
	assert.equal(hitCount, 1);
});

test("invalid breakpoint text is ignored", () => {
	const { breakpointList, ConsoleForTest } = makeConsoleHarness();
	const debuggerConsole = Object.create(ConsoleForTest.prototype);
	debuggerConsole.breakpoints = Object.create(null);

	assert.equal(debuggerConsole.addBreakpoint("08000000oops"), false);
	assert.equal(debuggerConsole.addBreakpoint("-1"), false);
	assert.equal(breakpointList.children.length, 0);
});

test("breakpoints use the current ARM or Thumb instruction address", () => {
	const { ConsoleForTest } = makeConsoleHarness();
	for (const instructionWidth of [4, 2]) {
		const address = 0x08000000 + instructionWidth;
		const debuggerConsole = Object.create(ConsoleForTest.prototype);
		debuggerConsole.breakpoints = Object.create(null);
		debuggerConsole.breakpoints[address] = true;
		debuggerConsole.cpu = {
			PC: 15,
			instructionWidth,
			gprs: new Array(16).fill(0)
		};
		debuggerConsole.cpu.gprs[15] = address + instructionWidth;
		debuggerConsole.gba = { waitFrame: () => true };

		assert.equal(debuggerConsole.currentInstructionAddress(), address);
		assert.equal(debuggerConsole.shouldStopAtBreakpoint(), true);
	}
});

test("debugger graphics viewers follow the active renderer after fallback", () => {
	const { ConsoleForTest } = makeConsoleHarness();
	const oldPalette = {};
	const oldVram = {};
	const newPalette = {};
	const newVram = {};
	let redraws = 0;
	const debuggerConsole = Object.create(ConsoleForTest.prototype);
	debuggerConsole.gba = {
		video: { renderPath: { palette: newPalette, vram: newVram } }
	};
	debuggerConsole.paletteView = { palette: oldPalette };
	debuggerConsole.tileView = { palette: oldPalette, vram: oldVram };
	debuggerConsole.activeView = { redraw() { ++redraws; } };
	debuggerConsole.updateGPRs = () => {};
	debuggerConsole.updateCPSR = () => {};
	debuggerConsole.memory = { refreshAll() {} };

	debuggerConsole.update();

	assert.equal(debuggerConsole.paletteView.palette, newPalette);
	assert.equal(debuggerConsole.tileView.palette, newPalette);
	assert.equal(debuggerConsole.tileView.vram, newVram);
	assert.equal(redraws, 1);
});

test("slow run stops at a breakpoint, resumes through it once, and cancels stale work", () => {
	const { ConsoleForTest, timers } = makeConsoleHarness();
	const address = 0x08000000;
	let steps = 0;
	let hits = 0;
	const debuggerConsole = Object.create(ConsoleForTest.prototype);
	debuggerConsole.stillRunning = false;
	debuggerConsole.runGeneration = 0;
	debuggerConsole.skipBreakpointAddress = null;
	debuggerConsole.breakpoints = Object.create(null);
	debuggerConsole.breakpoints[address] = true;
	debuggerConsole.cpu = { PC: 15, instructionWidth: 4, gprs: new Array(16).fill(0) };
	debuggerConsole.cpu.gprs[15] = address + 4;
	debuggerConsole.gba = { LOG_DEBUG: 16 };
	debuggerConsole.step = function () {
		steps++;
		this.cpu.gprs[15] += 4;
	};
	debuggerConsole.flushLog = () => {};
	debuggerConsole.log = () => {};
	debuggerConsole.pause = function () {
		this.stillRunning = false;
		++this.runGeneration;
	};
	debuggerConsole.breakpointHit = function () {
		hits++;
		this.pause();
	};

	debuggerConsole.runVisible();
	timers.shift()();
	assert.equal(hits, 1);
	assert.equal(steps, 0);

	debuggerConsole.runVisible();
	timers.shift()();
	assert.equal(steps, 1);
	assert.equal(debuggerConsole.cpu.gprs[15], address + 8);

	debuggerConsole.pause();
	timers.shift()();
	assert.equal(steps, 1);
});

test("visible debugger stepping keeps its run loop active between instructions", () => {
	const { ConsoleForTest, timers } = makeConsoleHarness();
	let steps = 0;
	const debuggerConsole = Object.create(ConsoleForTest.prototype);
	debuggerConsole.stillRunning = false;
	debuggerConsole.runGeneration = 0;
	debuggerConsole.nextGamepadPollAt = 0;
	debuggerConsole.cpu = { step() { ++steps; } };
	debuggerConsole.gba = { LOG_DEBUG: 16 };
	debuggerConsole.shouldStopAtBreakpoint = () => false;
	debuggerConsole.update = () => {};
	debuggerConsole.flushLog = () => {};
	debuggerConsole.log = () => {};
	debuggerConsole.pause = function () {
		this.stillRunning = false;
		++this.runGeneration;
	};

	debuggerConsole.runVisible();
	timers.shift()();
	assert.equal(steps, 1);
	assert.equal(debuggerConsole.stillRunning, true);
	assert.equal(timers.length, 1);

	debuggerConsole.pause();
	timers.shift()();
	assert.equal(steps, 1);
});

test("single-step pauses an active run loop before advancing one instruction", () => {
	const { ConsoleForTest } = makeConsoleHarness();
	const events = [];
	const debuggerConsole = Object.create(ConsoleForTest.prototype);
	debuggerConsole.stillRunning = true;
	debuggerConsole.runGeneration = 4;
	debuggerConsole.skipBreakpointAddress = 0x08000000;
	debuggerConsole.cpu = {
		step() { events.push("step"); }
	};
	debuggerConsole.gba = {
		LOG_DEBUG: 16,
		keypad: { pollGamepads() { events.push("poll"); } }
	};
	debuggerConsole.update = () => {};
	debuggerConsole.log = () => {};
	debuggerConsole.pause = function () {
		events.push("pause");
		this.stillRunning = false;
		++this.runGeneration;
	};

	debuggerConsole.step();

	assert.deepEqual(events, ["pause", "poll", "step"]);
	assert.equal(debuggerConsole.stillRunning, false);
	assert.equal(debuggerConsole.runGeneration, 5);
	assert.equal(debuggerConsole.skipBreakpointAddress, null);
});

test("single-step pauses the emulator loop even before debugger playback starts", () => {
	const { ConsoleForTest } = makeConsoleHarness();
	const events = [];
	const debuggerConsole = Object.create(ConsoleForTest.prototype);
	debuggerConsole.stillRunning = false;
	debuggerConsole.cpu = { step() { events.push("step"); } };
	debuggerConsole.gba = {
		running: true,
		LOG_DEBUG: 16,
		keypad: { pollGamepads() { events.push("poll"); } }
	};
	debuggerConsole.update = () => {};
	debuggerConsole.log = () => {};
	debuggerConsole.pause = function () {
		events.push("pause");
		this.gba.running = false;
		this.stillRunning = false;
		++this.runGeneration;
	};

	debuggerConsole.step();

	assert.deepEqual(events, ["pause", "poll", "step"]);
});

test("visible run pauses the emulator loop before scheduling instruction steps", () => {
	const { ConsoleForTest, timers } = makeConsoleHarness();
	const events = [];
	const debuggerConsole = Object.create(ConsoleForTest.prototype);
	debuggerConsole.stillRunning = false;
	debuggerConsole.runGeneration = 0;
	debuggerConsole.nextGamepadPollAt = 0;
	debuggerConsole.gba = { running: true, LOG_DEBUG: 16 };
	debuggerConsole.cpu = { step() { events.push("step"); } };
	debuggerConsole.shouldStopAtBreakpoint = () => false;
	debuggerConsole.update = () => {};
	debuggerConsole.flushLog = () => {};
	debuggerConsole.log = () => {};
	debuggerConsole.pause = function () {
		events.push("pause");
		this.gba.running = false;
		this.stillRunning = false;
		++this.runGeneration;
	};

	debuggerConsole.runVisible();

	assert.deepEqual(events, ["pause"]);
	timers.shift()();
	assert.deepEqual(events, ["pause", "step"]);
});

test("stopping a debugger loop invalidates queued instruction work", () => {
	const { ConsoleForTest, timers } = makeConsoleHarness();
	let steps = 0;
	const debuggerConsole = Object.create(ConsoleForTest.prototype);
	debuggerConsole.stillRunning = false;
	debuggerConsole.runGeneration = 0;
	debuggerConsole.gba = { step() { ++steps; } };
	debuggerConsole.log = () => {};
	debuggerConsole.pause = function () {
		this.stillRunning = false;
		++this.runGeneration;
	};

	debuggerConsole.runVisible();
	debuggerConsole.stopDebuggerLoop();
	timers.shift()();

	assert.equal(steps, 0);
	assert.equal(debuggerConsole.stillRunning, false);
});

test("frame-gated resume preserves a breakpoint skip until one instruction can run", () => {
	const { ConsoleForTest } = makeConsoleHarness();
	const debuggerConsole = Object.create(ConsoleForTest.prototype);
	const address = 0x08000100;
	let hits = 0;
	const frameGate = [false, true];
	debuggerConsole.breakpoints = Object.create(null);
	debuggerConsole.breakpoints[address] = true;
	debuggerConsole.skipBreakpointAddress = null;
	debuggerConsole.cpu = { PC: 15, instructionWidth: 4, gprs: new Array(16).fill(0) };
	debuggerConsole.cpu.gprs[15] = address + 4;
	debuggerConsole.gba = { waitFrame: () => frameGate.shift() };
	debuggerConsole.breakpointHit = () => { hits++; };

	assert.equal(debuggerConsole.testBreakpoints(), false);
	assert.equal(debuggerConsole.skipBreakpointAddress, address);
	assert.equal(debuggerConsole.testBreakpoints(), false);
	assert.equal(debuggerConsole.skipBreakpointAddress, address);
	assert.equal(debuggerConsole.testBreakpoints(), true);
	assert.equal(debuggerConsole.skipBreakpointAddress, null);
	assert.equal(hits, 1);
});

test("pausing before a queued frame step prevents it from advancing the emulator", () => {
	const { ConsoleForTest, timers } = makeConsoleHarness();
	let steps = 0;
	const debuggerConsole = Object.create(ConsoleForTest.prototype);
	debuggerConsole.stillRunning = false;
	debuggerConsole.runGeneration = 0;
	debuggerConsole.gba = { step() { steps++; } };
	debuggerConsole.log = () => {};
	debuggerConsole.pause = function () {
		this.stillRunning = false;
		++this.runGeneration;
	};

	debuggerConsole.runFrame();
	debuggerConsole.pause();
	timers.shift()();
	assert.equal(steps, 0);
});
