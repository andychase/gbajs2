const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { makeHeadlessContext } = require("../scripts/headless-runner.js");

const root = path.resolve(__dirname, "..");
const mainHtml = fs.readFileSync(path.join(root, "index.html"), "utf8");
const debuggerHtml = fs.readFileSync(path.join(root, "debugger.html"), "utf8");
const consoleSource = fs.readFileSync(
	path.join(root, "resources/console.js"),
	"utf8"
);
const disassemblerSource = fs.readFileSync(
	path.join(root, "resources/disassembler.js"),
	"utf8"
);
const inlineScript = debuggerHtml.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
const enableDebugStart = mainHtml.indexOf("function enableDebug()");
const enableDebugEnd = mainHtml.indexOf("function reportFullscreenStatus(", enableDebugStart);
const enableDebugScript = mainHtml.slice(enableDebugStart, enableDebugEnd);

test("game panel exposes the debugger and explains popup failures", () => {
	assert.match(mainHtml, /id="openDebug"[^>]*>调试器<\/button>/);
	assert.match(mainHtml, /id="debugger-status"[^>]*role="status"/);
	assert.match(mainHtml, /if \(debug && debug\.closed\)/);
	assert.match(mainHtml, /浏览器拦截了调试器窗口/);
	assert.match(mainHtml, /pauseButton\.textContent = gba\.paused \? '继续' : '暂停'/);
	assert.match(debuggerHtml, /id="tileColorDepth"/);
	assert.match(debuggerHtml, /id="tilePalette"/);
	assert.match(debuggerHtml, /id="tileSource"/);
	assert.match(debuggerHtml, /id="backgroundMapControls"/);
	assert.match(debuggerHtml, /id="mapBackground"/);
	assert.match(debuggerHtml, /id="breakpointCondition"/);
	assert.match(debuggerHtml, /id="watchpointControls"/);
	assert.match(debuggerHtml, /id="watchpointAccess"/);
	assert.match(debuggerHtml, /id="memoryWriteControls"/);
	assert.match(debuggerHtml, /id="memoryWriteAddress"/);
	assert.match(debuggerHtml, /id="memoryWriteValue"/);
	assert.match(debuggerHtml, /id="instructionContext"/);
	assert.match(debuggerHtml, /id="instructionAddress"/);
	assert.match(debuggerHtml, /id="instructionAssembly"/);
	assert.match(debuggerHtml, /gbaCon\.stepOver\(\)/);
	assert.match(debuggerHtml, />跳过调用<\/button>/);
	assert.match(debuggerHtml, /resources\/disassembler\.js/);
	assert.match(debuggerHtml, /goToCurrentInstruction\(\)/);
	assert.match(debuggerHtml, /id="inputState"/);
	assert.match(debuggerHtml, /id="input-state-status"[^>]*aria-live="polite"/);
	assert.match(debuggerHtml, /id="main" inert aria-disabled="true"/);
	assert.match(debuggerHtml, /id="memory" class="panel" inert aria-disabled="true"/);
	assert.match(debuggerHtml, /仅支持外部\/内部工作 RAM/);
});

function makeMemoryWriteDebugger() {
	const elements = new Map();
	for (const [id, values] of Object.entries({
		memoryWriteAddress: { value: "" },
		memoryWriteValue: { value: "" },
		memoryWriteStatus: { textContent: "" }
	})) {
		elements.set(id, values);
	}
	const window = {
		location: { origin: "https://emulator.example" },
		document: { getElementById(id) { return elements.get(id) || null; } },
		console: { log() {} },
		hex(number, leading, usePrefix) {
			const value = (number >>> 0).toString(16).toUpperCase().padStart(leading || 8, "0");
			return usePrefix === false ? value : "0x" + value;
		}
	};
	window.window = window;
	vm.runInNewContext(inlineScript, window);
	return { window, elements };
}

test("debugger byte editor pauses and writes only allocated EWRAM and IWRAM", () => {
	const { window, elements } = makeMemoryWriteDebugger();
	const writes = [];
	const refreshes = [];
	window.gba = {
		running: true,
		mmu: {
			store8(address, value) {
				assert.equal(window.gba.running, false, "RAM write follows pause");
				writes.push([address, value]);
			}
		}
	};
	window.gbaCon = {
		stillRunning: true,
		pause() {
			this.stillRunning = false;
			window.gba.running = false;
		},
		memory: {
			scrollTo(address) { refreshes.push(["scroll", address]); },
			refreshAll() { refreshes.push(["refresh"]); }
		}
	};
	const address = elements.get("memoryWriteAddress");
	const value = elements.get("memoryWriteValue");
	const status = elements.get("memoryWriteStatus");
	address.value = "0x0203FFFF";
	value.value = "ff";
	assert.equal(window.writeDebugMemoryByteFromInput(), true);
	assert.deepEqual(writes, [[0x0203ffff, 0xff]]);
	assert.deepEqual(refreshes, [["scroll", 0x0203ffff], ["refresh"]]);
	assert.match(status.textContent, /已暂停并写入 0x0203FFFF = FF/);
	assert.equal(value.value, "");

	address.value = "03007fff";
	value.value = "a";
	assert.equal(window.writeDebugMemoryByteFromInput(), true);
	assert.deepEqual(writes.at(-1), [0x03007fff, 0x0a]);
});

test("debugger byte editor rejects non-RAM addresses, invalid bytes, and state restore", () => {
	const { window, elements } = makeMemoryWriteDebugger();
	const writes = [];
	window.gba = { mmu: { store8(address, value) { writes.push([address, value]); } } };
	window.gbaCon = { pause() { throw new Error("must not pause invalid edits"); } };
	const address = elements.get("memoryWriteAddress");
	const value = elements.get("memoryWriteValue");
	const status = elements.get("memoryWriteStatus");
	for (const invalidAddress of [
		"02040000", "03008000", "04000000", "08000000", "0E000000", "xyz"
	]) {
		address.value = invalidAddress;
		value.value = "01";
		assert.equal(window.writeDebugMemoryByteFromInput(), false, invalidAddress);
		assert.equal(writes.length, 0);
	}
	address.value = "02000000";
	for (const invalidValue of ["", "100", "-1", "gg"]) {
		value.value = invalidValue;
		assert.equal(window.writeDebugMemoryByteFromInput(), false, invalidValue);
		assert.equal(writes.length, 0);
	}
	window.stateRestoreInProgress = true;
	value.value = "01";
	assert.equal(window.writeDebugMemoryByteFromInput(), false);
	assert.match(status.textContent, /状态快照正在恢复/);
	assert.equal(writes.length, 0);
});

