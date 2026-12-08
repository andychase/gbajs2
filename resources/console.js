function Console(gba) {
	this.cpu = gba.cpu;
	this.gba = gba;
	this.previousLogger = gba.log;
	this.previousLogLevel = gba.logLevel;
	this.ul = document.getElementById('console');
	this.gprs = document.getElementById('gprs');
	this.memory = new Memory(gba.mmu);
	this.breakpoints = Object.create(null);
	this.breakpointConditions = Object.create(null);
	this.watchpoints = [];
	this.nextWatchpointId = 1;
	this.activeWatchpointCount = 0;
	this.pendingWatchpoint = null;
	this.watchpointSampling = false;
	this.watchpointHooks = [];
	this.instructionFetchDepth = 0;
	this.logQueue = [];
	this.runGeneration = 0;
	this.onExecutionStateChange = null;
	this.skipBreakpointAddress = null;
	this.stepOverTargetAddress = null;
	this.nextGamepadPollAt = 0;

	this.activeView = null;
	this.paletteView = new PaletteViewer(gba.video.renderPath.palette);
	this.tileView = new TileViewer(gba.video.renderPath.vram, gba.video.renderPath.palette);
	this.backgroundMapView = new BackgroundMapViewer(
		gba.video.renderPath.vram,
		gba.video.renderPath.palette,
		gba.io
	);
	this.update();

	var self = this;
	this.logger = function (level, message) { self.log(level, message) };
	this.gba.setLogger(this.logger);
	this.refreshExecutionHook();
}

Console.MAX_LOG_ENTRIES = 1000;

Console.prototype.restoreLogger = function() {
	if (!this.gba) {
		return;
	}
	if (this.gba.log === this.logger && typeof this.gba.setLogger === 'function') {
		this.gba.setLogger(this.previousLogger);
	}
	this.gba.logLevel = this.previousLogLevel;
}

Console.prototype.stopDebuggerLoop = function() {
	this.stillRunning = false;
	this.runGeneration = (this.runGeneration || 0) + 1;
	this.watchpointSampling = false;
}

Console.prototype.notifyExecutionState = function() {
	if (typeof this.onExecutionStateChange !== "function") {
		return;
	}
	var running = !!(
		this.stillRunning ||
		(this.gba && this.gba.running && !this.gba.paused)
	);
	try {
		this.onExecutionStateChange(running);
	} catch (error) {
		// A detached debugger window must not affect emulation.
	}
}

Console.prototype.refreshExecutionHook = function() {
	if (!this.gba || typeof this.gba.waitFrame !== "function") {
		return;
	}
	var addresses = Object.keys(this.breakpoints || {});
	var hasEnabledBreakpoint = false;
	for (var i = 0; i < addresses.length; ++i) {
		if (this.breakpoints[addresses[i]]) {
			hasEnabledBreakpoint = true;
			break;
		}
	}
	if (hasEnabledBreakpoint || this.activeWatchpointCount || this.stepOverTargetAddress != null) {
		if (!this.breakpointStep) {
			var self = this;
			this.breakpointStep = function () { return self.testBreakpoints(); };
		}
		this.gba.doStep = this.breakpointStep;
	} else {
		// An idle debugger should not add a JavaScript call to every CPU
		// instruction. Reattach breakpoint checks only while they are needed.
		this.gba.doStep = this.gba.waitFrame;
	}
}

Console.prototype.installWatchpointHooks = function() {
	var self = this;
	var mmu = this.gba && this.gba.mmu;
	var cpu = this.cpu;
	if (this.watchpointHooks.length) {
		return;
	}
	var accesses = {
		load8: ["read", 1],
		loadU8: ["read", 1],
		load16: ["read", 2],
		loadU16: ["read", 2],
		load32: ["read", 4],
		store8: ["write", 1],
		store16: ["write", 2],
		store32: ["write", 4]
	};
	if (!mmu || !cpu || !Array.isArray(this.watchpointHooks)) {
		return;
	}
	Object.keys(accesses).forEach(function (method) {
		var original = mmu[method];
		if (typeof original !== "function") {
			return;
		}
		var access = accesses[method][0];
		var width = accesses[method][1];
		var wrapped = function (address, value) {
			var result = original.apply(this, arguments);
			if (self.activeWatchpointCount && self.watchpointSampling && !self.instructionFetchDepth) {
				if (access === "read") {
					self.recordWatchpointAccess(access, address, width, result);
				} else {
					self.recordWatchpointAccess(access, address, width, value);
				}
			}
			return result;
		};
		mmu[method] = wrapped;
		self.watchpointHooks.push(function () {
			if (mmu[method] === wrapped) {
				mmu[method] = original;
			}
		});
	});
	var wrapInstructionLoader = function (loader) {
		if (typeof loader !== "function" || loader._gbaDebuggerOriginal) {
			return loader;
		}
		var wrapped = function (address) {
			++self.instructionFetchDepth;
			try {
				return loader.call(this, address);
			} finally {
				--self.instructionFetchDepth;
			}
		};
		wrapped._gbaDebuggerOriginal = loader;
		return wrapped;
	};
	var originalSwitchExecMode = cpu.switchExecMode;
	if (typeof cpu.loadInstruction === "function") {
		cpu.loadInstruction = wrapInstructionLoader(cpu.loadInstruction);
	}
	if (typeof originalSwitchExecMode === "function") {
		var wrappedSwitchExecMode = function (mode) {
			var result = originalSwitchExecMode.call(this, mode);
			this.loadInstruction = wrapInstructionLoader(this.loadInstruction);
			return result;
		};
		cpu.switchExecMode = wrappedSwitchExecMode;
		this.watchpointHooks.push(function () {
			if (cpu.loadInstruction && cpu.loadInstruction._gbaDebuggerOriginal) {
				cpu.loadInstruction = cpu.loadInstruction._gbaDebuggerOriginal;
			}
			if (cpu.switchExecMode === wrappedSwitchExecMode) {
				cpu.switchExecMode = originalSwitchExecMode;
			}
		});
	}
}

