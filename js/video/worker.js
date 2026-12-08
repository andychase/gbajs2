importScripts('software.js');

var video = new GameBoyAdvanceSoftwareRenderer();
var proxyBacking = null;
var currentFrame = 0;
var pendingFrames = [];
var profilingEnabled = false;
var renderStartedAt = null;

self.finishDraw = function(pixelData) {
	var backing = pixelData.data.buffer;
	var message = { type: 'finish', backing: backing, frame: currentFrame };
	if (profilingEnabled && renderStartedAt !== null) {
		message.renderMs = performance.now() - renderStartedAt;
	}
	self.postMessage(message, [backing]);
}

function receiveDirty(dirty) {
	if (!dirty) {
		return;
	}
	for (var type in dirty) {
		switch (type) {
		case 'DISPCNT':
			video.writeDisplayControl(dirty[type]);
			break;
		case 'GREEN_SWAP':
			video.writeGreenSwap(dirty[type]);
			break;
		case 'BGCNT':
			for (var i in dirty[type]) {
				if (typeof(dirty[type][i]) === 'number') {
					video.writeBackgroundControl(i, dirty[type][i]);
				}
			}
			break;
		case 'BGHOFS':
			for (var i in dirty[type]) {
				if (typeof(dirty[type][i]) === 'number') {
					video.writeBackgroundHOffset(i, dirty[type][i]);
				}
			}
			break;
		case 'BGVOFS':
			for (var i in dirty[type]) {
				if (typeof(dirty[type][i]) === 'number') {
					video.writeBackgroundVOffset(i, dirty[type][i]);
				}
			}
			break;
		case 'BGX':
			for (var i in dirty[type]) {
				if (typeof(dirty[type][i]) === 'number') {
					video.writeBackgroundRefX(i, dirty[type][i]);
				}
			}
			break;
		case 'BGY':
			for (var i in dirty[type]) {
				if (typeof(dirty[type][i]) === 'number') {
					video.writeBackgroundRefY(i, dirty[type][i]);
				}
			}
			break;
		case 'BGPA':
			for (var i in dirty[type]) {
				if (typeof(dirty[type][i]) === 'number') {
					video.writeBackgroundParamA(i, dirty[type][i]);
				}
			}
			break;
		case 'BGPB':
			for (var i in dirty[type]) {
				if (typeof(dirty[type][i]) === 'number') {
					video.writeBackgroundParamB(i, dirty[type][i]);
				}
			}
			break;
		case 'BGPC':
			for (var i in dirty[type]) {
				if (typeof(dirty[type][i]) === 'number') {
					video.writeBackgroundParamC(i, dirty[type][i]);
				}
			}
			break;
		case 'BGPD':
			for (var i in dirty[type]) {
				if (typeof(dirty[type][i]) === 'number') {
					video.writeBackgroundParamD(i, dirty[type][i]);
				}
			}
			break;
		case 'WIN0H':
			video.writeWin0H(dirty[type]);
			break;
		case 'WIN1H':
			video.writeWin1H(dirty[type]);
			break;
		case 'WIN0V':
			video.writeWin0V(dirty[type]);
			break;
		case 'WIN1V':
			video.writeWin1V(dirty[type]);
			break;
		case 'WININ':
			video.writeWinIn(dirty[type]);
			break;
		case 'WINOUT':
			video.writeWinOut(dirty[type]);
			break;
		case 'BLDCNT':
			video.writeBlendControl(dirty[type]);
			break;
		case 'BLDALPHA':
			video.writeBlendAlpha(dirty[type]);
			break;
		case 'BLDY':
			video.writeBlendY(dirty[type]);
			break;
		case 'MOSAIC':
			video.writeMosaic(dirty[type]);
			break;
		case 'memory':
			receiveMemory(dirty.memory);
			break;
		}
	}
}

function receiveMemory(memory) {
	if (memory.palette) {
		video.palette.overwrite(new Uint16Array(memory.palette));
	}
	if (memory.oam) {
		video.oam.overwrite(new Uint16Array(memory.oam));
	}
	if (memory.vram) {
		for (var i = 0; i < 12; ++i) {
			var snapshot = memory.vram[i];
			// Reset/restore messages carry full blocks; ordinary writes may carry
			// only the dirty pages captured for this scanline.
			if (snapshot && typeof snapshot.byteLength == 'number') {
				video.vram.insert(i << 12, new Uint16Array(snapshot));
			} else if (snapshot && snapshot.patches) {
				for (var patch = 0; patch < snapshot.patches.length; ++patch) {
					var update = snapshot.patches[patch];
					video.vram.insert(
						(i << 12) + (update.offset >> 1),
						new Uint16Array(update.buffer)
					);
				}
			}
		}
	}
}

function primeObjOamForLineZero(snapshot) {
	if (!snapshot) {
		return;
	}
	video.oam.overwrite(new Uint16Array(snapshot));
	video.primeObjOamForLineZero();
}

function drawQueuedScanline(scanline) {
	primeObjOamForLineZero(scanline.oamPrime);
	receiveDirty(scanline.dirty);
	video.drawScanline(scanline.y, proxyBacking);
}

function renderFrame(data) {
	currentFrame = data.frame;
	renderStartedAt = profilingEnabled ? performance.now() : null;
	var scanline = 0;
	for (var i = 0; i < data.scanlines.length; ++i) {
		for (var y = scanline; y < data.scanlines[i].y; ++y) {
			video.drawScanline(y, proxyBacking);
		}
		scanline = data.scanlines[i].y + 1;
		drawQueuedScanline(data.scanlines[i]);
	}
	for (var y = scanline; y < 160; ++y) {
		video.drawScanline(y, proxyBacking);
	}
	video.finishDraw(self);
	renderStartedAt = null;
}

var handlers = {
	profile: function(data) {
		profilingEnabled = !!data.enabled;
	},

	clear: function(data) {
		video.clear(data);
	},

	scanline: function(data) {
		primeObjOamForLineZero(data.oamPrime);
		receiveDirty(data.dirty);
		video.drawScanline(data.y, proxyBacking);
	},

	start: function(data) {
		proxyBacking = data.backing;
		video.setBacking(data.backing);
	},

	backing: function(data) {
		proxyBacking = { data: new Uint8ClampedArray(data.backing) };
		video.attachBacking(proxyBacking);
		if (pendingFrames.length) {
			renderFrame(pendingFrames.shift());
		}
	},

	finish: function(data) {
		if (
			!proxyBacking ||
			!proxyBacking.data ||
			!proxyBacking.data.buffer.byteLength
		) {
			pendingFrames.push(data);
			return;
		}
		renderFrame(data);
	},
};

self.onmessage = function(message) {
	handlers[message.data['type']](message.data);
};
