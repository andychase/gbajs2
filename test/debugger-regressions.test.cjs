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
	assert.equal(window.closed, true);
	assert.equal(window.gba, null);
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
		ConsoleForTest: context.ConsoleForTest,
		MemoryForTest: context.MemoryForTest,
		timers
	};
}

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
	debuggerConsole.cpu = { PC: 15, gprs: new Array(16).fill(0) };
	debuggerConsole.cpu.gprs[debuggerConsole.cpu.PC] = address;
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
	debuggerConsole.cpu = { PC: 15, gprs: new Array(16).fill(0) };
	debuggerConsole.cpu.gprs[15] = address;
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
	assert.equal(debuggerConsole.cpu.gprs[15], address + 4);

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

test("frame-gated resume preserves a breakpoint skip until one instruction can run", () => {
	const { ConsoleForTest } = makeConsoleHarness();
	const debuggerConsole = Object.create(ConsoleForTest.prototype);
	const address = 0x08000100;
	let hits = 0;
	const frameGate = [false, true];
	debuggerConsole.breakpoints = Object.create(null);
	debuggerConsole.breakpoints[address] = true;
	debuggerConsole.skipBreakpointAddress = null;
	debuggerConsole.cpu = { PC: 15, gprs: new Array(16).fill(0) };
	debuggerConsole.cpu.gprs[15] = address;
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