Console.prototype.disposeWatchpointHooks = function() {
	this.watchpointSampling = false;
	this.pendingWatchpoint = null;
	for (var i = this.watchpointHooks.length - 1; i >= 0; --i) {
		try {
			this.watchpointHooks[i]();
		} catch (error) {
			// Debugger teardown must not leave the emulator paused or block closing.
		}
	}
	this.watchpointHooks.length = 0;
}

Console.prototype.recordWatchpointAccess = function(access, address, width, value) {
	if (!this.watchpointSampling || this.instructionFetchDepth || this.pendingWatchpoint) {
		return;
	}
	var start = address >>> 0;
	var end = start + width - 1;
	for (var i = 0; i < this.watchpoints.length; ++i) {
		var watchpoint = this.watchpoints[i];
		if (!watchpoint.enabled || (access === "read" && !watchpoint.read) ||
			(access === "write" && !watchpoint.write)) {
			continue;
		}
		if (start <= watchpoint.address && end >= watchpoint.address) {
			var mask = width === 1 ? 0xff : width === 2 ? 0xffff : 0xffffffff;
			this.pendingWatchpoint = {
				watchpointId: watchpoint.id,
				access: access,
				address: start,
				width: width,
				value: ((Number(value) >>> 0) & mask) >>> 0,
				instruction: this.currentInstructionAddress()
			};
			return;
		}
	}
}

Console.prototype.addWatchpoint = function(address, access) {
	if (typeof address === "string") {
		address = address.trim().replace(/^0x/i, "");
		if (!/^[0-9a-f]+$/i.test(address)) {
			return false;
		}
		address = parseInt(address, 16);
	}
	if (!Number.isInteger(address) || address < 0 || address > 0xffffffff ||
		["read", "write", "readwrite"].indexOf(access) < 0) {
		return false;
	}
	address >>>= 0;
	for (var i = 0; i < this.watchpoints.length; ++i) {
		var existing = this.watchpoints[i];
		if (existing.address === address && existing.access === access) {
			if (!existing.enabled) {
				existing.enabled = true;
				++this.activeWatchpointCount;
				var existingItem = document.getElementById("watchpoint" + existing.id);
				if (existingItem && existingItem.firstChild) {
					existingItem.firstChild.checked = true;
				}
			}
			this.refreshExecutionHook();
			this.installWatchpointHooks();
			return true;
		}
	}
	var watchpoint = {
		id: this.nextWatchpointId++,
		address: address,
		access: access,
		read: access !== "write",
		write: access !== "read",
		enabled: true
	};
	this.watchpoints.push(watchpoint);
	++this.activeWatchpointCount;
	this.refreshExecutionHook();
	this.installWatchpointHooks();
	var self = this;
	var list = document.getElementById("watchpointView");
	if (list) {
		var item = document.createElement("li");
		item.id = "watchpoint" + watchpoint.id;
		var checkbox = document.createElement("input");
		checkbox.type = "checkbox";
		checkbox.checked = true;
		checkbox.setAttribute("aria-label", "启用" + hex(address) + "观察点");
		checkbox.addEventListener("change", function () {
			self.setWatchpointEnabled(watchpoint.id, checkbox.checked);
		}, false);
		var label = document.createElement("span");
		label.textContent = hex(address) + " · " +
			(access === "read" ? "读取" : access === "write" ? "写入" : "读写");
		var remove = document.createElement("button");
		remove.type = "button";
		remove.textContent = "删除";
		remove.addEventListener("click", function () {
			self.removeWatchpoint(watchpoint.id);
		}, false);
		item.appendChild(checkbox);
		item.appendChild(label);
		item.appendChild(remove);
		list.appendChild(item);
	}
	return true;
}

Console.prototype.setWatchpointEnabled = function(id, enabled) {
	for (var i = 0; i < this.watchpoints.length; ++i) {
		var watchpoint = this.watchpoints[i];
		if (watchpoint.id !== id) {
			continue;
		}
		enabled = !!enabled;
		if (watchpoint.enabled !== enabled) {
			watchpoint.enabled = enabled;
			this.activeWatchpointCount += enabled ? 1 : -1;
			this.refreshExecutionHook();
			if (enabled) {
				this.installWatchpointHooks();
			} else if (!this.activeWatchpointCount) {
				this.disposeWatchpointHooks();
			}
		}
		return true;
	}
	return false;
}

Console.prototype.removeWatchpoint = function(id) {
	for (var i = 0; i < this.watchpoints.length; ++i) {
		if (this.watchpoints[i].id === id) {
			if (this.watchpoints[i].enabled) {
				--this.activeWatchpointCount;
			}
			this.watchpoints.splice(i, 1);
			var item = document.getElementById("watchpoint" + id);
			if (item && item.parentNode) {
				item.parentNode.removeChild(item);
			}
			if (this.pendingWatchpoint && this.pendingWatchpoint.watchpointId === id) {
				this.pendingWatchpoint = null;
			}
			if (!this.activeWatchpointCount) {
				this.disposeWatchpointHooks();
			}
			this.refreshExecutionHook();
			return true;
		}
	}
	return false;
}

Console.prototype.hitWatchpoint = function() {
	var hit = this.pendingWatchpoint;
	if (!hit) {
		return false;
	}
	this.pendingWatchpoint = null;
	this.pause();
	this.log(this.gba.LOG_DEBUG,
		(hit.access === "read" ? "读取" : "写入") + "观察点命中：" +
		hex(hit.address) + "，值 " + hex(hit.value, hit.width * 2) +
		"，指令 " + hex(hit.instruction));
	return true;
}

Console.prototype.updateGPRs = function() {
	for (var i = 0; i < 16; ++i) {
		this.gprs.children[i].textContent = hex(this.cpu.gprs[i]);
	}
}

