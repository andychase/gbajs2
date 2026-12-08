class GameBoyAdvance {
	constructor() {
		this.LOG_ERROR = 1;
		this.LOG_WARN = 2;
		this.LOG_STUB = 4;
		this.LOG_INFO = 8;
		this.LOG_DEBUG = 16;

		this.SYS_ID = "com.endrift.gbajs";

		this.logLevel = this.LOG_ERROR | this.LOG_WARN;

		this.rom = null;
		this.saveRomIdentity = null;
		this.saveRomIdentityReady = null;
		this.saveStorageBaseline = null;
		this.hasSaveStorageBaseline = false;
		this.savedataSource = null;
		this.savedataReady = Promise.resolve(false);
		this.savedataRestoreFailure = null;
		this.pendingAutoSavedata = null;

		this.cpu = new ARMCore();
		this.mmu = new GameBoyAdvanceMMU();
		this.irq = new GameBoyAdvanceInterruptHandler();
		this.io = new GameBoyAdvanceIO();
		this.audio = new GameBoyAdvanceAudio();
		this.video = new GameBoyAdvanceVideo();
		this.keypad = new GameBoyAdvanceKeypad();
		this.sio = new GameBoyAdvanceSIO();

		// TODO: simplify this graph
		this.cpu.mmu = this.mmu;
		this.cpu.irq = this.irq;

		this.mmu.cpu = this.cpu;
		this.mmu.core = this;

		this.irq.cpu = this.cpu;
		this.irq.io = this.io;
		this.irq.audio = this.audio;
		this.irq.video = this.video;
		this.irq.core = this;

		this.io.cpu = this.cpu;
		this.io.audio = this.audio;
		this.io.video = this.video;
		this.io.keypad = this.keypad;
		this.io.sio = this.sio;
		this.io.core = this;

		this.audio.cpu = this.cpu;
		this.audio.core = this;

		this.video.cpu = this.cpu;
		this.video.core = this;

		this.keypad.core = this;

		this.sio.core = this;

		this.keypad.registerHandlers();
		this.doStep = this.waitFrame;
		this.paused = false;
		this.running = false;
		this.runGeneration = 0;

		this.seenFrame = false;
		this.seenSave = false;
		this.savedataRetryFrames = 0;
		this.savedataStoreFailed = false;
		this.savedataStoreConflict = false;
		this.lastSavedataResetBlocked = false;
		this.lastVblank = 0;

		this.queue = null;
		this.reportFPS = null;
		// Pace frames against absolute deadlines at the GBA refresh rate
		// (280,896 cycles at 16,777,216 Hz) so timer latency does not accumulate.
		this.throttle = (this.video.TOTAL_LENGTH * 1000) / 16777216;
		this.nextFrameDeadline = 0;

		var self = this;
		if (window.addEventListener) {
			window.addEventListener("pagehide", function () {
				self.flushPendingSavedata();
			});
			window.addEventListener("beforeunload", function (event) {
				if (self.flushPendingSavedata()) {
					return;
				}
				event.preventDefault();
				event.returnValue = "";
				return "";
			});
		}
		window.queueFrame = function (f) {
			var now =
				window.performance &&
				typeof window.performance.now == "function"
					? window.performance.now()
					: Date.now();
			if (
				!self.nextFrameDeadline ||
				(window.document && window.document.hidden) ||
				now - self.nextFrameDeadline >= self.throttle * 4
			) {
				self.nextFrameDeadline = now;
			}
			self.nextFrameDeadline += self.throttle;
			var delay = Math.max(0, Math.ceil(self.nextFrameDeadline - now));
			self.queue = window.setTimeout(f, delay);
		};

		window.URL = window.URL || window.webkitURL;

		this.video.vblankCallback = function () {
			self.seenFrame = true;
		};
	}
	setCanvas(canvas) {
		if (canvas.offsetWidth != 240 || canvas.offsetHeight != 160) {
			var self = this;
			this.indirectCanvas = document.createElement("canvas");
			this.indirectCanvas.setAttribute("height", "160");
			this.indirectCanvas.setAttribute("width", "240");
			this.targetCanvas = canvas;
			this.setCanvasDirect(this.indirectCanvas);
			var targetContext = canvas.getContext("2d");
			this.video.drawCallback = function () {
				targetContext.drawImage(
					self.indirectCanvas,
					0,
					0,
					canvas.width,
					canvas.height
				);
			};
		} else {
			this.setCanvasDirect(canvas);
			var self = this;
		}
	}
	setCanvasDirect(canvas) {
		this.context = canvas.getContext("2d");
		this.video.setBacking(this.context);
	}
	setBios(bios, real) {
		if (real && (!bios || bios.byteLength !== this.mmu.SIZE_BIOS)) {
			throw new RangeError(
				"A real GBA BIOS image must be exactly " +
				this.mmu.SIZE_BIOS +
				" bytes"
			);
		}
		this.mmu.loadBios(bios, real);
	}
	setRom(rom) {
		if (
			this.mmu &&
			typeof this.mmu.isValidRom == "function" &&
			!this.mmu.isValidRom(rom)
		) {
			return false;
		}
		if (!this.reset()) {
			return false;
		}

		this.rom = this.mmu.loadRom(rom, true);
		if (!this.rom) {
			return false;
		}
		this.savedataRestoreFailure = null;
		var savedataResult = this.retrieveSavedata();
		this.savedataReady =
			savedataResult && typeof savedataResult.then == "function"
				? savedataResult
				: Promise.resolve(savedataResult);
		return true;
	}
	hasRom() {
		return !!this.rom;
	}
	loadRomFromBuffer(romBuffer, callback) {
		var completed = false;
		var finish = function (result, error) {
			if (completed) {
				return;
			}
			completed = true;
			if (callback) {
				if (error) {
					callback(result, error);
				} else {
					callback(result);
				}
			}
		};
		if (!romBuffer) {
			finish(false);
			return;
		}
		var maximumRomSize = this.mmu && this.mmu.MAX_ROM_SIZE;
		if (
			typeof romBuffer.byteLength === "number" &&
			Number.isFinite(romBuffer.byteLength) &&
			Number.isFinite(maximumRomSize) &&
			romBuffer.byteLength > maximumRomSize
		) {
			var sizeError = new RangeError(
				"GBA ROM exceeds the 32 MiB cartridge limit"
			);
			sizeError.code = "GBA_ROM_TOO_LARGE";
			finish(false, sizeError);
			return;
		}
		var loaded;
		try {
			loaded = this.setRom(romBuffer);
		} catch (error) {
			if (typeof this.WARN == "function") {
				this.WARN("Could not load ROM: " + error);
			}
			finish(false);
			return;
		}
		if (!loaded) {
			finish(false);
			return;
		}
		var savedataReady = this.savedataReady;
		if (!savedataReady || typeof savedataReady.then != "function") {
			finish(true);
			return;
		}
		var self = this;
		Promise.resolve(savedataReady).then(
			function () { finish(true); },
			function (error) {
				self.markSavedataRestoreFailure(error);
				if (typeof self.WARN == "function") {
					self.WARN("Could not restore the battery save: " + error);
				}
				finish(true);
			}
		);
	}
	loadRomFromFile(romFile, callback) {
		var self = this;
		var completed = false;
		var finish = function (result, error) {
			if (completed) {
				return;
			}
			completed = true;
			if (callback) {
				if (error) {
					callback(result, error);
				} else {
					callback(result);
				}
			}
		};
		if (!romFile) {
			finish(false);
			return;
		}
		var maximumRomSize = this.mmu && this.mmu.MAX_ROM_SIZE;
		if (
			typeof romFile.size === "number" &&
			Number.isFinite(romFile.size) &&
			Number.isFinite(maximumRomSize) &&
			romFile.size > maximumRomSize
		) {
			var sizeError = new RangeError(
				"GBA ROM exceeds the 32 MiB cartridge limit"
			);
			sizeError.code = "GBA_ROM_TOO_LARGE";
			finish(false, sizeError);
			return;
		}
		var reader;
		try {
			reader = new FileReader();
		} catch (error) {
			finish(false);
			return;
		}
		reader.onload = function (e) {
			if (completed) {
				return;
			}
			self.loadRomFromBuffer(e.target.result, finish);
		};
		reader.onerror = function () {
			finish(false);
		};
		reader.onabort = function () {
			finish(false);
		};
		try {
			reader.readAsArrayBuffer(romFile);
		} catch (error) {
			finish(false);
		}
	}
	reset() {
		// Reset replaces the CPU and video state, so invalidate any queued run
		// callbacks before clearing the old cartridge and its pending writes.
		// Keep the old machine alive if its battery save could not be persisted.
		this.lastSavedataResetBlocked = false;
		if (!this.pause()) {
			this.lastSavedataResetBlocked = true;
			return false;
		}
		if (
			this.sio &&
			this.sio.linkLayer &&
			typeof this.sio.linkLayer.disconnect == "function"
		) {
			this.sio.linkLayer.disconnect("游戏重置后已断开本机联机");
		}
		this.saveRomIdentity = null;
		this.saveRomIdentityReady = null;
		this.saveStorageBaseline = null;
		this.hasSaveStorageBaseline = false;
		this.savedataSource = null;
		this.savedataReady = Promise.resolve(false);

		this.mmu.clear();
		this.io.clear();
		this.audio.clear();
		this.video.clear();
		this.sio.clear();

		this.mmu.mmap(this.mmu.REGION_IO, this.io);
		this.mmu.mmap(
			this.mmu.REGION_PALETTE_RAM,
			this.video.renderPath.palette
		);
		this.mmu.mmap(this.mmu.REGION_VRAM, this.video.renderPath.vram);
		this.mmu.mmap(this.mmu.REGION_OAM, this.video.renderPath.oam);

		if (this.mmu.bios && typeof this.mmu.bios.beginHLEBoot == "function") {
			this.mmu.bios.beginHLEBoot();
		}
		this.cpu.resetCPU(0);
		return true;
	}
	step() {
		var irq = this.irq;
		var cpu = this.cpu;
		if (this.doStep === this.waitFrame) {
			// The default callback only checks and clears the frame marker. Inline
			// that operation in the hot instruction loop to avoid one call per op.
			while (!(irq && irq.stopped) && !this.seenFrame) {
				cpu.step();
			}
			this.seenFrame = false;
		} else {
			// Preserve custom frame callbacks used by embedders and tests.
			while (!(irq && irq.stopped) && this.doStep()) {
				cpu.step();
			}
		}
		// A STOP write can end a frame before waitFrame consumes the frame
		// callback. Do not let that stale marker shorten the first frame after
		// the keypad wakes the system.
		if (irq && irq.stopped) {
			this.seenFrame = false;
		}
	}
	waitFrame() {
		var seen = this.seenFrame;
		this.seenFrame = false;
		return !seen;
	}
	pause() {
		this.paused = true;
		this.running = false;
		this.runGeneration = (this.runGeneration || 0) + 1;
		this.audio.pause(true);
		if (this.queue) {
			clearTimeout(this.queue);
			this.queue = null;
		}
		return this.flushPendingSavedata();
	}
	flushPendingSavedata() {
		// Save writes are normally persisted one frame after the cartridge has
		// gone idle. Pausing, resetting, or closing the page during that grace
		// period must not leave the newest game progress only in memory.
		if (
			!this.mmu.save ||
			(!this.seenSave && !this.mmu.saveNeedsFlush())
		) {
			return true;
		}
		var stored = this.persistPendingSavedata();
		this.mmu.flushSave();
		return stored;
	}
	persistPendingSavedata() {
		var stored = false;
		try {
			stored = this.storeSavedata() === true;
		} catch (error) {
			this.WARN("Could not store savedata! " + error);
		}
		if (!stored) {
			this.seenSave = true;
			this.savedataRetryFrames = 60;
			if (
				!this.savedataStoreFailed &&
				typeof this.onSavedataStoreError == "function"
			) {
				try {
					this.onSavedataStoreError();
				} catch (error) {
					// UI reporting failures must not affect the pending battery save.
				}
			}
			this.savedataStoreFailed = true;
			return false;
		}
		this.seenSave = false;
		this.savedataRetryFrames = 0;
		this.savedataStoreConflict = false;
		if (
			this.savedataStoreFailed &&
			typeof this.onSavedataStoreRecovered == "function"
		) {
			try {
				this.onSavedataStoreRecovered();
			} catch (error) {
				// UI reporting failures must not affect a successful battery save.
			}
		}
		this.savedataStoreFailed = false;
		return true;
	}
	advanceFrame() {
		if (
			this.keypad &&
			typeof this.keypad.pollGamepads == "function"
		) {
			this.keypad.pollGamepads();
		}
		this.step();
		if (
			!(this.irq && this.irq.stopped) &&
			this.audio &&
			typeof this.audio.flushWorkletSamples == "function"
		) {
			this.audio.flushWorkletSamples();
		}
		if (this.seenSave) {
			if (!this.mmu.saveNeedsFlush()) {
				if (this.savedataRetryFrames > 0) {
					--this.savedataRetryFrames;
				}
				if (!this.savedataRetryFrames) {
					this.persistPendingSavedata();
				}
			} else {
				this.mmu.flushSave();
				this.savedataRetryFrames = 0;
			}
		} else if (this.mmu.saveNeedsFlush()) {
			this.seenSave = true;
			this.savedataRetryFrames = 0;
			this.mmu.flushSave();
		}
	}
	runStable() {
		if (this.running) {
			return; // Already running
		}
		var self = this;
		this.paused = false;
		this.running = true;
		this.runGeneration = (this.runGeneration || 0) + 1;
		var runGeneration = this.runGeneration;
		this.nextFrameDeadline = 0;
		var runIsActive = function () {
			return (
				self.running &&
				!self.paused &&
				self.runGeneration === runGeneration
			);
		};
		var timer = 0;
		var frames = 0;
		var runFunc;
		var fpsNow = function () {
			if (window.performance && typeof window.performance.now == "function") {
				return window.performance.now();
			}
			return Date.now();
		};
		var start;
		var rendererHasPendingFrame = function () {
			var renderPath = self.video && self.video.renderPath;
			return !!(
				renderPath &&
				renderPath.worker &&
				!renderPath.workerFailed &&
				renderPath.delay > 0
			);
		};
		var waitForRenderer = function () {
			// Let the worker drain its queued frame before the next emulated
			// frame. This preserves short-lived visual effects instead of
			// silently dropping the frame that contains them.
			if (runIsActive()) {
				self.queue = window.setTimeout(runFunc, 1);
			}
		};
		this.audio.pause(!!(this.irq && this.irq.stopped));

		if (this.reportFPS) {
			start = fpsNow();
			runFunc = function () {
				try {
					if (!runIsActive()) {
						return;
					}
					if (rendererHasPendingFrame()) {
						waitForRenderer();
						return;
					}
					var elapsed = fpsNow() - start;
					if (elapsed > 0 && isFinite(elapsed)) {
						timer += elapsed;
					}
					queueFrame(runFunc);
					start = fpsNow();
					self.advanceFrame();
					++frames;
					if (frames == 60) {
						self.reportFPS(
							timer > 0 && isFinite(timer)
								? (frames * 1000) / timer
								: 0
						);
						frames = 0;
						timer = 0;
					}
				} catch (exception) {
					self.ERROR(exception);
					if (exception.stack) {
						self.logStackTrace(exception.stack.split("\n"));
					}
					throw exception;
				}
			};
		} else {
			runFunc = function () {
				try {
					if (!runIsActive()) {
						return;
					}
					if (rendererHasPendingFrame()) {
						waitForRenderer();
						return;
					}
					queueFrame(runFunc);
					self.advanceFrame();
				} catch (exception) {
					self.ERROR(exception);
					if (exception.stack) {
						self.logStackTrace(exception.stack.split("\n"));
					}
					throw exception;
				}
			};
		}
		queueFrame(runFunc);
	}
	setSavedata(data) {
		var saveData = data;
		var input = Object.prototype.toString.call(data) == "[object ArrayBuffer]"
			? new Uint8Array(data)
			: ArrayBuffer.isView(data)
				? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
				: null;
		if (
			input &&
			this.mmu &&
			!this.mmu.save &&
			this.mmu.cart &&
			this.mmu.cart.autoDetectSaveType &&
			!this.mmu.detectCartridgeSaveTypeFromSize(input.byteLength)
		) {
			throw new Error(
				"Cannot identify the cartridge save type from this .sav file size"
			);
		}
		var rtcMetadata = null;
		var rtc = this.getCartridgeRTC();
		var save = this.mmu && this.mmu.save;
		var rawSize = save
			? save instanceof EEPROMSavedata
				? save.exportSize
				: save.buffer.byteLength
			: 0;
		if (
			!Number.isInteger(rawSize) ||
			rawSize <= 0 ||
			(save && rawSize > save.buffer.byteLength)
		) {
			rawSize = save && save.buffer ? save.buffer.byteLength : 0;
		}
		var trailerOffset = -1;
		if (input && rtc && rawSize > 0 && input.byteLength == rawSize + 16) {
			trailerOffset = rawSize;
		} else if (
			input &&
			rtc &&
			save instanceof EEPROMSavedata &&
			input.byteLength == 0x210 &&
			(save.realSize == 0 || save.realSize == 0x200)
		) {
			trailerOffset = 0x200;
		}
		if (trailerOffset >= 0) {
			rtcMetadata = rtc.decodeBatteryTrailer(
				input.subarray(trailerOffset, trailerOffset + 16)
			);
			// Keep the established small-EEPROM and padding rules in MMU while
			// preventing the optional RTC trailer from being mistaken for ROM data.
			saveData = input.subarray(0, trailerOffset);
		}
		this.mmu.loadSavedata(saveData);
		if (rtcMetadata) {
			rtc.loadBatteryTrailer(input.subarray(trailerOffset, trailerOffset + 16));
		} else if (trailerOffset >= 0 && typeof this.WARN == "function") {
			this.WARN("Ignoring invalid RTC metadata in savedata file");
		}
		// Explicit imports are intentional replacements. Advance the conflict
		// baseline only after the complete file has been validated and applied;
		// a rejected import must keep protecting the existing local save.
		this.saveStorageBaseline = null;
		this.hasSaveStorageBaseline = false;
		this.savedataStoreConflict = false;
		this.clearSavedataRestoreFailure();
	}
	onCartridgeSavedataDetected(saveType) {
		var pending = this.pendingAutoSavedata;
		if (pending) {
			this.pendingAutoSavedata = null;
			try {
				this.setSavedata(pending.data);
				this.saveStorageBaseline = pending.baseline
					? new Uint8Array(pending.baseline)
					: new Uint8Array(pending.data);
				this.hasSaveStorageBaseline = true;
				this.savedataSource = pending.legacy ? "legacy" : "rom";
			} catch (error) {
				this.pendingAutoSavedata = pending;
				this.markSavedataRestoreFailure(
					error,
					this.mmu && this.mmu.cart,
					this.saveRomIdentity,
					pending.legacy
				);
				this.WARN("Could not restore the detected cartridge save: " + error);
			}
		}
		if (typeof this.onSavedataTypeChanged == "function") {
			try {
				this.onSavedataTypeChanged(saveType);
			} catch (error) {
				// A frontend refresh must not interrupt a cartridge bus access.
			}
		}
	}
	getCartridgeRTC() {
		var mmu = this.mmu;
		if (!mmu || !mmu.cart || !mmu.cart.hasGPIO || !mmu.memory) {
			return null;
		}
		var cartView = mmu.memory[mmu.REGION_CART0];
		if (!cartView) {
			return null;
		}
		if (cartView.gpio === undefined && typeof mmu.allocGPIO == "function") {
			cartView.gpio = mmu.allocGPIO(cartView);
		}
		var device = cartView.gpio && cartView.gpio.device;
		var rtc = device && device.stateType == "rtc"
			? device
			: device && device.rtc && device.rtc.stateType == "rtc"
				? device.rtc
				: null;
		return rtc &&
			typeof rtc.getBatteryTrailer == "function" &&
			typeof rtc.decodeBatteryTrailer == "function" &&
			typeof rtc.loadBatteryTrailer == "function"
			? rtc
			: null;
	}
	clearSavedataRestoreFailure() {
		this.savedataRestoreFailure = null;
	}
	markSavedataRestoreFailure(error, cart, identity, legacy, unknownFailure) {
		var message = error && error.message ? error.message : String(error || "");
		var storageUnavailable = /Browser storage .* is unavailable/i.test(message);
		var unknown = !!(
			unknownFailure ||
			(error && error.saveUnknown) ||
			storageUnavailable
		);
		this.savedataRestoreFailure = {
			code: error && error.saveCode !== undefined
				? error.saveCode
				: cart && typeof cart.code == "string"
					? cart.code.replace(/[^a-zA-Z0-9_-]/g, "_")
					: "",
			identity: !unknown && error && error.saveIdentity !== undefined
				? error.saveIdentity
				: !unknown && identity
					? identity
					: null,
			legacy: !unknown && error && error.saveLegacy !== undefined
				? error.saveLegacy === true
				: !unknown && legacy === true,
			unknown: unknown,
			reason: storageUnavailable ? "storage" : unknown ? "unknown" : "unreadable",
			message: message
		};
		return this.savedataRestoreFailure;
	}
	loadSavedataFromFile(saveFile, onFailure) {
		var self = this;
		var targetMMU = this.mmu;
		var targetCart = targetMMU && targetMMU.cart;
		return new Promise(function (resolve) {
			var fail = function (message, error) {
				var failure = error instanceof Error ? error : new Error(message);
				self.WARN(message + (error ? ": " + error : ""));
				if (typeof onFailure == "function") {
					try {
						onFailure(failure);
					} catch (callbackError) {
						self.WARN("Savedata failure callback failed: " + callbackError);
					}
				}
				resolve(false);
			};
			var reader;
			try {
				reader = new FileReader();
			} catch (error) {
				fail("Could not read savedata file", error);
				return;
			}
		reader.onload = function (e) {
			Promise.resolve(self.savedataReady).then(function () {
					if (
						targetMMU &&
						(self.mmu !== targetMMU || self.mmu.cart !== targetCart)
					) {
						fail("Could not load savedata: the cartridge changed while reading");
						return;
					}
					try {
						if (
							targetMMU &&
							targetMMU.cart &&
							targetMMU.cart.autoDetectSaveType &&
							!targetMMU.detectCartridgeSaveTypeFromSize(
								e.target.result.byteLength
							)
						) {
							throw new Error(
								"存档大小无法自动识别卡带类型，请选择 512 B、8 KiB、32 KiB、64 KiB 或 128 KiB 存档。"
							);
						}
						self.setSavedata(e.target.result);
						resolve(true);
					} catch (error) {
						fail("Could not load savedata", error);
					}
				}, function (error) {
					fail("Could not load savedata", error);
				});
			};
			reader.onerror = function () {
				fail("Could not read savedata file");
			};
			reader.onabort = function () {
				fail("Savedata file read was cancelled");
			};
			try {
				reader.readAsArrayBuffer(saveFile);
			} catch (error) {
				fail("Could not read savedata file", error);
			}
		});
	}
	decodeSavedata(string) {
		this.setSavedata(this.decodeBase64(string));
	}
	decodeBase64(string) {
		var length = (string.length * 3) / 4;
		if (string[string.length - 2] == "=") {
			length -= 2;
		} else if (string[string.length - 1] == "=") {
			length -= 1;
		}
		var buffer = new ArrayBuffer(length);
		var view = new Uint8Array(buffer);
		var bits = string.match(/..../g);
		for (var i = 0; i + 2 < length; i += 3) {
			var s = atob(bits.shift());
			view[i] = s.charCodeAt(0);
			view[i + 1] = s.charCodeAt(1);
			view[i + 2] = s.charCodeAt(2);
		}
		if (i < length) {
			var s = atob(bits.shift());
			view[i++] = s.charCodeAt(0);
			if (s.length > 1) {
				view[i++] = s.charCodeAt(1);
			}
		}

		return buffer;
	}
	encodeBase64(view) {
		var data = [];
		var b;
		var wordstring = [];
		var triplet;
		for (var i = 0; i < view.byteLength; ++i) {
			b = view.getUint8(i, true);
			wordstring.push(String.fromCharCode(b));
			while (wordstring.length >= 3) {
				triplet = wordstring.splice(0, 3);
				data.push(btoa(triplet.join("")));
			}
		}
		if (wordstring.length) {
			data.push(btoa(wordstring.join("")));
		}
		return data.join("");
	}
	getSavedataView() {
		var save = this.mmu.save;
		if (!save) {
			return null;
		}
		var size =
			save instanceof EEPROMSavedata
				? save.exportSize
				: save.buffer.byteLength;
		if (!Number.isInteger(size) || size <= 0 || size > save.buffer.byteLength) {
			size = save.buffer.byteLength;
		}
		return new DataView(save.buffer, 0, size);
	}
	getSavedataExportView() {
		var saveView = this.getSavedataView();
		if (!saveView) {
			return null;
		}
		var rtc = this.getCartridgeRTC();
		if (!rtc) {
			return saveView;
		}
		var trailer = rtc.getBatteryTrailer();
		var bytes = new Uint8Array(saveView.byteLength + trailer.byteLength);
		bytes.set(
			new Uint8Array(saveView.buffer, saveView.byteOffset, saveView.byteLength),
			0
		);
		bytes.set(trailer, saveView.byteLength);
		return new DataView(bytes.buffer);
	}
	downloadSavedata() {
		var saveView = this.getSavedataExportView();
		if (!saveView) {
			this.WARN("No save data available");
			return false;
		}
		var cartCode =
			(this.mmu.cart && this.mmu.cart.code) ||
			(this.rom && this.rom.code) ||
			"game";
		var filename = String(cartCode).replace(/[^a-zA-Z0-9_-]/g, "_") + ".sav";
		var urlAPI = window.URL || window.webkitURL;
		var objectURL = null;
		var anchor = null;
		var parent = null;
		var attached = false;
		try {
			var bytes = new Uint8Array(
				saveView.buffer,
				saveView.byteOffset,
				saveView.byteLength
			);
			var blob = new Blob([bytes], { type: "application/octet-stream" });
			var href;
			if (urlAPI && typeof urlAPI.createObjectURL == "function") {
				try {
					objectURL = urlAPI.createObjectURL(blob);
					href = objectURL;
				} catch (error) {
					// Some browser contexts disable object URLs. A data URL still
					// lets the download link work for these small save files.
					href =
						"data:application/octet-stream;base64," +
						this.encodeBase64(saveView);
				}
			} else {
				href =
					"data:application/octet-stream;base64," +
					this.encodeBase64(saveView);
			}

			anchor = document.createElement("a");
			anchor.href = href;
			anchor.download = filename;
			if (anchor.style) {
				anchor.style.display = "none";
			}
			parent = document.body || document.documentElement;
			if (!parent || typeof anchor.click != "function") {
				throw new Error("Browser download links are unavailable");
			}
			parent.appendChild(anchor);
			attached = true;
			anchor.click();
			parent.removeChild(anchor);
			attached = false;
			anchor = null;

			if (objectURL && urlAPI && urlAPI.revokeObjectURL) {
				var savedURL = objectURL;
				var releaseURL = function () {
					urlAPI.revokeObjectURL(savedURL);
				};
				if (window.setTimeout) {
					window.setTimeout(releaseURL, 10000);
				} else {
					setTimeout(releaseURL, 10000);
				}
				objectURL = null;
			}
			return true;
		} catch (error) {
			if (attached && anchor && parent) {
				parent.removeChild(anchor);
			}
			if (objectURL && urlAPI && urlAPI.revokeObjectURL) {
				urlAPI.revokeObjectURL(objectURL);
			}
			this.WARN("Could not download savedata! " + error);
			return false;
		}
	}
	storeSavedata() {
		var sram = this.mmu.save;
		var cart = this.mmu.cart;
		if (!sram || !cart) {
			return false;
		}
		if (this.savedataRestoreFailure) {
			return false;
		}
		try {
			var saveView = this.getSavedataExportView();
			var saveBytes = new Uint8Array(
				new Uint8Array(
					saveView.buffer,
					saveView.byteOffset,
					saveView.byteLength
				)
			);
			var storage = this.savedataStorage;
			var self = this;
			var notifyStored = function (identity) {
				if (typeof self.onSavedataStored == "function") {
					try {
						self.onSavedataStored(cart.code, identity || null);
					} catch (error) {
						// UI refresh failures must not turn a successful save into an error.
					}
				}
			};
			if (storage && typeof storage.writeForRom == "function") {
				if (this.saveRomIdentity) {
					if (this.hasSaveStorageBaseline) {
						storage.writeForRom(
							cart.code,
							this.saveRomIdentity,
							saveBytes,
							this.saveStorageBaseline
						);
					} else {
						storage.writeForRom(cart.code, this.saveRomIdentity, saveBytes);
					}
					this.saveStorageBaseline = new Uint8Array(saveBytes);
					this.hasSaveStorageBaseline = true;
					this.savedataSource = "rom";
					notifyStored(this.saveRomIdentity);
				} else if (this.saveRomIdentityReady) {
					// Do not treat a queued Promise as a completed battery write. The
					// normal game-loading path waits for this identity; if it is still
					// pending, keep the save dirty and retry once the next frame runs.
					return false;
				} else {
					throw new Error("ROM identity is not ready for battery save storage");
				}
			} else if (storage && typeof storage.write == "function") {
				storage.write(cart.code, saveBytes);
				notifyStored(null);
			} else {
				var localStorage = window.localStorage;
				localStorage[this.SYS_ID + "." + cart.code] = this.encodeBase64(
					saveView
				);
				notifyStored(null);
			}
			return true;
		} catch (e) {
			this.savedataStoreConflict = !!(e && e.code === "GBA_SAVE_CONFLICT");
			this.WARN("Could not store savedata! " + e);
			return false;
		}
	}
	retrieveSavedata() {
		var cart = this.mmu && this.mmu.cart;
		this.saveStorageBaseline = null;
		this.hasSaveStorageBaseline = false;
		this.pendingAutoSavedata = null;
		var stateSlots = typeof GameBoyAdvanceStateSlots != "undefined"
			? GameBoyAdvanceStateSlots
			: null;
		if (
			cart &&
			this.savedataStorage &&
			typeof this.savedataStorage.readForRom == "function" &&
			stateSlots &&
			typeof stateSlots.identifyRom == "function"
		) {
			var self = this;
			var targetMMU = this.mmu;
			var identityReady = Promise.resolve().then(function () {
				return stateSlots.identifyRom(cart);
			}).then(
				function (identity) {
					if (self.mmu === targetMMU && targetMMU.cart === cart) {
						self.saveRomIdentity = identity;
					}
					return identity;
				},
				function (error) {
					if (self.mmu === targetMMU && targetMMU.cart === cart) {
						self.markSavedataRestoreFailure(error, cart, null, false, true);
					}
					self.WARN("Could not identify ROM for battery save storage! " + error);
					return null;
				}
			);
			this.saveRomIdentityReady = identityReady;
			return identityReady.then(function (identity) {
				if (!identity || self.mmu !== targetMMU || targetMMU.cart !== cart) {
					return false;
				}
				try {
					var match = self.savedataStorage.readForRom(cart.code, identity);
					if (!match || !match.data) {
						self.saveStorageBaseline = null;
						self.hasSaveStorageBaseline = true;
						return false;
					}
					if (
						!self.mmu.save &&
						cart.autoDetectSaveType &&
						!self.mmu.detectCartridgeSaveTypeFromSize(
							match.data.byteLength
						)
					) {
						self.pendingAutoSavedata = {
							data: new Uint8Array(match.data),
							baseline: new Uint8Array(match.data),
							legacy: match.legacy === true
						};
						self.saveStorageBaseline = new Uint8Array(match.data);
						self.hasSaveStorageBaseline = true;
						self.savedataSource = match.legacy ? "legacy" : "rom";
						return true;
					}
					self.setSavedata(match.data);
					self.saveStorageBaseline = new Uint8Array(match.data);
					self.hasSaveStorageBaseline = true;
					self.savedataSource = match.legacy ? "legacy" : "rom";
					return true;
				} catch (error) {
					self.markSavedataRestoreFailure(error, cart, identity, false);
					self.WARN("Could not retrieve savedata! " + error);
					return false;
				}
			});
		}
		try {
			var data;
			if (
				this.savedataStorage &&
				typeof this.savedataStorage.read == "function"
			) {
				data = this.savedataStorage.read(cart.code);
			} else {
				var storage = window.localStorage;
				data = storage[this.SYS_ID + "." + cart.code];
			}
			if (data) {
				var bytes = typeof data == "string"
					? new Uint8Array(this.decodeBase64(data))
					: ArrayBuffer.isView(data)
						? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
						: new Uint8Array(data);
				if (
					!this.mmu.save &&
					cart.autoDetectSaveType &&
					!this.mmu.detectCartridgeSaveTypeFromSize(bytes.byteLength)
				) {
					this.pendingAutoSavedata = {
						data: new Uint8Array(bytes),
						baseline: new Uint8Array(bytes),
						legacy: true
					};
				} else {
					this.setSavedata(bytes);
				}
				this.savedataSource = "legacy";
				return true;
			}
		} catch (e) {
			this.markSavedataRestoreFailure(e, cart, null, true);
			this.WARN("Could not retrieve savedata! " + e);
		}
		return false;
	}
	freeze(forRestore) {
		return {
			cpu: this.cpu.freeze(),
			mmu: this.mmu.freeze(forRestore),
			irq: this.irq.freeze(forRestore),
			io: this.io.freeze(forRestore),
			sio: this.sio.freeze(),
			audio: this.audio.freeze(),
			video: this.video.freeze(forRestore)
		};
	}
	defrost(frost, validatedMmuState) {
		if (this.mmu && typeof this.mmu.validateStateSnapshot === "function") {
			if (!frost || !frost.mmu) {
				throw new TypeError("Save-state memory data is missing");
			}
			validatedMmuState =
				validatedMmuState || this.mmu.validateStateSnapshot(frost.mmu);
		}
		this.cpu.defrost(frost.cpu);
		this.mmu.defrost(frost.mmu, validatedMmuState);
		this.video.defrost(frost.video);
		this.irq.defrost(frost.irq);
		this.io.defrost(frost.io);
		this.sio.defrost(frost.sio);
		this.audio.defrost(
			frost.audio,
			this.io.registers[this.io.SOUNDBIAS >> 1]
		);
		if (this.irq && this.irq.stopped) {
			this.audio.pause(true);
		} else if (this.running && !this.paused) {
			this.audio.pause(false);
		}
		this.irq.pollNextEvent();
	}
	restoreState(frost) {
		// Reject incompatible cartridge data before CPU, video, or device state is
		// changed. This keeps a failed restore from pairing the previous machine
		// state with a different battery-save timeline.
		var validatedMmuState;
		if (this.mmu && typeof this.mmu.validateStateSnapshot === "function") {
			if (!frost || !frost.mmu) {
				throw new TypeError("Save-state memory data is missing");
			}
			validatedMmuState = this.mmu.validateStateSnapshot(frost.mmu);
		}
		var previous = this.freeze(true);
		try {
			this.defrost(frost, validatedMmuState);
		} catch (error) {
			try {
				this.defrost(previous);
			} catch (rollbackError) {
				if (error && typeof error === "object") {
					try {
						error.rollbackError = rollbackError;
						error.stateRestoreRollbackFailed = true;
					} catch (ignored) {
						// Preserve the original restore error if it cannot be annotated.
					}
				}
			}
			throw error;
		}
		if (validatedMmuState && validatedMmuState.hasSavedataSnapshot) {
			this.clearSavedataRestoreFailure();
		}
		return true;
	}
	log(level, message) {}
	setLogger(logger) {
		this.log = logger;
	}
	logStackTrace(stack) {
		var overflow = stack.length - 32;
		this.ERROR("Stack trace follows:");
		if (overflow > 0) {
			this.log(-1, "> (Too many frames)");
		}
		for (var i = Math.max(overflow, 0); i < stack.length; ++i) {
			this.log(-1, "> " + stack[i]);
		}
	}
	ERROR(error) {
		if (this.logLevel & this.LOG_ERROR) {
			this.log(this.LOG_ERROR, error);
		}
	}
	WARN(warn) {
		if (this.logLevel & this.LOG_WARN) {
			this.log(this.LOG_WARN, warn);
		}
	}
	STUB(func) {
		if (this.logLevel & this.LOG_STUB) {
			this.log(this.LOG_STUB, func);
		}
	}
	INFO(info) {
		if (this.logLevel & this.LOG_INFO) {
			this.log(this.LOG_INFO, info);
		}
	}
	DEBUG(info) {
		if (this.logLevel & this.LOG_DEBUG) {
			this.log(this.LOG_DEBUG, info);
		}
	}
	ASSERT_UNREACHED(err) {
		throw new Error("Should be unreached: " + err);
	}
	ASSERT(test, err) {
		if (!test) {
			throw new Error("Assertion failed: " + err);
		}
	}
}