test("debugger byte editor updates real GBA working RAM through the MMU", () => {
	const { window, elements } = makeMemoryWriteDebugger();
	const { gba } = makeRealDebuggerMachine();
	window.gba = gba;
	window.gbaCon = {
		pause() { gba.pause(); },
		memory: { scrollTo() {}, refreshAll() {} }
	};
	for (const [address, value] of [[0x02000000, 0xa5], [0x03007fff, 0x3c]]) {
		elements.get("memoryWriteAddress").value = address.toString(16);
		elements.get("memoryWriteValue").value = value.toString(16);
		assert.equal(window.writeDebugMemoryByteFromInput(), true);
		assert.equal(gba.mmu.loadU8(address), value);
	}
});

function makeWatchpointDebugger() {
	const elements = new Map();
	function makeElement(tagName) {
		return {
			tagName,
			children: [],
			listeners: Object.create(null),
			appendChild(child) {
				child.parentNode = this;
				this.children.push(child);
				if (child.id) {
					elements.set(child.id, child);
				}
				return child;
			},
			removeChild(child) {
				const index = this.children.indexOf(child);
				if (index >= 0) {
					this.children.splice(index, 1);
				}
				child.parentNode = null;
				elements.delete(child.id);
				return child;
			},
			addEventListener(type, callback) {
				this.listeners[type] = callback;
			},
			setAttribute(name, value) {
				this[name] = value;
			},
			textContent: ""
		};
	}
	const watchpointView = makeElement("ul");
	elements.set("watchpointView", watchpointView);
	for (const id of ["instructionAddress", "instructionMode", "instructionOpcode", "instructionAssembly"]) {
		elements.set(id, makeElement("output"));
	}
	const document = {
		getElementById(id) { return elements.get(id) || null; },
		createElement(tagName) { return makeElement(tagName); }
	};
	const context = vm.createContext({
		document,
		hex(number, leading, usePrefix) {
			let value = (number >>> 0).toString(16).toUpperCase();
			value = value.padStart(leading || 8, "0");
			return usePrefix === false ? value : "0x" + value;
		}
	});
	vm.runInContext(
		disassemblerSource + "\n" + consoleSource + "\nglobalThis.ConsoleForWatchpointTest = Console;",
		context
	);
	const mmu = {
		load8() { return -1; },
		loadU8() { return 0x5a; },
		load16() { return -1; },
		loadU16() { return 0x1234; },
		load32() { return 0x89abcdef; },
		store8() {},
		store16() {},
		store32() {}
	};
	const cpu = {
		PC: 15,
		instructionWidth: 4,
		gprs: new Int32Array(16),
		mmu,
		loadInstruction(address) { return mmu.load32(address); },
		switchExecMode() {
			this.loadInstruction = function (address) { return mmu.load16(address); };
		}
	};
	cpu.gprs[cpu.PC] = 0x08000004;
	const logs = [];
	const debuggerConsole = Object.create(context.ConsoleForWatchpointTest.prototype);
	Object.assign(debuggerConsole, {
		cpu,
		gba: {
			cpu,
			mmu,
			LOG_DEBUG: 1,
			log(level, message) { logs.push(message); }
		},
		watchpoints: [],
		nextWatchpointId: 1,
		activeWatchpointCount: 0,
		pendingWatchpoint: null,
		watchpointSampling: false,
		watchpointHooks: [],
		instructionFetchDepth: 0,
		logQueue: [],
		stillRunning: false,
		paused: false,
		pause() {
			this.paused = true;
			this.watchpointSampling = false;
		},
		update() {},
		flushLog() {}
	});
	return { debuggerConsole, cpu, mmu, logs, watchpointView, elements };
}

test("debugger instruction context shows ARM and Thumb opcodes and jumps to memory", () => {
	const { debuggerConsole, cpu, mmu, elements } = makeWatchpointDebugger();
	const addresses = [];
	cpu.MODE_THUMB = 1;
	cpu.execMode = 0;
	cpu.instructionWidth = 4;
	cpu.instruction = { address: 0x08000000, opcode: 0xe1a00000 };
	debuggerConsole.memory = {
		scrollTo(address) {
			addresses.push(address);
			return true;
		}
	};

	debuggerConsole.updateInstructionView();
	assert.equal(elements.get("instructionAddress").textContent, "0x08000000");
	assert.equal(elements.get("instructionMode").textContent, "ARM");
	assert.equal(elements.get("instructionOpcode").textContent, "0xE1A00000");
	assert.equal(elements.get("instructionAssembly").textContent, "MOV R0, R0");
	assert.equal(debuggerConsole.goToCurrentInstruction(), true);
	assert.deepEqual(addresses, [0x08000000]);

	cpu.execMode = cpu.MODE_THUMB;
	cpu.instructionWidth = 2;
	cpu.instruction = null;
	cpu.gprs[cpu.PC] = 0x08000002;
	mmu.loadInstruction16 = (address) => {
		assert.equal(address, 0x08000000);
		return -2368; // Signed 16-bit representation of 0xF6C0.
	};
	debuggerConsole.updateInstructionView();
	assert.equal(elements.get("instructionAddress").textContent, "0x08000000");
	assert.equal(elements.get("instructionMode").textContent, "Thumb");
	assert.equal(elements.get("instructionOpcode").textContent, "0xF6C0");
	assert.match(elements.get("instructionAssembly").textContent, /^BL prefix /);
});

test("debugger step-over recognizes ARM BL and a complete Thumb BL pair", () => {
	const { debuggerConsole, cpu, mmu } = makeWatchpointDebugger();
	cpu.instruction = { address: 0x08000000, opcode: 0xeb000001 };
	assert.equal(debuggerConsole.getStepOverTargetAddress(), 0x08000004);

	cpu.MODE_THUMB = 1;
	cpu.execMode = cpu.MODE_THUMB;
	cpu.gprs[cpu.PC] = 0x08000002;
	cpu.instructionWidth = 2;
	cpu.instruction = { address: 0x08000000, opcode: 0xf000 };
	mmu.loadInstruction16 = (address) => address === 0x08000002 ? 0xf800 : 0;
	assert.equal(debuggerConsole.getStepOverTargetAddress(), 0x08000004);
	mmu.loadInstruction16 = () => 0x1234;
	assert.equal(debuggerConsole.getStepOverTargetAddress(), null, "an incomplete Thumb call is a single step");

	cpu.execMode = 0;
	cpu.instructionWidth = 4;
	cpu.gprs[cpu.PC] = 0x08000004;
	cpu.instruction = { address: 0x08000000, opcode: 0xea000000 };
	assert.equal(debuggerConsole.getStepOverTargetAddress(), null, "ordinary ARM branches are not calls");
});