Console.prototype.updateCPSR = function() {
	var cpu = this.cpu;
	var bit = function(psr, member) {
		var element = document.getElementById(psr);
		if (cpu[member]) {
			element.removeAttribute('class'); 
		} else {
			element.setAttribute('class', 'disabled');
		}
	}
	bit('cpsrN', 'cpsrN');
	bit('cpsrZ', 'cpsrZ');
	bit('cpsrC', 'cpsrC');
	bit('cpsrV', 'cpsrV');
	bit('cpsrI', 'cpsrI');
	bit('cpsrT', 'execMode');
	
	var mode = document.getElementById('mode');
	switch (cpu.mode) {
	case cpu.MODE_USER:
		mode.textContent = 'USER';
		break;
	case cpu.MODE_IRQ:
		mode.textContent = 'IRQ';
		break;
	case cpu.MODE_FIQ:
		mode.textContent = 'FIQ';
		break;
	case cpu.MODE_SUPERVISOR:
		mode.textContent = 'SVC';
		break;
	case cpu.MODE_ABORT:
		mode.textContent = 'ABORT';
		break;
	case cpu.MODE_UNDEFINED:
		mode.textContent = 'UNDEFINED';
		break;
	case cpu.MODE_SYSTEM:
		mode.textContent = 'SYSTEM';
		break;
	default:
		mode.textContent = '???';
		break;
	}
}

Console.prototype.updateInstructionView = function() {
	var addressElement = document.getElementById('instructionAddress');
	var modeElement = document.getElementById('instructionMode');
	var opcodeElement = document.getElementById('instructionOpcode');
	var assemblyElement = document.getElementById('instructionAssembly');
	if (!addressElement || !modeElement || !opcodeElement || !assemblyElement) {
		return;
	}
	var cpu = this.cpu;
	if (!cpu || !cpu.gprs || !this.gba || !this.gba.mmu) {
		addressElement.textContent = '\u2014';
		modeElement.textContent = '\u2014';
		opcodeElement.textContent = '\u2014';
		assemblyElement.textContent = '\u2014';
		return;
	}
	var thumb = Number.isInteger(cpu.MODE_THUMB) && cpu.execMode === cpu.MODE_THUMB;
	var width = thumb ? 2 : 4;
	var address = this.currentInstructionAddress();
	var opcode = null;
	var instruction = cpu.instruction;
	if (
		instruction &&
		instruction.address === address &&
		Number.isInteger(instruction.opcode)
	) {
		opcode = instruction.opcode;
	} else {
		var loadOpcode = thumb
			? this.gba.mmu.loadInstruction16
			: this.gba.mmu.loadInstruction32;
		if (typeof loadOpcode === 'function') {
			try {
				opcode = loadOpcode.call(this.gba.mmu, address);
			} catch (error) {
				// A debugger readout must not interrupt emulator execution.
			}
		}
	}
	addressElement.textContent = hex(address);
	modeElement.textContent = thumb ? 'Thumb' : 'ARM';
	opcodeElement.textContent = Number.isInteger(opcode)
		? hex(((opcode >>> 0) & (thumb ? 0xffff : 0xffffffff)) >>> 0, width * 2)
		: '\u2014';
	assemblyElement.textContent = '\u2014';
	if (
		Number.isInteger(opcode) &&
		typeof GBAInstructionDisassembler !== 'undefined'
	) {
		try {
			assemblyElement.textContent = GBAInstructionDisassembler.disassemble(
				opcode,
				thumb,
				address,
				cpu.gprs
			);
		} catch (error) {
			// A disassembly readout must never interfere with emulator execution.
			assemblyElement.textContent = opcodeElement.textContent;
		}
	}
}

Console.prototype.log = function(level, message) {
	switch (level) {
	case this.gba.LOG_ERROR:
		message = '[ERROR] ' + message;
		break;
	case this.gba.LOG_WARN:
		message = '[WARN] ' + message;
		break;
	case this.gba.LOG_STUB:
		message = '[STUB] ' + message;
		break;
	case this.gba.LOG_INFO:
		message = '[INFO] ' + message;
		break;
	case this.gba.LOG_DEBUG:
		message = '[DEBUG] ' + message;
		break;
	}
	this.logQueue.push(message);
	if (this.logQueue.length > Console.MAX_LOG_ENTRIES) {
		this.logQueue.splice(0, this.logQueue.length - Console.MAX_LOG_ENTRIES);
	}
	if (level == this.gba.LOG_ERROR) {
		this.pause();
	}
	if (!this.stillRunning) {
		this.flushLog();
	}
}

Console.prototype.flushLog = function() {
	var doScroll = this.ul.scrollTop == this.ul.scrollHeight - this.ul.offsetHeight;
	var pending = this.logQueue;
	this.logQueue = [];
	for (var i = 0; i < pending.length; ++i) {
		var entry = document.createElement('li');
		entry.textContent = pending[i];
		this.ul.appendChild(entry);
		while (this.ul.children.length > Console.MAX_LOG_ENTRIES) {
			this.ul.removeChild(this.ul.firstChild);
		}
	}
	if (doScroll) {
		var ul = this.ul;
		var last = ul.scrollTop;
		var scrollUp = function() {
			if (ul.scrollTop == last) {
				ul.scrollTop = (ul.scrollHeight - ul.offsetHeight) * 0.2 + last * 0.8;
				last = ul.scrollTop;
				if (last != ul.scrollHeight - ul.offsetHeight) {
					setTimeout(scrollUp, 25);
				}
			}
		}
		setTimeout(scrollUp, 25);
	}

}

Console.prototype.update = function() {
	this.updateGPRs();
	this.updateCPSR();
	this.updateInstructionView();
	this.memory.refreshAll();
	if (this.activeView) {
		this.syncRenderViews();
		this.activeView.redraw();
	}
}

Console.prototype.syncRenderViews = function() {
	var renderPath = this.gba && this.gba.video && this.gba.video.renderPath;
	if (!renderPath) {
		return;
	}
	if (this.paletteView) {
		this.paletteView.palette = renderPath.palette;
	}
	if (this.tileView) {
		this.tileView.vram = renderPath.vram;
		this.tileView.palette = renderPath.palette;
	}
	if (this.backgroundMapView) {
		this.backgroundMapView.vram = renderPath.vram;
		this.backgroundMapView.palette = renderPath.palette;
	}
}

