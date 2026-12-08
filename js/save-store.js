(function (global) {
	"use strict";

	var BASE64_PATTERN =
		/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
	var BACKUP_FORMAT = "gbajs2-battery-save-backup";
	var BACKUP_VERSION = 1;
	var MAX_BACKUP_BYTES = 32 * 1024 * 1024;
	var MAX_BACKUP_ENTRIES = 500;
	var MAX_SAVE_BYTES = 0x40000;

	function encodeBase64(bytes, encode) {
		var binary = "";
		for (var offset = 0; offset < bytes.length; offset += 8192) {
			var end = Math.min(offset + 8192, bytes.length);
			binary += String.fromCharCode.apply(null, bytes.subarray(offset, end));
		}
		return encode(binary);
	}

	function decodeBase64(encoded, decode) {
		if (
			typeof encoded !== "string" ||
			!encoded.length ||
			encoded.length % 4 !== 0 ||
			!BASE64_PATTERN.test(encoded)
		) {
			throw new TypeError("Backup contains invalid save data");
		}
		var binary;
		try {
			binary = decode(encoded);
		} catch (error) {
			throw new TypeError("Backup contains invalid save data");
		}
		var bytes = new Uint8Array(binary.length);
		for (var i = 0; i < binary.length; ++i) {
			bytes[i] = binary.charCodeAt(i);
		}
		if (encodeBase64(bytes, function (value) {
			return global.btoa(value);
		}) !== encoded) {
			throw new TypeError("Backup save data is not canonical Base64");
		}
		return bytes;
	}

	function crc32(bytes) {
		var crc = 0xffffffff;
		for (var i = 0; i < bytes.length; ++i) {
			crc ^= bytes[i];
			for (var bit = 0; bit < 8; ++bit) {
				crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
			}
		}
		return (crc ^ 0xffffffff) >>> 0;
	}

	function validateCode(code) {
		if (
			typeof code !== "string" ||
			code.length > 32
		) {
			throw new TypeError("Invalid game save code");
		}
	}

	function storageCode(code) {
		return (code || "unknown").replace(/[^a-zA-Z0-9_-]/g, "_");
	}

	function validateIdentity(code, identity) {
		if (typeof identity !== "string") {
			throw new TypeError("Invalid ROM save identity");
		}
		var match = identity.match(
			/^gbajs2-v1:([a-zA-Z0-9_-]{1,32}):([0-9]+):(?:[a-f0-9]{64}|fnv1a64-[a-f0-9]{16})$/
		);
		if (!match || match[1] !== storageCode(code)) {
			throw new TypeError("ROM save identity does not match game code");
		}
		return identity;
	}

	function readValue(storage, key) {
		return typeof storage.getItem === "function"
			? storage.getItem(key)
			: storage[key];
	}

	function equalBytes(left, right) {
		if (left === null || right === null) {
			return left === right;
		}
		var leftBytes = left instanceof ArrayBuffer
			? new Uint8Array(left)
			: ArrayBuffer.isView(left)
				? new Uint8Array(left.buffer, left.byteOffset, left.byteLength)
				: null;
		var rightBytes = right instanceof ArrayBuffer
			? new Uint8Array(right)
			: ArrayBuffer.isView(right)
				? new Uint8Array(right.buffer, right.byteOffset, right.byteLength)
				: null;
		if (
			!leftBytes ||
			!rightBytes ||
			leftBytes.byteLength !== rightBytes.byteLength
		) {
			return false;
		}
		for (var i = 0; i < leftBytes.byteLength; ++i) {
			if (leftBytes[i] !== rightBytes[i]) {
				return false;
			}
		}
		return true;
	}

	function GameBoyAdvanceSaveStore(storage, namespace) {
		this.storage = storage || null;
		this.namespace = namespace || "com.endrift.gbajs";
	}

	GameBoyAdvanceSaveStore.prototype.getStorage = function () {
		if (this.storage) {
			return this.storage;
		}
		try {
			if (global.localStorage) {
				return global.localStorage;
			}
		} catch (error) {
			throw new Error("Browser storage for battery saves is unavailable");
		}
		throw new Error("Browser storage for battery saves is unavailable");
	};

	GameBoyAdvanceSaveStore.prototype.key = function (code) {
		validateCode(code);
		return this.namespace + "." + code;
	};

	GameBoyAdvanceSaveStore.prototype.romKey = function (code, identity) {
		validateCode(code);
		validateIdentity(code, identity);
		return this.namespace + ".@rom@" + identity;
	};

	GameBoyAdvanceSaveStore.prototype.readForRom = function (code, identity) {
		validateCode(code);
		this.romKey(code, identity);
		var data;
		try {
			data = this.read(code, identity);
		} catch (error) {
			if (error && typeof error === "object") {
				error.saveCode = storageCode(code);
				error.saveIdentity = identity;
				error.saveLegacy = false;
			}
			throw error;
		}
		if (data) {
			return { data: data, legacy: false };
		}

		// A legacy code-only save cannot be assigned safely once a save for a
		// specific ROM revision exists. Keep it available for export, but avoid
		// loading one revision's old shared save into another revision.
		var entries = this.list();
		for (var i = 0; i < entries.length; ++i) {
			if (entries[i].code === storageCode(code) && entries[i].identity) {
				return null;
			}
		}
		try {
			data = this.read(code);
		} catch (error) {
			if (error && typeof error === "object") {
				error.saveCode = storageCode(code);
				error.saveIdentity = null;
				error.saveLegacy = true;
			}
			throw error;
		}
		if (!data) {
			return null;
		}
		try {
			// Claim an ambiguous legacy save for the first exact ROM that opens
			// it. Keep the old key as a recoverable backup for manual export.
			this.write(code, data, identity);
			return { data: data, legacy: false };
		} catch (error) {
			// Storage may be read-only or full; the old save is still usable.
			return { data: data, legacy: true };
		}
	};

	GameBoyAdvanceSaveStore.prototype.writeForRom = function (
		code,
		identity,
		input,
		expectedBytes
	) {
		if (arguments.length > 3) {
			var current = this.read(code, identity);
			if (!equalBytes(current, expectedBytes)) {
				var conflict = new Error(
					"Battery save changed in another tab; refusing to overwrite it"
				);
				conflict.code = "GBA_SAVE_CONFLICT";
				throw conflict;
			}
		}
		return this.write(code, input, identity);
	};

	GameBoyAdvanceSaveStore.prototype.removeForRom = function (code, identity) {
		return this.remove(code, identity);
	};

	GameBoyAdvanceSaveStore.prototype.exportBackup = function () {
		var entries = this.list();
		if (entries.length > MAX_BACKUP_ENTRIES) {
			throw new RangeError("Too many saves for one backup file");
		}
		var encode = global.btoa;
		if (typeof encode !== "function") {
			throw new Error("This browser cannot encode save backups");
		}
		var saves = [];
		for (var i = 0; i < entries.length; ++i) {
			var entry = entries[i];
			if (!entry.valid) {
				throw new Error("Cannot back up damaged save " + entry.code);
			}
			var bytes = entry.identity
				? this.read(entry.code, entry.identity)
				: this.read(entry.code);
			if (!bytes || !bytes.length || bytes.length > MAX_SAVE_BYTES) {
				throw new RangeError("Save size is outside the backup limit");
			}
			saves.push({
				code: entry.code,
				identity: entry.identity,
				byteLength: bytes.length,
				crc32: crc32(bytes),
				data: encodeBase64(bytes, encode)
			});
		}
		var backup = JSON.stringify({
			format: BACKUP_FORMAT,
			version: BACKUP_VERSION,
			exportedAt: new Date().toISOString(),
			saves: saves
		});
		if (backup.length > MAX_BACKUP_BYTES) {
			throw new RangeError("Backup is larger than 32 MiB");
		}
		return backup;
	};

	GameBoyAdvanceSaveStore.prototype.decodeBackup = function (input) {
		var backup = input;
		if (typeof input === "string") {
			if (input.length > MAX_BACKUP_BYTES) {
				throw new RangeError("Backup is larger than 32 MiB");
			}
			try {
				backup = JSON.parse(input);
			} catch (error) {
				throw new TypeError("Backup file is not valid JSON");
			}
		}
		if (
			!backup ||
			typeof backup !== "object" ||
			Array.isArray(backup) ||
			backup.format !== BACKUP_FORMAT ||
			backup.version !== BACKUP_VERSION ||
			!Array.isArray(backup.saves) ||
			backup.saves.length > MAX_BACKUP_ENTRIES
		) {
			throw new TypeError("Unsupported or invalid battery save backup");
		}
		var decode = global.atob;
		var encode = global.btoa;
		if (typeof decode !== "function" || typeof encode !== "function") {
			throw new Error("This browser cannot read save backups");
		}
		var seen = new Set();
		var decoded = [];
		var totalBytes = 0;
		for (var i = 0; i < backup.saves.length; ++i) {
			var entry = backup.saves[i];
			if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
				throw new TypeError("Backup contains an invalid save entry");
			}
			validateCode(entry.code);
			var key = entry.identity === null || entry.identity === undefined
				? this.key(entry.code)
				: this.romKey(entry.code, entry.identity);
			if (seen.has(key)) {
				throw new TypeError("Backup contains duplicate save entries");
			}
			seen.add(key);
			if (
				!Number.isSafeInteger(entry.byteLength) ||
				entry.byteLength < 1 ||
				entry.byteLength > MAX_SAVE_BYTES ||
				!Number.isInteger(entry.crc32) ||
				entry.crc32 < 0 ||
				entry.crc32 > 0xffffffff
			) {
				throw new TypeError("Backup contains invalid save metadata");
			}
			var expectedEncodedLength = Math.ceil(entry.byteLength / 3) * 4;
			if (
				typeof entry.data !== "string" ||
				entry.data.length !== expectedEncodedLength
			) {
				throw new TypeError("Backup contains invalid save data length");
			}
			totalBytes += entry.byteLength;
			if (totalBytes > MAX_BACKUP_BYTES) {
				throw new RangeError("Backup contains too much save data");
			}
			var bytes = decodeBase64(entry.data, decode);
			if (bytes.length !== entry.byteLength || crc32(bytes) !== entry.crc32) {
				throw new Error("Backup save failed its size or checksum check");
			}
			decoded.push({
				key: key,
				code: entry.code,
				identity: entry.identity || null,
				bytes: bytes,
				encoded: entry.data
			});
		}
		return decoded;
	};

	GameBoyAdvanceSaveStore.prototype.restoreBackup = function (input, options) {
		options = options || {};
		if (options.overwrite !== undefined && typeof options.overwrite !== "boolean") {
			throw new TypeError("Backup overwrite option must be a boolean");
		}
		var decoded = this.decodeBackup(input);
		var storage = this.getStorage();
		var overwrite = options.overwrite === true;
		var changed = [];
		var result = { restored: 0, unchanged: 0, skipped: 0 };
		try {
			for (var i = 0; i < decoded.length; ++i) {
				var entry = decoded[i];
				var existing = readValue(storage, entry.key);
				if (existing === entry.encoded) {
					++result.unchanged;
					continue;
				}
				if (existing !== null && existing !== undefined && !overwrite) {
					++result.skipped;
					continue;
				}
				changed.push({ key: entry.key, previous: existing });
				if (typeof storage.setItem === "function") {
					storage.setItem(entry.key, entry.encoded);
				} else {
					storage[entry.key] = entry.encoded;
				}
				++result.restored;
			}
		} catch (error) {
			for (var rollbackIndex = changed.length - 1; rollbackIndex >= 0; --rollbackIndex) {
				var item = changed[rollbackIndex];
				try {
					if (item.previous === null || item.previous === undefined) {
						if (typeof storage.removeItem === "function") {
							storage.removeItem(item.key);
						} else {
						delete storage[item.key];
						}
					} else if (typeof storage.setItem === "function") {
						storage.setItem(item.key, item.previous);
					} else {
						storage[item.key] = item.previous;
					}
				} catch (rollbackError) {
					error.rollbackFailed = true;
				}
			}
			throw error;
		}
		return result;
	};

	GameBoyAdvanceSaveStore.prototype.list = function () {
		var storage = this.getStorage();
		var prefix = this.namespace + ".";
		var keys = [];
		if (typeof storage.key === "function" && Number.isInteger(storage.length)) {
			for (var i = 0; i < storage.length; ++i) {
				var key = storage.key(i);
				if (typeof key === "string") {
					keys.push(key);
				}
			}
		} else {
			keys = Object.keys(storage);
		}

		var entries = [];
		for (var j = 0; j < keys.length; ++j) {
			var storageKey = keys[j];
			if (storageKey.slice(0, prefix.length) !== prefix) {
				continue;
			}
			var suffix = storageKey.slice(prefix.length);
			var identity = null;
			var code;
			if (suffix.slice(0, 5) === "@rom@") {
				identity = suffix.slice(5);
				var identityMatch = identity.match(
					/^gbajs2-v1:([a-zA-Z0-9_-]{1,32}):([0-9]+):(?:[a-f0-9]{64}|fnv1a64-[a-f0-9]{16})$/
				);
				if (!identityMatch) {
					continue;
				}
				code = identityMatch[1];
			} else {
				code = suffix;
			}
			try {
				validateCode(code);
			} catch (error) {
				continue;
			}
			var encoded = readValue(storage, storageKey);
			if (typeof encoded !== "string") {
				continue;
			}
			var valid =
				encoded.length > 0 &&
				encoded.length % 4 === 0 &&
				BASE64_PATTERN.test(encoded);
			var padding = encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0;
			entries.push({
				code: code,
				identity: identity,
				legacy: !identity,
				byteLength: valid ? (encoded.length / 4) * 3 - padding : 0,
				valid: valid
			});
		}
		entries.sort(function (left, right) {
			var byCode = left.code.localeCompare(right.code);
			if (byCode) {
				return byCode;
			}
			return String(left.identity || "").localeCompare(String(right.identity || ""));
		});
		return entries;
	};

	GameBoyAdvanceSaveStore.prototype.read = function (code, identity) {
		var storage = this.getStorage();
		var key = arguments.length > 1 ? this.romKey(code, identity) : this.key(code);
		var encoded = readValue(storage, key);
		if (typeof encoded !== "string") {
			return null;
		}
		if (
			!encoded.length ||
			encoded.length % 4 !== 0 ||
			!BASE64_PATTERN.test(encoded)
		) {
			throw new Error("Stored battery save is damaged");
		}
		var decode = global.atob;
		if (typeof decode !== "function") {
			throw new Error("This browser cannot decode the stored save");
		}
		var binary = decode(encoded);
		var bytes = new Uint8Array(binary.length);
		for (var i = 0; i < binary.length; ++i) {
			bytes[i] = binary.charCodeAt(i);
		}
		return bytes;
	};

	GameBoyAdvanceSaveStore.prototype.write = function (code, input, identity) {
		var storage = this.getStorage();
		var bytes;
		if (input instanceof ArrayBuffer) {
			bytes = new Uint8Array(input);
		} else if (ArrayBuffer.isView(input)) {
			bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
		} else {
			throw new TypeError("Battery save data must be a byte buffer");
		}
		var encode = global.btoa;
		if (typeof encode !== "function") {
			throw new Error("This browser cannot encode the stored save");
		}
		var binary = "";
		for (var offset = 0; offset < bytes.length; offset += 8192) {
			var end = Math.min(offset + 8192, bytes.length);
			binary += String.fromCharCode.apply(null, bytes.subarray(offset, end));
		}
		var key = arguments.length > 2 ? this.romKey(code, identity) : this.key(code);
		var encoded = encode(binary);
		if (typeof storage.setItem === "function") {
			storage.setItem(key, encoded);
		} else {
			storage[key] = encoded;
		}
	};

	GameBoyAdvanceSaveStore.prototype.remove = function (code, identity) {
		var storage = this.getStorage();
		var key = arguments.length > 1 ? this.romKey(code, identity) : this.key(code);
		if (typeof storage.removeItem === "function") {
			storage.removeItem(key);
		} else {
			delete storage[key];
		}
	};

	global.GameBoyAdvanceSaveStore = GameBoyAdvanceSaveStore;
})(globalThis);