test("debugger step-over runs to its return address and falls back to single-step", () => {
	const { debuggerConsole, cpu } = makeWatchpointDebugger();
	cpu.instruction = { address: 0x08000000, opcode: 0xeb000000 };
	debuggerConsole.gba.waitFrame = function () {};
	let runCalls = 0;
	debuggerConsole.run = () => { ++runCalls; };
	assert.equal(debuggerConsole.stepOver(), true);
	assert.equal(debuggerConsole.stepOverTargetAddress, 0x08000004);
	assert.equal(runCalls, 1);

	cpu.instruction = { address: 0x08000000, opcode: 0xe1a00000 };
	let stepCalls = 0;
	debuggerConsole.step = () => { ++stepCalls; };
	assert.equal(debuggerConsole.stepOver(), false);
	assert.equal(debuggerConsole.stepOverTargetAddress, null, "single-step fallback clears temporary call targets");
	assert.equal(stepCalls, 1);
});

test("debugger step-over stops at the return address after honoring user breakpoints", () => {
	const { debuggerConsole, cpu, logs } = makeWatchpointDebugger();
	const target = 0x08000004;
	cpu.instruction = { address: target, opcode: 0xe1a00000 };
	debuggerConsole.breakpoints = Object.create(null);
	debuggerConsole.breakpointConditions = Object.create(null);
	debuggerConsole.stepOverTargetAddress = target;
	debuggerConsole.gba.waitFrame = () => true;
	debuggerConsole.gba.doStep = debuggerConsole.gba.waitFrame;
	debuggerConsole.log = (level, message) => logs.push(message);

	assert.equal(debuggerConsole.testBreakpoints(), false);
	assert.equal(debuggerConsole.stepOverTargetAddress, null);
	assert.equal(debuggerConsole.paused, true);
	assert.match(logs[0], /Step over completed at 0x08000004/);

	debuggerConsole.paused = false;
	debuggerConsole.stepOverTargetAddress = target;
	debuggerConsole.breakpoints[target] = true;
	assert.equal(debuggerConsole.testBreakpoints(), false);
	assert.match(logs[1], /Hit breakpoint at 0x08000004/);
});

test("debugger disassembler decodes common ARM and Thumb instructions with raw fallback", () => {
	const context = vm.createContext({});
	vm.runInContext(disassemblerSource, context);
	const decode = context.GBAInstructionDisassembler.disassemble;

	assert.equal(decode(0xe3a00001, false, 0x08000000), "MOV R0, #0x1");
	assert.equal(decode(0xe12fff1e, false, 0x08000000), "BX LR");
	assert.equal(decode(0xeb000000, false, 0x08000000), "BL 0x8000008");
	assert.equal(decode(0xe10f0000, false, 0x08000000), "MRS R0, CPSR");
	assert.equal(decode(0xe129f001, false, 0x08000000), "MSR CPSR_fc, R1");
	assert.equal(decode(0xe0810392, false, 0x08000000), "UMULL R0, R1, R2, R3");
	assert.equal(decode(0xe0c10392, false, 0x08000000), "SMULL R0, R1, R2, R3");
	assert.equal(decode(0xe1d100b4, false, 0x08000000), "LDRH R0, [R1, #0x4]");
	assert.equal(decode(0xf0000000, false, 0x08000000), ".word 0xF0000000");
	assert.equal(decode(0x2001, true, 0x08000000), "MOV R0, #1");
	assert.equal(decode(0x4700, true, 0x08000000), "BX R0");
	assert.equal(decode(0xe7fe, true, 0x08000000), "B 0x8000000");
	assert.equal(decode(0xde00, true, 0x08000000), ".hword 0xDE00");
	assert.equal(decode(0x4780, true, 0x08000000), ".hword 0x4780");
});

test("debugger read watchpoints match byte ranges and pause after the access", () => {
	const { debuggerConsole, mmu } = makeWatchpointDebugger();
	const originalLoadU16 = mmu.loadU16;
	assert.equal(mmu.loadU16, originalLoadU16, "watch hooks stay off until requested");
	assert.equal(debuggerConsole.addWatchpoint("02000001", "read"), true);
	debuggerConsole.watchpointSampling = false;
	assert.equal(mmu.loadU16(0x02000000), 0x1234);
	assert.equal(debuggerConsole.pendingWatchpoint, null, "paused memory inspection is ignored");

	debuggerConsole.watchpointSampling = true;
	assert.equal(debuggerConsole.addWatchpoint("02000008", "write"), true);
	debuggerConsole.cpu.loadInstruction(0x02000000);
	assert.equal(debuggerConsole.pendingWatchpoint, null, "instruction prefetch is ignored");
	debuggerConsole.cpu.switchExecMode(1);
	debuggerConsole.cpu.loadInstruction(0x02000000);
	assert.equal(debuggerConsole.pendingWatchpoint, null, "Thumb prefetch is ignored too");
	assert.equal(mmu.loadU16(0x02000000), 0x1234);
	assert.equal(debuggerConsole.pendingWatchpoint.access, "read");
	assert.equal(debuggerConsole.pendingWatchpoint.instruction, 0x08000000);
	assert.equal(debuggerConsole.testBreakpoints(), false);
	assert.equal(debuggerConsole.paused, true);
	assert.match(debuggerConsole.logQueue[0], /读取观察点命中/);

	debuggerConsole.disposeWatchpointHooks();
});