Console.prototype.setView = function(view) {
	var container = document.getElementById('debugViewer');
	var tileControls = document.getElementById('tileViewControls');
	var backgroundMapControls = document.getElementById('backgroundMapControls');
	if (tileControls) {
		tileControls.hidden = view !== this.tileView;
	}
	if (backgroundMapControls) {
		backgroundMapControls.hidden = view !== this.backgroundMapView;
	}
	while (container.hasChildNodes()) {
		container.removeChild(container.lastChild);
	}
	this.syncRenderViews();
	if (view) {
		view.insertChildren(container);
		view.redraw();
	}
	this.activeView = view;
}

Console.prototype.pollGamepadInput = function(force) {
	var keypad = this.gba && this.gba.keypad;
	if (!keypad || typeof keypad.pollGamepads != 'function') {
		return false;
	}
	var now = typeof window != 'undefined' && window.performance &&
		typeof window.performance.now == 'function'
		? window.performance.now()
		: Date.now();
	if (!force && now < this.nextGamepadPollAt) {
		return false;
	}
	this.nextGamepadPollAt = now + 16;
	keypad.pollGamepads();
	return true;
}

Console.prototype.step = function(pollGamepadInput, keepRunning) {
	if (!keepRunning && (this.stillRunning || this.gba.running)) {
		this.pause();
	}
	try {
		if (pollGamepadInput !== false) {
			this.pollGamepadInput(true);
		}
		// A deliberate single step should advance past the breakpoint that
		// stopped execution, instead of making the next run stop at it again.
		this.skipBreakpointAddress = null;
		var previousWatchpointSampling = this.watchpointSampling;
		this.watchpointSampling = true;
		try {
			this.cpu.step();
		} finally {
			this.watchpointSampling = previousWatchpointSampling;
		}
		if (this.pendingWatchpoint) {
			this.hitWatchpoint();
		}
		this.update();
	} catch (exception) {
		this.log(this.gba.LOG_DEBUG, exception);
		throw exception;
	}
}

Console.prototype.getStepOverTargetAddress = function() {
	var cpu = this.cpu;
	var mmu = this.gba && this.gba.mmu;
	if (!cpu || !mmu) {
		return null;
	}
	var thumb = Number.isInteger(cpu.MODE_THUMB) && cpu.execMode === cpu.MODE_THUMB;
	var address = this.currentInstructionAddress();
	var instruction = cpu.instruction;
	var opcode = instruction && instruction.address === address &&
		Number.isInteger(instruction.opcode)
		? instruction.opcode
		: null;
	if (!Number.isInteger(opcode)) {
		var loadOpcode = thumb ? mmu.loadInstruction16 : mmu.loadInstruction32;
		if (typeof loadOpcode !== 'function') {
			return null;
		}
		try {
			opcode = loadOpcode.call(mmu, address);
		} catch (error) {
			return null;
		}
	}
	if (!Number.isInteger(opcode)) {
		return null;
	}
	if (!thumb) {
		var condition = opcode >>> 28;
		return condition !== 0xf && (opcode & 0x0f000000) === 0x0b000000
			? (address + 4) >>> 0
			: null;
	}
	if ((opcode & 0xf800) !== 0xf000 || typeof mmu.loadInstruction16 !== 'function') {
		return null;
	}
	try {
		var suffix = mmu.loadInstruction16((address + 2) >>> 0);
		return Number.isInteger(suffix) && (suffix & 0xf800) === 0xf800
			? (address + 4) >>> 0
			: null;
	} catch (error) {
		return null;
	}
}

Console.prototype.stepOver = function() {
	if (this.stillRunning || this.gba.running) {
		this.pause();
	}
	var targetAddress = this.getStepOverTargetAddress();
	if (targetAddress === null) {
		this.stepOverTargetAddress = null;
		this.refreshExecutionHook();
		this.step();
		return false;
	}
	this.stepOverTargetAddress = targetAddress;
	this.refreshExecutionHook();
	this.run();
	return true;
}

Console.prototype.runVisible = function() {
	if (this.stillRunning) {
		return;
	}
	if (this.gba.running) {
		this.pause();
	}

	this.stillRunning = true;
	this.watchpointSampling = true;
	this.notifyExecutionState();
	var generation = ++this.runGeneration;
	var self = this;
	var run = function() {
		if (!self.stillRunning || self.runGeneration !== generation) {
				return;
			}
			try {
				if (self.shouldStopAtBreakpoint()) {
					self.breakpointHit();
					return;
				}
				self.pollGamepadInput(false);
				self.step(false, true);
			if (!self.stillRunning || self.runGeneration !== generation) {
				return;
			}
			self.flushLog();
			setTimeout(run, 0);
		} catch (exception) {
			self.log(self.gba.LOG_DEBUG, exception);
			self.pause();
			throw exception;
		}
	}
	setTimeout(run, 0);
}

Console.prototype.run = function() {
	if (this.stillRunning) {
		return;
	}

	this.stillRunning = true;
	this.watchpointSampling = true;
	++this.runGeneration;
	var regs = document.getElementById('registers');
	var mem = document.getElementById('memory');
	regs.setAttribute('class', 'disabled');
	mem.setAttribute('class', 'disabled');
	this.gba.runStable();
	this.notifyExecutionState();
}

Console.prototype.runFrame = function() {
	if (this.stillRunning) {
		return;
	}
	if (this.gba.running) {
		this.pause();
	}

	this.stillRunning = true;
	this.watchpointSampling = true;
	this.notifyExecutionState();
	var generation = ++this.runGeneration;
	var regs = document.getElementById('registers');
	var mem = document.getElementById('memory');
	regs.setAttribute('class', 'disabled');
	mem.setAttribute('class', 'disabled');
	var self = this;
	var run = function() {
		if (!self.stillRunning || self.runGeneration !== generation) {
			return;
		}
		try {
			self.pollGamepadInput(true);
			self.gba.step();
			if (!self.stillRunning || self.runGeneration !== generation) {
				return;
			}
			self.pause();
		} catch (exception) {
			self.log(self.gba.LOG_DEBUG, exception);
			self.pause();
			throw exception;
		}
	}
	setTimeout(run, 0);
}

