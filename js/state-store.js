(function (global) {
	"use strict";

	var DATABASE_NAME = "gbajs2-state-slots";
	var DATABASE_VERSION = 1;
	var STORE_NAME = "states";
	var STATE_FORMAT = "gbajs2-state-slot";
	var STATE_FORMAT_VERSION = 2;
	var romIdentityCache = new WeakMap();
	var LEGACY_ARRAY_PATHS = {
		"cpu.gprs": true,
		"cpu.bankedRegisters": true,
		"cpu.bankedSPSRs": true,
		"irq.dma": true,
		"irq.timers": true,
		"irq.pendingHLEBIOSCalls": true,
		"sio.multiplayer.states": true,
		"audio.fifoA": true,
		"audio.fifoB": true,
		"audio.fifoAInternal": true,
		"audio.fifoBInternal": true,
		"audio.fifoAWriteBuffer": true,
		"audio.fifoBWriteBuffer": true
	};

	function normalizeLegacyStateArrays(value, path) {
		if (!value || typeof value !== "object") {
			return value;
		}
		if (
			!Array.isArray(value) &&
			(
				Object.prototype.hasOwnProperty.call(LEGACY_ARRAY_PATHS, path) ||
				/^cpu\.bankedRegisters\.\d+$/.test(path)
			)
		) {
			var keys = Object.keys(value).filter(function (key) {
				return /^(0|[1-9]\d*)$/.test(key);
			});
			var legacyArray = [];
			for (var i = 0; i < keys.length; ++i) {
				var index = Number(keys[i]);
				legacyArray[index] = normalizeLegacyStateArrays(
					value[keys[i]],
					path + "." + index
				);
			}
			return legacyArray;
		}
		Object.keys(value).forEach(function (key) {
			Object.defineProperty(value, key, {
				configurable: true,
				enumerable: true,
				value: normalizeLegacyStateArrays(
					value[key],
					path ? path + "." + key : key
				),
				writable: true
			});
		});
		return value;
	}

	function makeError(message) {
		return new Error(message);
	}

	function validateSlot(slot) {
		if (!Number.isInteger(slot) || slot < 1 || slot > 9) {
			throw new RangeError("State slot must be a number from 1 to 9");
		}
	}

	function bytesToHex(bytes) {
		var result = "";
		for (var i = 0; i < bytes.length; ++i) {
			result += bytes[i].toString(16).padStart(2, "0");
		}
		return result;
	}

	function fallbackRomDigest(buffer) {
		return new Promise(function (resolve) {
			var bytes = new Uint8Array(buffer);
			var offset = 0;
			var first = 2166136261;
			var second = 0x9e3779b9;
			var schedule = global.setTimeout || setTimeout;

			function hashChunk() {
				var end = Math.min(offset + 0x100000, bytes.length);
				for (; offset < end; ++offset) {
					var byte = bytes[offset];
					first = Math.imul(first ^ byte, 16777619);
					second = Math.imul(second ^ (byte + offset), 2246822519);
				}
				if (offset < bytes.length) {
					schedule(hashChunk, 0);
					return;
				}
				resolve(
					"fnv1a64-" +
					(first >>> 0).toString(16).padStart(8, "0") +
					(second >>> 0).toString(16).padStart(8, "0")
				);
			}

			hashChunk();
		});
	}

	function identifyRom(cart) {
		if (!cart || !cart.memory || typeof cart.memory.byteLength !== "number") {
			return Promise.reject(makeError("No GBA game is loaded"));
		}
		var cached = romIdentityCache.get(cart);
		if (cached) {
			return cached;
		}

		var memory = cart.memory;
		var prefix =
			"gbajs2-v1:" +
			String(cart.code || "unknown").replace(/[^a-zA-Z0-9_-]/g, "_") +
			":" +
			memory.byteLength +
			":";
		var digest;
		try {
			var crypto = global.crypto;
			if (crypto && crypto.subtle && typeof crypto.subtle.digest === "function") {
				digest = crypto.subtle
					.digest("SHA-256", memory)
					.then(function (result) {
						return bytesToHex(new Uint8Array(result));
					})
					.catch(function () {
						return fallbackRomDigest(memory);
					});
			}
		} catch (error) {
			// Fall back in browsers where Web Crypto is unavailable to local files.
		}
		if (!digest) {
			digest = fallbackRomDigest(memory);
		}

		var identity = digest.then(function (value) {
			return prefix + value;
		});
		romIdentityCache.set(cart, identity);
		identity.catch(function () {
			if (romIdentityCache.get(cart) === identity) {
				romIdentityCache.delete(cart);
			}
		});
		return identity;
	}

	function deserialize(serializer, blob) {
		return new Promise(function (resolve, reject) {
			try {
				serializer.deserialize(blob, function (result, error) {
					if (error || !result) {
						reject(error || makeError("State file is empty or invalid"));
						return;
					}
					resolve(result);
				});
			} catch (error) {
				reject(error);
			}
		});
	}

	function restoreGbaState(gba, state) {
		if (typeof gba.restoreState === "function") {
			return gba.restoreState(state);
		}
		var previous = gba.freeze();
		try {
			return gba.defrost(state);
		} catch (error) {
			try {
				gba.defrost(previous);
			} catch (rollbackError) {
				if (error && typeof error === "object") {
					try {
						error.rollbackError = rollbackError;
						error.stateRestoreRollbackFailed = true;
					} catch (ignored) {
						// Keep the original restore failure intact.
					}
				}
			}
			throw error;
		}
	}

	function GameBoyAdvanceStateStore(indexedDB) {
		try {
			this.indexedDB = indexedDB || global.indexedDB;
		} catch (error) {
			this.indexedDB = null;
		}
		this.databasePromise = null;
	}

	GameBoyAdvanceStateStore.prototype.open = function () {
		if (this.databasePromise) {
			return this.databasePromise;
		}
		var self = this;
		var blocked = false;
		var openPromise = new Promise(function (resolve, reject) {
			if (!self.indexedDB || typeof self.indexedDB.open !== "function") {
				reject(makeError("Browser storage for save states is unavailable"));
				return;
			}
			var request;
			try {
				request = self.indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
			} catch (error) {
				reject(error);
				return;
			}
			request.onupgradeneeded = function (event) {
				var database = event.target.result;
				if (!database.objectStoreNames.contains(STORE_NAME)) {
					database.createObjectStore(STORE_NAME, { keyPath: "key" });
				}
			};
			request.onsuccess = function () {
				var database = request.result;
				if (blocked) {
					if (database && typeof database.close === "function") {
						try {
							database.close();
						} catch (error) {
							// The open was already rejected; do not leak an event-handler error.
						}
					}
					return;
				}
				try {
					database.onversionchange = function () {
						if (typeof database.close === "function") {
							try {
								database.close();
							} catch (error) {
								// Still release the cached connection after a failed close.
							}
						}
						if (self.databasePromise === openPromise) {
							self.databasePromise = null;
						}
					};
				} catch (error) {
					// Some browser shims expose a read-only connection object.
				}
				resolve(database);
			};
			request.onerror = function () {
				reject(request.error || makeError("Could not open save-state storage"));
			};
			request.onblocked = function () {
				blocked = true;
				reject(makeError("Save-state storage upgrade is blocked by another tab"));
			};
		});
		this.databasePromise = openPromise;
		openPromise.catch(function () {
			self.databasePromise = null;
		});
		return openPromise;
	};

	GameBoyAdvanceStateStore.prototype.request = function (mode, method, value) {
		return this.open().then(function (database) {
			return new Promise(function (resolve, reject) {
				var transaction;
				var result;
				try {
					transaction = database.transaction(STORE_NAME, mode);
					var objectStore = transaction.objectStore(STORE_NAME);
					var request = objectStore[method](value);
					request.onsuccess = function () {
						result = request.result;
					};
					request.onerror = function () {
						reject(request.error || makeError("Save-state database request failed"));
					};
					transaction.oncomplete = function () {
						resolve(result);
					};
					transaction.onerror = function () {
						reject(transaction.error || makeError("Save-state transaction failed"));
					};
					transaction.onabort = function () {
						reject(transaction.error || makeError("Save-state transaction was cancelled"));
					};
				} catch (error) {
					reject(error);
				}
			});
		});
	};

	GameBoyAdvanceStateStore.prototype.get = function (key) {
		return this.request("readonly", "get", key);
	};

	GameBoyAdvanceStateStore.prototype.put = function (record) {
		return this.request("readwrite", "put", record);
	};

	GameBoyAdvanceStateStore.prototype.delete = function (key) {
		return this.request("readwrite", "delete", key);
	};

	function GameBoyAdvanceStateSlots(gba, serializer, store, execution) {
		this.gba = gba;
		this.serializer = serializer;
		this.store = store || new GameBoyAdvanceStateStore();
		this.execution = execution || null;
	}

	GameBoyAdvanceStateSlots.identifyRom = identifyRom;
	GameBoyAdvanceStateSlots.prototype.currentCart = function () {
		return this.gba && this.gba.mmu && this.gba.mmu.cart;
	};

	GameBoyAdvanceStateSlots.prototype.isRunning = function () {
		if (this.execution && typeof this.execution.isRunning === "function") {
			return !!this.execution.isRunning();
		}
		return !!(this.gba.running && !this.gba.paused);
	};

	GameBoyAdvanceStateSlots.prototype.pause = function () {
		if (this.execution && typeof this.execution.pause === "function") {
			return this.execution.pause();
		}
		return this.gba.pause();
	};

	GameBoyAdvanceStateSlots.prototype.resume = function () {
		if (this.execution && typeof this.execution.resume === "function") {
			this.execution.resume();
		} else {
			this.gba.runStable();
		}
	};

	GameBoyAdvanceStateSlots.prototype.key = function (gameId, slot) {
		validateSlot(slot);
		return gameId + "::" + slot;
	};

	GameBoyAdvanceStateSlots.prototype.get = function (slot) {
		validateSlot(slot);
		var cart = this.currentCart();
		var store = this.store;
		return identifyRom(cart).then(function (gameId) {
			return store.get(gameId + "::" + slot);
		});
	};

	GameBoyAdvanceStateSlots.prototype.save = function (slot) {
		validateSlot(slot);
		var cart = this.currentCart();
		if (!cart) {
			return Promise.reject(makeError("No GBA game is loaded"));
		}
		var wasRunning = this.isRunning();
		this.pause();
		var stateBlob;
		try {
			stateBlob = this.serializer.serialize(this.gba.freeze());
		} catch (error) {
			if (wasRunning && this.currentCart() === cart) {
				this.resume();
			}
			return Promise.reject(error);
		}
		if (wasRunning && this.currentCart() === cart) {
			this.resume();
		}

		var self = this;
		return identifyRom(cart).then(function (gameId) {
			var record = {
				key: self.key(gameId, slot),
				gameId: gameId,
				romTitle: cart.title || "GBA 游戏",
				slot: slot,
				savedAt: Date.now(),
				stateBlob: stateBlob
			};
			return self.store.put(record).then(function () {
				return record;
			});
		});
	};

	GameBoyAdvanceStateSlots.prototype.load = function (slot) {
		validateSlot(slot);
		var cart = this.currentCart();
		if (!cart) {
			return Promise.reject(makeError("No GBA game is loaded"));
		}
		var wasRunning = this.isRunning();
		if (this.pause() === false) {
			if (wasRunning && this.currentCart() === cart) {
				this.resume();
			}
			return Promise.reject(
				makeError("The current battery save could not be written; state was not restored")
			);
		}
		var self = this;
		var restoreStarted = false;
		return identifyRom(cart)
			.then(function (gameId) {
				return self.store.get(self.key(gameId, slot));
			})
			.then(function (record) {
				if (!record) {
					throw makeError("This save-state slot is empty");
				}
				if (self.currentCart() !== cart) {
					throw makeError("The loaded game changed before the state could be restored");
				}
				return deserialize(self.serializer, record.stateBlob).then(function (state) {
					return {
						record: record,
						state: normalizeLegacyStateArrays(state, "")
					};
				});
			})
			.then(function (loaded) {
				if (self.currentCart() !== cart) {
					throw makeError("The loaded game changed before the state could be restored");
				}
				if (self.pause() === false) {
					throw makeError(
						"The current battery save could not be written; state was not restored"
					);
				}
				restoreGbaState(self.gba, loaded.state);
				restoreStarted = true;
				return loaded.record;
			})
			.then(
				function (record) {
					if (wasRunning && self.currentCart() === cart) {
						self.resume();
					}
					return record;
				},
				function (error) {
					if (
						!restoreStarted &&
						!(error && error.stateRestoreRollbackFailed) &&
						wasRunning &&
						self.currentCart() === cart
					) {
						self.resume();
					}
					throw error;
				}
			);
	};

	GameBoyAdvanceStateSlots.prototype.remove = function (slot) {
		validateSlot(slot);
		var store = this.store;
		return identifyRom(this.currentCart()).then(function (gameId) {
			return store.delete(gameId + "::" + slot);
		});
	};

	GameBoyAdvanceStateSlots.prototype.export = function (slot) {
		var self = this;
		return this.get(slot).then(function (record) {
			if (!record) {
				throw makeError("This save-state slot is empty");
			}
			var nestedState = self.serializer.prefix(record.stateBlob);
			return self.serializer.serialize({
				format: STATE_FORMAT,
				version: STATE_FORMAT_VERSION,
				gameId: record.gameId,
				romTitle: record.romTitle,
				slot: record.slot,
				savedAt: record.savedAt,
				state: nestedState
			});
		});
	};

	GameBoyAdvanceStateSlots.prototype.exportCurrent = function (slot) {
		validateSlot(slot);
		var cart = this.currentCart();
		if (!cart) {
			return Promise.reject(makeError("No GBA game is loaded"));
		}
		var wasRunning = this.isRunning();
		this.pause();
		var stateBlob;
		try {
			stateBlob = this.serializer.serialize(this.gba.freeze());
		} catch (error) {
			if (wasRunning && this.currentCart() === cart) {
				this.resume();
			}
			return Promise.reject(error);
		}
		if (wasRunning && this.currentCart() === cart) {
			this.resume();
		}
		var serializer = this.serializer;
		return identifyRom(cart).then(function (gameId) {
			var nestedState = serializer.prefix(stateBlob);
			return serializer.serialize({
				format: STATE_FORMAT,
				version: STATE_FORMAT_VERSION,
				gameId: gameId,
				romTitle: cart.title || "GBA 游戏",
				slot: slot,
				savedAt: Date.now(),
				state: nestedState
			});
		});
	};

	GameBoyAdvanceStateSlots.prototype.import = function (file, slot) {
		validateSlot(slot);
		var cart = this.currentCart();
		if (!cart) {
			return Promise.reject(makeError("No GBA game is loaded"));
		}
		var maxStateFileBytes = this.serializer && this.serializer.MAX_STATE_FILE_BYTES;
		if (
			file &&
			typeof file.size === "number" &&
			typeof maxStateFileBytes === "number" &&
			file.size > maxStateFileBytes
		) {
			return Promise.reject(
				new RangeError("Save-state file exceeds the 16 MiB safety limit")
			);
		}
		var wasRunning = this.isRunning();
		if (this.pause() === false) {
			if (wasRunning && this.currentCart() === cart) {
				this.resume();
			}
			return Promise.reject(
				makeError("The current battery save could not be written; state was not restored")
			);
		}
		var self = this;
		var restoreStarted = false;
		return identifyRom(cart)
			.then(function (gameId) {
				return deserialize(self.serializer, file).then(function (payload) {
					if (
						payload.format !== STATE_FORMAT ||
						(payload.version !== 1 &&
							payload.version !== STATE_FORMAT_VERSION) ||
						payload.gameId !== gameId ||
						!payload.state
					) {
						throw makeError("This state file belongs to a different game or version");
					}
					var stateBlob = new Blob([payload.state], {
						type: self.serializer.TYPE
					});
					return deserialize(self.serializer, stateBlob).then(function (state) {
						return {
							gameId: gameId,
							state: normalizeLegacyStateArrays(state, ""),
							romTitle: cart.title || payload.romTitle || "GBA 游戏",
							savedAt: Date.now()
						};
					});
				});
			})
			.then(function (loaded) {
				if (self.currentCart() !== cart) {
					throw makeError("The loaded game changed before the state could be restored");
				}
				if (self.pause() === false) {
					throw makeError(
						"The current battery save could not be written; state was not restored"
					);
				}
				var stateBlob = self.serializer.serialize(loaded.state);
				restoreGbaState(self.gba, loaded.state);
				restoreStarted = true;
				var record = {
					key: self.key(loaded.gameId, slot),
					gameId: loaded.gameId,
					romTitle: loaded.romTitle,
					slot: slot,
					savedAt: loaded.savedAt,
					stateBlob: stateBlob
				};
				return self.store.put(record).then(
					function () {
						record.persisted = true;
						return record;
					},
					function () {
						record.persisted = false;
						return record;
					}
				);
			})
			.then(
				function (record) {
					if (wasRunning && self.currentCart() === cart) {
						self.resume();
					}
					return record;
				},
				function (error) {
					if (
						!restoreStarted &&
						!(error && error.stateRestoreRollbackFailed) &&
						wasRunning &&
						self.currentCart() === cart
					) {
						self.resume();
					}
					throw error;
				}
			);
	};

	global.GameBoyAdvanceStateStore = GameBoyAdvanceStateStore;
	global.GameBoyAdvanceStateSlots = GameBoyAdvanceStateSlots;
})(typeof window !== "undefined" ? window : globalThis);