test("debugger write watchpoints respect access types and restore hooks", () => {
	const { debuggerConsole, mmu, watchpointView, elements } = makeWatchpointDebugger();
	const originalStore32 = mmu.store32;
	assert.equal(debuggerConsole.addWatchpoint(0x02000008, "write"), true);
	const item = watchpointView.children[0];
	item.children[0].checked = false;
	item.children[0].listeners.change();
	debuggerConsole.watchpointSampling = true;
	mmu.store32(0x02000008, 0xaabbccdd);
	assert.equal(debuggerConsole.pendingWatchpoint, null, "disabled watchpoints do not pause");
	item.children[0].checked = true;
	item.children[0].listeners.change();
	mmu.store32(0x02000004, 0x10203040);
	assert.equal(debuggerConsole.pendingWatchpoint, null, "nonoverlapping writes are ignored");
	mmu.store32(0x02000008, 0xaabbccdd);
	assert.equal(debuggerConsole.pendingWatchpoint.access, "write");
	assert.equal(debuggerConsole.pendingWatchpoint.value, 0xaabbccdd);
	assert.equal(debuggerConsole.removeWatchpoint(1), true);
	assert.equal(elements.has("watchpoint1"), false);
	debuggerConsole.disposeWatchpointHooks();
	assert.equal(mmu.store32, originalStore32);
});

function makeRealDebuggerMachine() {
	const { context, canvas } = makeHeadlessContext();
	context.document.getElementById = () => null;
	vm.runInContext(disassemblerSource + "\n" + consoleSource, context);
	const GameBoyAdvance = vm.runInContext("GameBoyAdvance", context);
	const gba = new GameBoyAdvance();
	const rom = Buffer.alloc(0x200);
	rom.writeUInt32LE(0xe59f0004, 0x00); // LDR r0, [pc, #4]
	rom.writeUInt32LE(0xe5810000, 0x04); // STR r0, [r1]
	rom.writeUInt32LE(0xeafffffe, 0x08); // B .
	rom.writeUInt32LE(0x12345678, 0x0c);
	rom.write("WATCHPOINT", 0xa0, "ascii");
	rom.write("WPT1", 0xac, "ascii");
	rom[0xb2] = 0x96;
	const romBuffer = rom.buffer.slice(rom.byteOffset, rom.byteOffset + rom.byteLength);
	gba.setCanvas(canvas);
	gba.setBios(vm.runInContext("emibiosBin", context), true);
	assert.equal(gba.setRom(romBuffer), true);
	gba.cpu.resetCPU(0x08000000);
	gba.cpu.gprs[1] = 0x02000000;
	const debuggerConsole = Object.create(
		vm.runInContext("Console", context).prototype
	);
	Object.assign(debuggerConsole, {
		gba,
		cpu: gba.cpu,
		watchpoints: [],
		nextWatchpointId: 1,
		activeWatchpointCount: 0,
		pendingWatchpoint: null,
		watchpointSampling: false,
		watchpointHooks: [],
		instructionFetchDepth: 0,
		logQueue: [],
		stillRunning: true,
		flushLog() {},
		pause() {
			this.stillRunning = false;
			this.watchpointSampling = false;
			this.gba.pause();
		}
	});
	return { context, debuggerConsole, gba };
}

test("watchpoints stop real ARM execution after the data instruction, not ROM prefetch", () => {
	const { debuggerConsole, gba } = makeRealDebuggerMachine();
	const originalStore32 = gba.mmu.store32;
	assert.equal(debuggerConsole.addWatchpoint("08000004", "read"), true);
	assert.equal(debuggerConsole.addWatchpoint("0800000C", "read"), true);
	debuggerConsole.watchpointSampling = true;
	try {
		gba.cpu.step();
		assert.equal(gba.cpu.gprs[0] >>> 0, 0x12345678);
		assert.equal(debuggerConsole.pendingWatchpoint.address, 0x0800000c);
		assert.equal(debuggerConsole.pendingWatchpoint.instruction, 0x08000000);
		assert.equal(debuggerConsole.testBreakpoints(), false);
		assert.equal(gba.running, false);
		assert.match(debuggerConsole.logQueue[0], /读取观察点命中.*指令 0x08000000/);
	} finally {
		debuggerConsole.disposeWatchpointHooks();
		gba.pause();
	}
	assert.equal(gba.mmu.store32, originalStore32);
});

test("write watchpoints pause a real ARM store after memory has changed", () => {
	const { debuggerConsole, gba } = makeRealDebuggerMachine();
	assert.equal(debuggerConsole.addWatchpoint("02000003", "write"), true);
	debuggerConsole.watchpointSampling = true;
	try {
		gba.cpu.step();
		gba.cpu.step();
		assert.equal(gba.mmu.load32(0x02000000) >>> 0, 0x12345678);
		assert.equal(debuggerConsole.pendingWatchpoint.access, "write");
		assert.equal(debuggerConsole.pendingWatchpoint.address, 0x02000000);
		assert.equal(debuggerConsole.pendingWatchpoint.instruction, 0x08000004);
		assert.equal(debuggerConsole.testBreakpoints(), false);
		assert.equal(gba.running, false);
		assert.match(debuggerConsole.logQueue[0], /写入观察点命中.*指令 0x08000004/);
	} finally {
		debuggerConsole.disposeWatchpointHooks();
		gba.pause();
	}
});

function makeMainDebuggerHarness(options = {}) {
	const status = { textContent: "", hidden: true };
	const pauseButton = { textContent: "暂停" };
	const timers = new Map();
	const clearedTimers = [];
	const messages = [];
	let nextTimerId = 1;
	let popup = null;
	let popupOpenCalls = 0;
	const window = {
		location: {
			origin: options.fileProtocol ? "null" : "https://emulator.example",
			protocol: options.fileProtocol ? "file:" : "https:"
		},
		open(url, name) {
			++popupOpenCalls;
			assert.equal(url, "debugger.html");
			assert.equal(name, "_blank");
			if (options.popupBlocked) {
				return null;
			}
			popup = {
				closed: false,
				postMessage(...message) {
					messages.push(message);
				}
			};
			return popup;
		},
		setTimeout(callback, delay) {
			const id = nextTimerId++;
			timers.set(id, { callback, delay });
			return id;
		},
		clearTimeout(id) {
			clearedTimers.push(id);
			timers.delete(id);
		}
	};
	window.window = window;
	const context = vm.createContext({
		debug: null,
		debuggerConnectTimer: null,
		gba: { paused: false },
		window,
		document: {
			getElementById(id) {
				return id === "debugger-status"
					? status
					: id === "pause" ? pauseButton : null;
			}
		},
		console: { log() {} }
	});
	vm.runInContext(enableDebugScript, context);
	return {
		context,
		get popup() { return popup; },
		status,
		pauseButton,
		timers,
		clearedTimers,
		messages,
		popupOpenCalls: () => popupOpenCalls
	};
}