Console.prototype.pause = function() {
	this.stillRunning = false;
	this.watchpointSampling = false;
	++this.runGeneration;
	if (this.stepOverTargetAddress !== null) {
		this.stepOverTargetAddress = null;
		this.refreshExecutionHook();
	}
	var savedataStored = this.gba.pause();
	var regs = document.getElementById('registers');
	var mem = document.getElementById('memory');
	mem.removeAttribute('class');
	regs.removeAttribute('class');
	this.update();
	this.flushLog();
	this.notifyExecutionState();
	return savedataStored;
}

Console.prototype.breakpointHit = function() {
	this.pause();
	this.log(
		this.gba.LOG_DEBUG,
		'Hit breakpoint at ' + hex(this.currentInstructionAddress())
	);
}

Console.prototype.currentInstructionAddress = function() {
	var instruction = this.cpu && this.cpu.instruction;
	if (instruction && Number.isInteger(instruction.address)) {
		return instruction.address >>> 0;
	}
	// R15 points one instruction-width beyond the instruction about to execute.
	var width = this.cpu.instructionWidth || (this.cpu.execMode ? 2 : 4);
	return (this.cpu.gprs[this.cpu.PC] - width) >>> 0;
}

Console.prototype.goToCurrentInstruction = function() {
	if (!this.memory || typeof this.memory.scrollTo !== 'function') {
		return false;
	}
	return this.memory.scrollTo(this.currentInstructionAddress());
}

Console.prototype.parseBreakpointCondition = function(condition) {
	var text = condition === undefined || condition === null
		? ""
		: String(condition).trim();
	if (!text) {
		return { valid: true, condition: null, text: "" };
	}
	var match = text.match(/^r(1[0-5]|[0-9])\s*(==|!=|<=|>=|<|>)\s*(0x[0-9a-f]{1,8}|[0-9]{1,10})$/i);
	if (!match) {
		return { valid: false };
	}
	var value = /^0x/i.test(match[3])
		? parseInt(match[3].slice(2), 16)
		: Number(match[3]);
	if (!Number.isSafeInteger(value) || value < 0 || value > 0xffffffff) {
		return { valid: false };
	}
	var register = Number(match[1]);
	var operator = match[2];
	return {
		valid: true,
		condition: { register: register, operator: operator, value: value >>> 0 },
		text: "R" + register + " " + operator + " " + hex(value >>> 0)
	};
}

Console.prototype.breakpointConditionMatches = function(address) {
	var condition = this.breakpointConditions && this.breakpointConditions[address];
	if (!condition) {
		return true;
	}
	if (!this.cpu || !this.cpu.gprs || condition.register >= this.cpu.gprs.length) {
		return false;
	}
	var actual = this.cpu.gprs[condition.register] >>> 0;
	var expected = condition.value >>> 0;
	switch (condition.operator) {
		case "==": return actual === expected;
		case "!=": return actual !== expected;
		case "<": return actual < expected;
		case "<=": return actual <= expected;
		case ">": return actual > expected;
		case ">=": return actual >= expected;
		default: return false;
	}
}

Console.prototype.addBreakpoint = function(addr, conditionText) {
	var parsedCondition = this.parseBreakpointCondition(conditionText);
	if (!parsedCondition.valid) {
		return false;
	}
	if (typeof addr == 'string') {
		addr = addr.trim().replace(/^0x/i, '');
		if (!/^[0-9a-f]+$/i.test(addr)) {
			return false;
		}
		addr = parseInt(addr, 16);
	}
	if (!Number.isInteger(addr) || addr < 0 || addr > 0xFFFFFFFF) {
		return false;
	}
	addr = addr >>> 0;
	this.breakpoints[addr] = true;
	this.refreshExecutionHook();
	if (!this.breakpointConditions) {
		this.breakpointConditions = Object.create(null);
	}
	this.breakpointConditions[addr] = parsedCondition.condition;
	var bpId = 'bp' + addr;
	var bpLi = document.getElementById(bpId);
	if (!bpLi) {
		bpLi = document.createElement('li');
		bpLi.id = bpId;
		bpLi.address = addr;
		var cb = document.createElement('input');
		cb.setAttribute('type', 'checkbox');
		cb.setAttribute('checked', 'checked');
		var self = this;
		cb.addEventListener('click', function() {
			self.breakpoints[addr] = cb.checked;
			self.refreshExecutionHook();
		}, false);
		bpLi.appendChild(cb);
		var label = document.createElement('span');
		bpLi.conditionLabel = label;
		bpLi.appendChild(label);
		document.getElementById('breakpointView').appendChild(bpLi);
	}
	if (bpLi.children && bpLi.children[0]) {
		bpLi.children[0].checked = true;
	}
	if (bpLi.conditionLabel) {
		bpLi.conditionLabel.textContent = hex(addr) +
			(parsedCondition.text ? " · " + parsedCondition.text : "");
	}
	return true;
}

Console.prototype.testBreakpoints = function() {
	if (this.activeWatchpointCount) {
		this.watchpointSampling = !!(this.stillRunning || this.gba.running);
	}
	if (this.pendingWatchpoint) {
		this.hitWatchpoint();
		return false;
	}
	var address = this.currentInstructionAddress();
	if (this.skipBreakpointAddress === address) {
		// Keep the one-shot resume marker until the frame gate actually allows
		// an instruction to execute. A vblank at this exact address must not
		// immediately hit the same breakpoint again on the following frame.
		if (!this.gba.waitFrame()) {
			return false;
		}
		this.skipBreakpointAddress = null;
		return true;
	}
	if (this.breakpoints[address] && this.breakpointConditionMatches(address)) {
		this.skipBreakpointAddress = address;
		this.breakpointHit();
		return false;
	}
	if (this.stepOverTargetAddress === address) {
		this.stepOverTargetAddress = null;
		this.refreshExecutionHook();
		this.pause();
		this.log(
			this.gba.LOG_DEBUG,
			'Step over completed at ' + hex(address)
		);
		return false;
	}
	return this.gba.waitFrame();
};

