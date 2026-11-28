(function (global) {
	"use strict";

	var BASE64_PATTERN =
		/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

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
		var data = this.read(code, identity);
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
		data = this.read(code);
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

	GameBoyAdvanceSaveStore.prototype.writeForRom = function (code, identity, input) {
		return this.write(code, input, identity);
	};

	GameBoyAdvanceSaveStore.prototype.removeForRom = function (code, identity) {
		return this.remove(code, identity);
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