test("debugger execution messages keep the main pause button in sync", () => {
	const harness = makeMainDebuggerHarness();
	assert.equal(harness.context.enableDebug(), true);
	const sendState = (data, source = harness.popup) => {
		harness.context.window.onmessage({
			source,
			origin: "https://emulator.example",
			data
		});
	};

	sendState("execution-paused");
	assert.equal(harness.pauseButton.textContent, "继续");
	sendState("execution-resumed");
	assert.equal(harness.pauseButton.textContent, "暂停");
	sendState("execution-paused", {});
	assert.equal(harness.pauseButton.textContent, "暂停", "messages from another window are ignored");
});

test("debugger connection timeout reports failure and a later handshake recovers", () => {
	const harness = makeMainDebuggerHarness();
	assert.equal(harness.context.enableDebug(), true);
	assert.equal(harness.status.textContent, "正在连接调试器…");
	const firstPopup = harness.popup;
	const [timeoutId, timeout] = Array.from(harness.timers.entries())[0];
	assert.equal(timeout.delay, 8000);
	harness.timers.delete(timeoutId);
	timeout.callback();
	assert.match(harness.status.textContent, /连接超时/);
	assert.equal(harness.context.debug, null, "a timed-out window must not be reused");

	assert.equal(harness.context.enableDebug(), true);
	assert.equal(harness.popupOpenCalls(), 2, "retry should open a fresh debugger window");
	assert.notEqual(harness.popup, firstPopup);
	harness.context.window.onmessage({
		source: harness.popup,
		origin: "https://emulator.example",
		data: "connect"
	});
	assert.deepEqual(harness.messages.at(-1), ["connect", "https://emulator.example"]);
	assert.equal(harness.timers.size, 1);
	const [retryTimerId] = Array.from(harness.timers.keys());
	harness.context.window.onmessage({
		source: harness.popup,
		origin: "https://emulator.example",
		data: "connected"
	});
	assert.equal(harness.status.textContent, "调试器已连接。");
	assert.deepEqual(harness.clearedTimers, [retryTimerId]);
	assert.equal(harness.timers.size, 0);
});

test("debugger popup rejection is reported without starting a connection timer", () => {
	const harness = makeMainDebuggerHarness({ popupBlocked: true });
	assert.equal(harness.context.enableDebug(), false);
	assert.match(harness.status.textContent, /拦截了调试器窗口/);
	assert.equal(harness.timers.size, 0);
});