Console.prototype.shouldStopAtBreakpoint = function() {
	var address = this.currentInstructionAddress();
	if (this.skipBreakpointAddress === address) {
		return false;
	}
	if (this.breakpoints[address] && this.breakpointConditionMatches(address)) {
		// Let the next explicit run continue through this instruction once.
		this.skipBreakpointAddress = address;
		return true;
	}
	return false;
};

Memory = function(mmu) {
	this.mmu = mmu;
	this.ul = document.getElementById('memoryView');
	row = this.createRow(0);
	this.ul.appendChild(row);
	this.rowHeight = row.offsetHeight;
	this.numberRows = this.ul.parentNode.offsetHeight / this.rowHeight + 2;
	this.ul.removeChild(row);
	this.scrollTop = 50 - this.ul.parentElement.firstElementChild.offsetHeight;

	for (var i = 0; i < this.numberRows; ++i) {
		this.ul.appendChild(this.createRow(i << 4));
	}
	this.ul.parentElement.scrollTop = this.scrollTop;

	var self = this;
	this.ul.parentElement.addEventListener('scroll', function(e) { self.scroll(e) }, true);
	window.addEventListener('resize', function(e) { self.resize() }, true);
}

Memory.prototype.scroll = function(e) {
	while (this.ul.parentElement.scrollTop - this.scrollTop < this.rowHeight) {
		if (this.ul.firstChild.offset == 0) {
			break;
		}
		var victim = this.ul.lastChild;
		this.ul.removeChild(victim);
		victim.offset = (this.ul.firstChild.offset - 16) >>> 0;
		this.refresh(victim);
		this.ul.insertBefore(victim, this.ul.firstChild);
		this.ul.parentElement.scrollTop += this.rowHeight;
	}
	while (this.ul.parentElement.scrollTop - this.scrollTop > this.rowHeight * 2) {
		var victim = this.ul.firstChild;
		this.ul.removeChild(victim);
		victim.offset = (this.ul.lastChild.offset + 16) >>> 0;
		this.refresh(victim);
		this.ul.appendChild(victim);
		this.ul.parentElement.scrollTop -= this.rowHeight;
	}
	if (this.ul.parentElement.scrollTop < this.scrollTop) {
		this.ul.parentElement.scrollTop = this.scrollTop;
		e.preventDefault();
	}
}

Memory.prototype.resize = function() {
	this.numberRows = this.ul.parentNode.offsetHeight / this.rowHeight + 2;
	if (this.numberRows > this.ul.children.length) {
		var offset = (this.ul.lastChild.offset + 16) >>> 0;
		for (var i = 0; i < this.numberRows - this.ul.children.length; ++i) {
			var row = this.createRow(offset);
			this.refresh(row);
			this.ul.appendChild(row);
			offset = (offset + 16) >>> 0;
		}
	} else {
		for (var i = 0; i < this.ul.children.length - this.numberRows; ++i) {
			this.ul.removeChild(this.ul.lastChild);
		}
	}
}

Memory.prototype.refresh = function(row) {
	var showChanged;
	var newValue;
	var child;
	row.firstChild.textContent = hex(row.offset);
	if (row.oldOffset == row.offset) {
		showChanged = true;
	} else {
		row.oldOffset = row.offset;
		showChanged = false;
	}
	for (var i = 0; i < 16; ++i) {
		child = row.children[i + 1];
		try {
			newValue = this.mmu.loadU8(row.offset + i);
			if (newValue >= 0) {
				newValue = hex(newValue, 2, false);
				if (child.textContent == newValue) {
					child.setAttribute('class', 'memoryCell');
				} else if (showChanged) {
					child.setAttribute('class', 'memoryCell changed');
					child.textContent = newValue;
				} else {
					child.setAttribute('class', 'memoryCell');
					child.textContent = newValue;
				}
			} else {
				child.setAttribute('class', 'memoryCell');
				child.textContent = '--';				
			}
		} catch (exception) {
			child.setAttribute('class', 'memoryCell');
			child.textContent = '--';
		}
	}
}

Memory.prototype.refreshAll = function() {
	for (var i = 0; i < this.ul.children.length; ++i) {
		this.refresh(this.ul.children[i]);
	}
}

Memory.prototype.createRow = function(startOffset) {
	var li = document.createElement('li');
	var offset = document.createElement('span');
	offset.setAttribute('class', 'memoryOffset');
	offset.textContent = hex(startOffset);
	li.appendChild(offset);

	for (var i = 0; i < 16; ++i) {
		var b = document.createElement('span');
		b.textContent = '00';
		b.setAttribute('class', 'memoryCell');
		li.appendChild(b);
	}
	li.offset = startOffset;
	li.oldOffset = startOffset;
	return li;
}

Memory.prototype.scrollTo = function(offset) {
	if (
		typeof offset !== 'number' ||
		!Number.isSafeInteger(offset) ||
		offset < 0 ||
		offset > 0xFFFFFFFF
	) {
		return false;
	}
	offset = Math.floor(offset / 16) * 16;
	if (offset) {
		for (var i = 0; i < this.ul.children.length; ++i) {
			var child = this.ul.children[i];
			child.offset = (offset + (i - 1) * 16) >>> 0;
			this.refresh(child);
		}
		this.ul.parentElement.scrollTop = this.scrollTop + this.rowHeight;
	} else {
		for (var i = 0; i < this.ul.children.length; ++i) {
			var child = this.ul.children[i];
			child.offset = (offset + i * 16) >>> 0;
			this.refresh(child);
		}
		this.ul.parentElement.scrollTop = this.scrollTop;
	}
	return true;
}

