function Console(gba) {
	this.cpu = gba.cpu;
	this.gba = gba;
	this.previousLogger = gba.log;
	this.previousLogLevel = gba.logLevel;
	this.ul = document.getElementById('console');
	this.gprs = document.getElementById('gprs');
	this.memory = new Memory(gba.mmu);
	this.breakpoints = Object.create(null);
	this.logQueue = [];
	this.runGeneration = 0;
	this.skipBreakpointAddress = null;
	this.nextGamepadPollAt = 0;

	this.activeView = null;
	this.paletteView = new PaletteViewer(gba.video.renderPath.palette);
	this.tileView = new TileViewer(gba.video.renderPath.vram, gba.video.renderPath.palette);
	this.update();

	var self = this;
	this.logger = function (level, message) { self.log(level, message) };
	this.gba.setLogger(this.logger);
	this.gba.doStep = function () { return self.testBreakpoints() };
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
}

Console.prototype.setView = function(view) {
	var container = document.getElementById('debugViewer');
	var tileControls = document.getElementById('tileViewControls');
	if (tileControls) {
		tileControls.hidden = view !== this.tileView;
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
		this.cpu.step();
		this.update();
	} catch (exception) {
		this.log(this.gba.LOG_DEBUG, exception);
		throw exception;
	}
}

Console.prototype.runVisible = function() {
	if (this.stillRunning) {
		return;
	}
	if (this.gba.running) {
		this.pause();
	}

	this.stillRunning = true;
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
	++this.runGeneration;
	var regs = document.getElementById('registers');
	var mem = document.getElementById('memory');
	regs.setAttribute('class', 'disabled');
	mem.setAttribute('class', 'disabled');
	this.gba.runStable();
}

Console.prototype.runFrame = function() {
	if (this.stillRunning) {
		return;
	}
	if (this.gba.running) {
		this.pause();
	}

	this.stillRunning = true;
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
	++this.runGeneration;
	this.gba.pause();
	var regs = document.getElementById('registers');
	var mem = document.getElementById('memory');
	mem.removeAttribute('class');
	regs.removeAttribute('class');
	this.update();
	this.flushLog();
}

Console.prototype.breakpointHit = function() {
	this.pause();
	this.log(
		this.gba.LOG_DEBUG,
		'Hit breakpoint at ' + hex(this.currentInstructionAddress())
	);
}

Console.prototype.currentInstructionAddress = function() {
	// R15 points one instruction-width beyond the instruction about to execute.
	var width = this.cpu.instructionWidth || (this.cpu.execMode ? 2 : 4);
	return (this.cpu.gprs[this.cpu.PC] - width) >>> 0;
}

Console.prototype.addBreakpoint = function(addr) {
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
		}, false);
		bpLi.appendChild(cb);
		bpLi.appendChild(document.createTextNode(hex(addr)));
		document.getElementById('breakpointView').appendChild(bpLi);
	}
	return true;
}

Console.prototype.testBreakpoints = function() {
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
	if (this.breakpoints[address]) {
		this.skipBreakpointAddress = address;
		this.breakpointHit();
		return false;
	}
	return this.gba.waitFrame();
};

Console.prototype.shouldStopAtBreakpoint = function() {
	var address = this.currentInstructionAddress();
	if (this.skipBreakpointAddress === address) {
		return false;
	}
	if (this.breakpoints[address]) {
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