test("file URLs explain how to open a usable debugger without creating a popup", () => {
	const harness = makeMainDebuggerHarness({ fileProtocol: true });
	assert.equal(harness.context.enableDebug(), false);
	assert.match(harness.status.textContent, /运行 npm start/);
	assert.equal(harness.popupOpenCalls(), 0);
	assert.equal(harness.timers.size, 0);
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

test("debugger background map viewer renders text maps, flips, palettes, and wrapped viewport", () => {
	let canvas;
	let status;
	const mapReads = [];
	const tileReads = [];
	const paletteReads = [];
	const strokeRects = [];
	let imageAllocations = 0;
	const context = vm.createContext({
		document: {
			createElement(name) {
				if (name === "p") {
					status = { setAttribute(name, value) { this[name] = value; } };
					return status;
				}
				assert.equal(name, "canvas");
				const drawingContext = {
					clearRect() {},
					createImageData(width, height) {
						++imageAllocations;
						return { width, height, data: new Uint8ClampedArray(width * height * 4) };
					},
					putImageData(image) { canvas.lastImage = image; },
					strokeRect(...rect) { strokeRects.push(rect); }
				};
				canvas = {
					setAttribute(name, value) {
						this[name] = name === "class" || name === "aria-label" ? value : Number(value);
					},
					getContext() { return drawingContext; }
				};
				return canvas;
			}
		}
	});
	vm.runInContext(
		consoleSource + "\nglobalThis.BackgroundMapViewerForTest = BackgroundMapViewer;",
		context
	);
	const io = {
		DISPCNT: 0,
		BG0CNT: 8,
		BG0HOFS: 0x10,
		BG0VOFS: 0x12,
		registers: new Uint16Array(0x100)
	};
	io.registers[io.DISPCNT >> 1] = 0x0100;
	io.registers[io.BG0CNT >> 1] = 0x4105;
	io.registers[io.BG0HOFS >> 1] = 400;
	io.registers[io.BG0VOFS >> 1] = 150;
	let firstMapOffset = 0x800;
	const vram = {
		loadU16(offset) {
			mapReads.push(offset);
			if (offset === firstMapOffset) return mapEntry;
			return 0;
		},
		load32(offset) {
			tileReads.push(offset);
			return offset === 0x403c ? 0x87654321 : 0;
		},
		loadU8(offset) {
			tileReads.push(offset);
			return offset === 0x40c0 ? 200 : 0;
		}
	};
	let mapEntry = 0x2c01; // tile 1, H/V flip, palette bank 2
	const palette = {
		loadU16(offset) {
			paletteReads.push(offset);
			if (offset === 80) return 0x001f; // palette entry 40: red
			if (offset === 66) return 0x03e0; // palette entry 33: green
			if (offset === 400) return 0x7c00; // palette entry 200: blue
			return 0;
		}
	};
	const viewer = new context.BackgroundMapViewerForTest(vram, palette, io);

	assert.equal(viewer.redraw(true), true);
	assert.equal(canvas.width, 512);
	assert.equal(canvas.height, 256);
	assert.equal(imageAllocations, 1);
	assert.ok(mapReads.includes(0x1000), "the second 256-pixel screen block is read");
	assert.ok(tileReads.includes(0x403c), "vertical flip selects source row 7");
	assert.deepEqual(Array.from(canvas.lastImage.data.slice(0, 4)), [248, 0, 0, 255]);
	assert.deepEqual(Array.from(canvas.lastImage.data.slice(7 * 4, 8 * 4)), [0, 248, 0, 255]);
	assert.deepEqual(strokeRects, [
		[401, 151, 110, 104], [0, 151, 128, 104],
		[401, 0, 110, 54], [0, 0, 128, 54]
	]);
	assert.match(status.textContent, /BG0 · 模式 0 · 4bpp · 512 × 256/);
	assert.match(status.textContent, /图层已启用/);

	mapEntry = 3;
	firstMapOffset = 0;
	io.registers[io.BG0CNT >> 1] = 0x0084;
	mapReads.length = 0;
	tileReads.length = 0;
	paletteReads.length = 0;
	assert.equal(viewer.redraw(true), true);
	assert.ok(tileReads.includes(0x40c0), "8bpp tile IDs use 64-byte tile data");
	assert.ok(paletteReads.includes(400), "8bpp reads the shared 256-color palette");
	assert.deepEqual(Array.from(canvas.lastImage.data.slice(0, 4)), [0, 0, 248, 255]);
	assert.equal(imageAllocations, 2, "a size change allocates a new pixel buffer once");
	assert.equal(viewer.redraw(true), true);
	assert.equal(imageAllocations, 2, "same-size redraws reuse the pixel buffer");

	io.registers[io.DISPCNT >> 1] = 1;
	assert.equal(viewer.setBackground(2), true);
	assert.match(status.textContent, /BG2 在显示模式 1 下不是文字背景/);
	assert.equal(viewer.setBackground(4), false);
});

function makeDebuggerWindow(parent) {
	const connectionStatus = { textContent: "" };
	const inputStateStatus = { textContent: "" };
	const inputKeys = new Map();
	for (const key of ["UP", "DOWN", "LEFT", "RIGHT", "A", "B", "L", "R", "START", "SELECT"]) {
		const attributes = new Map();
		inputKeys.set(key, {
			attributes,
			setAttribute(name, value) { attributes.set(name, String(value)); }
		});
	}
	function makeToolRegion() {
		const attributes = new Map([["inert", ""], ["aria-disabled", "true"]]);
		return {
			attributes,
			setAttribute(name, value) { attributes.set(name, String(value)); },
			removeAttribute(name) { attributes.delete(name); }
		};
	}
	const toolRegions = {
		main: makeToolRegion(),
		memory: makeToolRegion()
	};
	const window = {
		location: { origin: "https://emulator.example" },
		opener: parent,
		document: {
			getElementById(id) {
				return id === "connectionStatus"
					? connectionStatus
					: id === "input-state-status"
						? inputStateStatus
						: id.startsWith("input-key-")
							? inputKeys.get(id.slice("input-key-".length)) || null
					: toolRegions[id] || null;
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
	window.inputStateStatus = inputStateStatus;
	window.inputKeys = inputKeys;
	window.toolRegions = toolRegions;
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

test("debugger shows mapped GBA inputs and restores the previous input observer", () => {
	const previousCalls = [];
	const previousInputObserver = (mask, previousMask) => {
		previousCalls.push([mask, previousMask]);
	};
	const keypad = { currentDown: 0x03ff, onInputChange: previousInputObserver };
	const gba = {
		keypad,
		LOG_ERROR: 1,
		LOG_WARN: 2,
		LOG_DEBUG: 16,
		doStep() {},
		waitFrame() {},
		DEBUG() {}
	};
	const parent = { gba, postMessage() {} };
	const window = makeDebuggerWindow(parent);

	window.onmessage({
		source: parent,
		origin: window.location.origin,
		data: "connect"
	});
	assert.equal(window.inputStateStatus.textContent, "当前没有按键输入。");
	keypad.onInputChange(0x03be, 0x03ff);
	assert.deepEqual(previousCalls, [[0x03be, 0x03ff]]);
	assert.equal(window.inputStateStatus.textContent, "当前按下：上、A");
	assert.equal(window.inputKeys.get("UP").attributes.get("data-pressed"), "true");
	assert.equal(window.inputKeys.get("A").attributes.get("aria-label"), "A，按下");
	assert.equal(window.inputKeys.get("B").attributes.get("data-pressed"), "false");

	window.onmessage({
		source: parent,
		origin: window.location.origin,
		data: "disconnect"
	});
	assert.equal(keypad.onInputChange, previousInputObserver);
});

test("debugger tools stay disabled until connection and disable again on disconnect", () => {
	const gba = {
		LOG_ERROR: 1,
		LOG_WARN: 2,
		LOG_DEBUG: 16,
		doStep() {},
		waitFrame() {},
		DEBUG() {}
	};
	const parent = { gba, postMessage() {} };
	const window = makeDebuggerWindow(parent);
	const isDisabled = (region) => region.attributes.get("aria-disabled") === "true";

	assert.equal(isDisabled(window.toolRegions.main), true);
	assert.equal(window.toolRegions.main.attributes.has("inert"), true);
	window.onmessage({
		source: parent,
		origin: window.location.origin,
		data: "connect"
	});
	assert.equal(isDisabled(window.toolRegions.main), false);
	assert.equal(isDisabled(window.toolRegions.memory), false);
	assert.equal(window.toolRegions.main.attributes.has("inert"), false);

	window.onmessage({
		source: parent,
		origin: window.location.origin,
		data: "disconnect"
	});
	assert.equal(isDisabled(window.toolRegions.main), true);
	assert.equal(isDisabled(window.toolRegions.memory), true);
});

function makePerformanceSampleDebugger(gbaPerf) {
	const elements = new Map();
	for (const id of [
		"performanceSampleStatus",
		"startPerformanceSample",
		"stopPerformanceSample",
		"performanceReport",
		"downloadPerformanceReport"
	]) {
		elements.set(id, { textContent: "", disabled: false, hidden: true, dataset: {} });
	}
	const window = {
		gbaPerf,
		gba: { rom: null },
		location: { origin: "https://emulator.example" },
		document: { getElementById(id) { return elements.get(id) || null; } },
		console: { log() {} }
	};
	window.window = window;
	vm.runInNewContext(inlineScript, window);
	window.gba = { rom: null };
	return { window, elements };
}

test("debugger performance controls recover after sampler startup and stop failures", () => {
	const startupError = new Error("profiling unavailable");
	startupError.cleanupErrors = ["restore instrumented method failed"];
	const startup = makePerformanceSampleDebugger({
		start() { throw startupError; },
		isRunning() { return false; }
	});
	startup.window.startPerformanceSample();
	assert.equal(startup.elements.get("startPerformanceSample").disabled, false);
	assert.equal(startup.elements.get("stopPerformanceSample").disabled, true);
	assert.match(startup.elements.get("performanceSampleStatus").textContent, /回滚清理警告/);

	let running = true;
	const stopping = makePerformanceSampleDebugger({
		isRunning() { return running; },
		stop() {
			running = false;
			throw new Error("report unavailable");
		}
	});
	stopping.window.stopPerformanceSample();
	assert.equal(stopping.elements.get("startPerformanceSample").disabled, false);
	assert.equal(stopping.elements.get("stopPerformanceSample").disabled, true);
	assert.match(
		stopping.elements.get("performanceSampleStatus").textContent,
		/采样已结束，但报告处理失败/
	);
});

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

test("debugger waits for the main page to reserve the state restore", () => {
	const file = { name: "state.png" };
	const messages = [];
	const parent = {
		gbajs2StateOperationBusy: false,
		postMessage(...message) { messages.push(message); }
	};
	const window = makeDebuggerWindow(parent);
	window.master = parent;
	let paused = false;
	let decode;
	let restored = null;
	window.gba = {
		ERROR() {},
		DEBUG() {},
		restoreState(state) { restored = state; }
	};
	window.gbaCon = { pause() { paused = true; } };
	window.Serializer = {
		deserializePNG(stateFile, callback) {
			assert.equal(stateFile, file);
			decode = callback;
		}
	};

	assert.equal(window.loadSavestate(file), true);
	assert.deepEqual(messages.map((message) => message[0]), ["state-restore-start"]);
	assert.equal(paused, false, "the emulator remains untouched until the parent accepts");
	assert.equal(decode, undefined);

	window.onmessage({
		source: parent,
		origin: window.location.origin,
		data: "state-restore-accepted"
	});
	assert.equal(paused, true);
	assert.equal(typeof decode, "function");
	assert.equal(restored, null);
	decode({ cpu: "restored" }, null);

	assert.deepEqual(restored, { cpu: "restored" });
	assert.deepEqual(messages.map((message) => message[0]), [
		"state-restore-start",
		"state-restore-end"
	]);
});

test("a rejected debugger state restore never pauses or decodes", () => {
	const messages = [];
	const parent = { postMessage(...message) { messages.push(message); } };
	const window = makeDebuggerWindow(parent);
	window.master = parent;
	let pauses = 0;
	let decodes = 0;
	window.gba = { ERROR() {}, DEBUG() {} };
	window.gbaCon = { pause() { ++pauses; } };
	window.Serializer = { deserializePNG() { ++decodes; } };

	assert.equal(window.loadSavestate({ name: "state.png" }), true);
	window.onmessage({
		source: parent,
		origin: window.location.origin,
		data: "state-restore-rejected"
	});

	assert.equal(pauses, 0);
	assert.equal(decodes, 0);
	assert.match(window.connectionStatus.textContent, /另一项存档操作/);
	assert.deepEqual(messages.map((message) => message[0]), [
		"state-restore-start",
		"state-restore-end"
	]);
});

test("closing the debugger while waiting for a restore lock releases the parent", () => {
	const messages = [];
	const parent = { postMessage(...message) { messages.push(message); } };
	const window = makeDebuggerWindow(parent);
	window.master = parent;
	window.gba = { ERROR() {}, DEBUG() {}, waitFrame() {}, doStep() {} };
	window.gbaCon = {
		pause() {},
		stopDebuggerLoop() {},
		restoreLogger() {}
	};
	window.Serializer = { deserializePNG() { assert.fail("should wait for parent acceptance"); } };

	assert.equal(window.loadSavestate({ name: "state.png" }), true);
	window.onunload();

	assert.deepEqual(messages.map((message) => message[0]), [
		"state-restore-start",
		"state-restore-end",
		"disconnect"
	]);
	window.onmessage({
		source: parent,
		origin: window.location.origin,
		data: "state-restore-accepted"
	});
	assert.equal(window.stateRestoreInProgress, false);
});

test("the main page rejects debugger restores during another state operation", () => {
	const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
	const start = html.indexOf("window.onmessage = function (message) {");
	const end = html.indexOf("\n\t\t\t\t};\n\t\t\t\twindow.onunload", start);
	assert.ok(start >= 0 && end > start, "the main page message handler should be bounded");
	const messages = [];
	const debug = { postMessage(...message) { messages.push(message); } };
	const calls = [];
	const context = vm.createContext({
		window: { location: { origin: "https://emulator.example" } },
		console: { log() {} },
		document: { getElementById() { return null; } },
		debug,
		debuggerStateRestoreBusy: false,
		stateSlotBusy: true,
		stateSlotOperation: "save",
		debuggerConnectTimer: null,
		clearDebuggerConnectTimer() {},
		setDebuggerStatus() {},
		debugTargetOrigin() { return "https://emulator.example"; },
		setStateSlotBusy(busy, operation) { calls.push([busy, operation]); }
	});
	vm.runInContext(html.slice(start, end + "\n\t\t\t\t};".length), context);

	context.window.onmessage({
		source: debug,
		origin: "https://emulator.example",
		data: "state-restore-start"
	});
	assert.deepEqual(messages.map((message) => message[0]), ["state-restore-rejected"]);
	assert.equal(context.debuggerStateRestoreBusy, false);
	assert.deepEqual(calls, []);

	context.stateSlotBusy = false;
	context.window.onmessage({
		source: debug,
		origin: "https://emulator.example",
		data: "state-restore-start"
	});
	assert.equal(context.debuggerStateRestoreBusy, true);
	assert.equal(context.window.gbajs2DebuggerStateRestoreInProgress, true);
	assert.deepEqual(calls, [[false, undefined]]);
	assert.equal(messages.at(-1)[0], "state-restore-accepted");

	context.window.onmessage({
		source: debug,
		origin: "https://emulator.example",
		data: "state-restore-end"
	});
	assert.equal(context.debuggerStateRestoreBusy, false);
	assert.deepEqual(calls, [[false, undefined], [false, undefined]]);
});

test("canceling a debugger state restore while linked leaves playback untouched", () => {
	const file = { name: "state.png" };
	const window = makeDebuggerWindow(null);
	let pauses = 0;
	let decodes = 0;
	window.confirm = (message) => {
		assert.match(message, /断开本机多人连接/);
		return false;
	};
	window.gba = {
		sio: { linkLayer: { disconnected: false } },
		ERROR() {},
		DEBUG() {}
	};
	window.gbaCon = {
		pause() { ++pauses; }
	};
	window.Serializer = {
		deserializePNG() { ++decodes; }
	};

	assert.equal(window.loadSavestate(file), false);
	assert.equal(pauses, 0);
	assert.equal(decodes, 0);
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
		`${disassemblerSource}\n${consoleSource}\nglobalThis.ConsoleForTest = Console;\nglobalThis.MemoryForTest = Memory;`,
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

test("an idle debugger bypasses the per-instruction breakpoint hook", () => {
	const { ConsoleForTest } = makeConsoleHarness();
	const waitFrame = function () { return true; };
	const debuggerConsole = Object.create(ConsoleForTest.prototype);
	debuggerConsole.gba = { waitFrame, doStep: null };
	debuggerConsole.breakpoints = Object.create(null);
	debuggerConsole.activeWatchpointCount = 0;
	debuggerConsole.refreshExecutionHook();
	assert.equal(debuggerConsole.gba.doStep, waitFrame);

	debuggerConsole.breakpoints[0x08000000] = true;
	debuggerConsole.testBreakpoints = function () { return "breakpoint check"; };
	debuggerConsole.refreshExecutionHook();
	assert.notEqual(debuggerConsole.gba.doStep, waitFrame);
	assert.equal(debuggerConsole.gba.doStep(), "breakpoint check");

	debuggerConsole.breakpoints[0x08000000] = false;
	debuggerConsole.refreshExecutionHook();
	assert.equal(debuggerConsole.gba.doStep, waitFrame);

	debuggerConsole.activeWatchpointCount = 1;
	debuggerConsole.refreshExecutionHook();
	assert.notEqual(debuggerConsole.gba.doStep, waitFrame);
	debuggerConsole.activeWatchpointCount = 0;
	debuggerConsole.refreshExecutionHook();
	assert.equal(debuggerConsole.gba.doStep, waitFrame);
});

test("debugger execution state reports core playback and visible stepping", () => {
	const { ConsoleForTest } = makeConsoleHarness();
	const debuggerConsole = Object.create(ConsoleForTest.prototype);
	const states = [];
	debuggerConsole.gba = { running: true, paused: false };
	debuggerConsole.stillRunning = false;
	debuggerConsole.onExecutionStateChange = (running) => states.push(running);

	debuggerConsole.notifyExecutionState();
	debuggerConsole.gba.running = false;
	debuggerConsole.gba.paused = true;
	debuggerConsole.notifyExecutionState();
	debuggerConsole.stillRunning = true;
	debuggerConsole.notifyExecutionState();
	assert.deepEqual(states, [true, false, true]);
});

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
	const waitFrame = () => true;
	let hitCount = 0;
	debuggerConsole.breakpoints = Object.create(null);
	debuggerConsole.cpu = { PC: 15, instructionWidth: 4, gprs: new Array(16).fill(0) };
	debuggerConsole.cpu.gprs[debuggerConsole.cpu.PC] = address + 4;
	debuggerConsole.gba = { waitFrame };
	debuggerConsole.breakpointHit = () => {
		hitCount++;
	};

	assert.equal(debuggerConsole.addBreakpoint("08000000"), true);
	assert.notEqual(debuggerConsole.gba.doStep, waitFrame);
	assert.equal(debuggerConsole.addBreakpoint("0x08000000"), true);
	assert.equal(breakpointList.children.length, 1);
	assert.equal(breakpointList.children[0].id, "bp" + address);
	const checkbox = breakpointList.children[0].children[0];
	checkbox.checked = false;
	checkbox.click();
	assert.equal(debuggerConsole.breakpoints[address], false);
	assert.equal(debuggerConsole.gba.doStep, waitFrame);
	assert.equal(debuggerConsole.addBreakpoint("08000000"), true);
	assert.equal(checkbox.checked, true, "re-adding a disabled breakpoint updates its checkbox");
	assert.notEqual(debuggerConsole.gba.doStep, waitFrame);
	assert.equal(debuggerConsole.testBreakpoints(), false);
	assert.equal(hitCount, 1);
});

test("conditional breakpoints safely compare unsigned registers before pausing", () => {
	const { breakpointList, ConsoleForTest } = makeConsoleHarness();
	const debuggerConsole = Object.create(ConsoleForTest.prototype);
	const address = 0x08000000;
	let hitCount = 0;
	debuggerConsole.breakpoints = Object.create(null);
	debuggerConsole.breakpointConditions = Object.create(null);
	debuggerConsole.cpu = { PC: 15, instructionWidth: 4, gprs: new Uint32Array(16) };
	debuggerConsole.cpu.gprs[15] = address + 4;
	debuggerConsole.gba = { waitFrame: () => true };
	debuggerConsole.breakpointHit = () => { ++hitCount; };

	assert.equal(debuggerConsole.addBreakpoint("08000000", "R0 == 0x00000001"), true);
	assert.equal(debuggerConsole.testBreakpoints(), true, "a false condition keeps execution running");
	assert.equal(hitCount, 0);
	debuggerConsole.cpu.gprs[0] = 1;
	assert.equal(debuggerConsole.testBreakpoints(), false);
	assert.equal(hitCount, 1);
	assert.match(breakpointList.children[0].conditionLabel.textContent, /R0 == 0x00000001/);

	debuggerConsole.cpu.gprs[0] = 0xffffffff;
	debuggerConsole.breakpointConditions[address] =
		debuggerConsole.parseBreakpointCondition("R0 > 0x7FFFFFFF").condition;
	assert.equal(debuggerConsole.breakpointConditionMatches(address), true);
	debuggerConsole.breakpointConditions[address] =
		debuggerConsole.parseBreakpointCondition("R0 < 0x7FFFFFFF").condition;
	assert.equal(debuggerConsole.breakpointConditionMatches(address), false);
	assert.equal(debuggerConsole.addBreakpoint("08000000", "R0 === globalThis.process.exit()"), false);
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
	debuggerConsole.backgroundMapView = { palette: oldPalette, vram: oldVram };
	debuggerConsole.activeView = { redraw() { ++redraws; } };
	debuggerConsole.updateGPRs = () => {};
	debuggerConsole.updateCPSR = () => {};
	debuggerConsole.memory = { refreshAll() {} };

	debuggerConsole.update();

	assert.equal(debuggerConsole.paletteView.palette, newPalette);
	assert.equal(debuggerConsole.tileView.palette, newPalette);
	assert.equal(debuggerConsole.tileView.vram, newVram);
	assert.equal(debuggerConsole.backgroundMapView.palette, newPalette);
	assert.equal(debuggerConsole.backgroundMapView.vram, newVram);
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