function PaletteViewer(palette) {
	this.palette = palette;
	this.view = document.createElement('canvas');
	this.view.setAttribute('class', 'paletteView');
	this.view.setAttribute('width', '240');
	this.view.setAttribute('height', '500');
}

PaletteViewer.prototype.insertChildren = function(container) {
	container.appendChild(this.view);
}

PaletteViewer.prototype.redraw = function() {
	var context = this.view.getContext('2d');
	context.clearRect(0, 0, this.view.width, this.view.height);
	for (var p = 0; p < 2; ++p) {
		for (var y = 0; y < 16; ++y) {
			for (var x = 0; x < 16; ++x) {
				var color = this.palette.loadU16((p * 256 + y * 16 + x) * 2);
				var r = (color & 0x001F) << 3;
				var g = (color & 0x03E0) >> 2;
				var b = (color & 0x7C00) >> 7;
				context.fillStyle = '#' + hex(r, 2, false) + hex(g, 2, false) + hex(b, 2, false);
				context.fillRect(x * 15 + 1, y * 15 + p * 255 + 1, 13, 13);
			}
		}
	}
}

function TileViewer(vram, palette) {
	this.BG_MAP_WIDTH = 256;
	this.vram = vram;
	this.palette = palette;
	this.colorDepth = 4;
	this.tileSource = 'bg';

	this.view = document.createElement('canvas');
	this.view.setAttribute('class', 'tileView');
	this.view.setAttribute('width', '256');
	this.view.setAttribute('height', '512');

	this.activePalette = 0;
}

TileViewer.prototype.setColorDepth = function(colorDepth) {
	colorDepth = Number(colorDepth);
	if (colorDepth !== 4 && colorDepth !== 8) {
		return false;
	}
	this.colorDepth = colorDepth;
	this.updateViewSize();
	this.redraw();
	return true;
};

TileViewer.prototype.setSource = function(tileSource) {
	if (tileSource !== 'bg' && tileSource !== 'obj') {
		return false;
	}
	this.tileSource = tileSource;
	this.updateViewSize();
	this.redraw();
	return true;
};

TileViewer.prototype.sourceOffset = function() {
	if (this.tileSource !== 'obj') {
		return 0;
	}
	var mode = this.vram.video && this.vram.video.backgroundMode;
	return mode >= 3 && mode <= 5 ? 0x14000 : 0x10000;
};

TileViewer.prototype.updateViewSize = function() {
	var tileBytes = this.colorDepth === 8 ? 64 : 32;
	var availableBytes = this.tileSource === 'obj'
		? 0x18000 - this.sourceOffset()
		: 0x10000;
	var tileCount = availableBytes / tileBytes;
	this.view.height = Math.ceil(tileCount / (this.BG_MAP_WIDTH / 8)) * 8;
};

TileViewer.prototype.setPalette = function(palette) {
	palette = Number(palette);
	if (!Number.isInteger(palette) || palette < 0 || palette > 15) {
		return false;
	}
	this.activePalette = palette;
	if (this.colorDepth === 4) {
		this.redraw();
	}
	return true;
};

TileViewer.prototype.insertChildren = function(container) {
	container.appendChild(this.view);
};

TileViewer.prototype.redraw = function() {
	var context = this.view.getContext('2d');
	var data = context.createImageData(this.BG_MAP_WIDTH, this.view.height);
	var t = 0;
	for (var y = 0; y < this.view.height; y += 8) {
		for (var x = 0; x < this.BG_MAP_WIDTH; x += 8) {
			this.drawTile(data.data, t, this.activePalette, x + y * this.BG_MAP_WIDTH, this.BG_MAP_WIDTH);
			++t;
		}
	}
	context.putImageData(data, 0, 0);
};

TileViewer.prototype.drawTile = function(data, tile, palette, offset, stride) {
	var colorDepth = this.colorDepth;
	var paletteOffset = this.tileSource === 'obj' ? 0x200 : 0;
	if (colorDepth === 4) {
		paletteOffset += palette << 5;
	}
	var memOffset = this.sourceOffset() + (colorDepth === 8 ? tile << 6 : tile << 5);
	for (var j = 0; j < 8; ++j) {
		var rowOffset = memOffset + (j << 3);
		var row = colorDepth === 4 ? this.vram.load32(rowOffset) : 0;
		for (var i = 0; i < 8; ++i) {
			var index = colorDepth === 8
				? this.vram.loadU8(rowOffset + i)
				: (row >> (i << 2)) & 0xF;
			var color = this.palette.loadU16((index << 1) + paletteOffset);
			var r = (color & 0x001F) << 3;
			var g = (color & 0x03E0) >> 2;
			var b = (color & 0x7C00) >> 7;
			data[(offset + i + stride * j) * 4 + 0] = r;
			data[(offset + i + stride * j) * 4 + 1] = g;
			data[(offset + i + stride * j) * 4 + 2] = b;
			data[(offset + i + stride * j) * 4 + 3] = 255;
		}
	}
};

function BackgroundMapViewer(vram, palette, io) {
	this.vram = vram;
	this.palette = palette;
	this.io = io;
	this.background = 0;
	this.lastDraw = 0;
	this.minRedrawInterval = 100;
	this.imageData = null;
	this.view = document.createElement('canvas');
	this.view.setAttribute('class', 'backgroundMapView');
	this.view.setAttribute('aria-label', '文字背景地图，红框表示当前屏幕区域');
	this.view.setAttribute('width', '256');
	this.view.setAttribute('height', '256');
	this.status = document.createElement('p');
	this.status.setAttribute('class', 'background-map-status');
	this.status.setAttribute('role', 'status');
}

BackgroundMapViewer.prototype.readRegister = function(offset) {
	if (!this.io || !Number.isFinite(offset)) {
		return 0;
	}
	if (this.io.registers && typeof this.io.registers.length === 'number') {
		return this.io.registers[offset >> 1] || 0;
	}
	if (typeof this.io.loadU16 === 'function') {
		return this.io.loadU16(offset) || 0;
	}
	return 0;
};

BackgroundMapViewer.prototype.setBackground = function(background) {
	background = Number(background);
	if (!Number.isInteger(background) || background < 0 || background > 3) {
		return false;
	}
	this.background = background;
	this.redraw(true);
	return true;
};

BackgroundMapViewer.prototype.insertChildren = function(container) {
	container.appendChild(this.status);
	container.appendChild(this.view);
};

BackgroundMapViewer.prototype.redraw = function(force) {
	var now = typeof Date !== 'undefined' ? Date.now() : 0;
	if (!force && this.lastDraw && now - this.lastDraw < this.minRedrawInterval) {
		return false;
	}
	this.lastDraw = now;
	var context = this.view.getContext('2d');
	var io = this.io;
	var bg = this.background;
	var dispcnt = this.readRegister(io && io.DISPCNT);
	var mode = dispcnt & 0x7;
	var bgEnabled = !!(dispcnt & (0x100 << bg));
	var name = 'BG' + bg;
	var supportsTextBackground = mode === 0 || (mode === 1 && bg < 2);
	if (!supportsTextBackground || !this.vram || !this.palette) {
		if (this.view.width !== 240 || this.view.height !== 160) {
			this.view.width = 240;
			this.view.height = 160;
			this.imageData = null;
		}
		context.clearRect(0, 0, this.view.width, this.view.height);
		this.status.textContent = !supportsTextBackground
			? name + ' 在显示模式 ' + mode + ' 下不是文字背景，无法显示地图。'
			: '背景地图数据暂不可用。';
		return true;
	}

	var control = this.readRegister((io.BG0CNT || 0x008) + (bg << 1));
	var hofs = this.readRegister((io.BG0HOFS || 0x010) + (bg << 2));
	var vofs = this.readRegister((io.BG0VOFS || 0x012) + (bg << 2));
	var size = (control >> 14) & 0x3;
	var width = size & 1 ? 512 : 256;
	var height = size & 2 ? 512 : 256;
	var colorDepth = control & 0x0080 ? 8 : 4;
	var charBase = ((control >> 2) & 0x3) << 14;
	var screenBase = ((control >> 8) & 0x1F) << 11;
	var blocksWide = width >> 8;
	var tilesWide = width >> 3;
	var tilesHigh = height >> 3;
	if (this.view.width !== width || this.view.height !== height) {
		this.view.width = width;
		this.view.height = height;
		this.imageData = null;
	}
	if (!this.imageData || this.imageData.width !== width || this.imageData.height !== height) {
		this.imageData = context.createImageData(width, height);
	}
	var image = this.imageData;
	var data = image.data;
	var colors = new Uint16Array(256);
	for (var colorIndex = 0; colorIndex < 256; ++colorIndex) {
		colors[colorIndex] = this.palette.loadU16(colorIndex << 1);
	}
	for (var tileY = 0; tileY < tilesHigh; ++tileY) {
		for (var tileX = 0; tileX < tilesWide; ++tileX) {
			var block = ((tileY >> 5) * blocksWide) + (tileX >> 5);
			var mapOffset = screenBase + (block << 11) + (((tileY & 31) * 32 + (tileX & 31)) << 1);
			var entry = this.vram.loadU16(mapOffset);
			var tileNumber = entry & 0x03FF;
			var hflip = !!(entry & 0x0400);
			var vflip = !!(entry & 0x0800);
			var paletteBase = colorDepth === 4 ? ((entry >> 12) & 0xF) << 4 : 0;
			var tileOffset = charBase + (tileNumber << (colorDepth === 8 ? 6 : 5));
			for (var localY = 0; localY < 8; ++localY) {
				var sourceY = vflip ? 7 - localY : localY;
				var rowOffset = tileOffset + (sourceY << 3);
				var packed = colorDepth === 4 ? this.vram.load32(tileOffset + (sourceY << 2)) : 0;
				for (var localX = 0; localX < 8; ++localX) {
					var sourceX = hflip ? 7 - localX : localX;
					var index = colorDepth === 8
						? this.vram.loadU8(rowOffset + sourceX)
						: (packed >>> (sourceX << 2)) & 0xF;
					var color = colors[paletteBase + index];
					var pixel = ((tileY * 8 + localY) * width + tileX * 8 + localX) << 2;
					data[pixel] = (color & 0x001F) << 3;
					data[pixel + 1] = (color & 0x03E0) >> 2;
					data[pixel + 2] = (color & 0x7C00) >> 7;
					data[pixel + 3] = 255;
				}
			}
		}
	}
	context.putImageData(image, 0, 0);
	var scrollX = hofs & (width - 1);
	var scrollY = vofs & (height - 1);
	this.drawViewport(context, width, height, scrollX, scrollY);
	this.status.textContent = name + ' · 模式 ' + mode + ' · ' + colorDepth + 'bpp · ' +
		width + ' × ' + height + ' · 滚动 ' + scrollX + ', ' + scrollY +
		(bgEnabled ? ' · 图层已启用' : ' · 图层已关闭');
	return true;
};

BackgroundMapViewer.prototype.drawViewport = function(context, width, height, x, y) {
	var viewportWidth = Math.min(240, width);
	var viewportHeight = Math.min(160, height);
	var rightWidth = Math.min(viewportWidth, width - x);
	var bottomHeight = Math.min(viewportHeight, height - y);
	context.lineWidth = 2;
	context.strokeStyle = '#ff3154';
	context.strokeRect(x + 1, y + 1, Math.max(0, rightWidth - 2), Math.max(0, bottomHeight - 2));
	if (rightWidth < viewportWidth) {
		context.strokeRect(0, y + 1, viewportWidth - rightWidth, Math.max(0, bottomHeight - 2));
	}
	if (bottomHeight < viewportHeight) {
		context.strokeRect(x + 1, 0, Math.max(0, rightWidth - 2), viewportHeight - bottomHeight);
		if (rightWidth < viewportWidth) {
			context.strokeRect(0, 0, viewportWidth - rightWidth, viewportHeight - bottomHeight);
		}
	}
};
