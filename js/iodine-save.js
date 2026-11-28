(function (global) {
	"use strict";

	var MAGIC = "EMULATOR_DATA";
	var CONSOLE_ID = "GameBoyAdvance";
	var MAX_PACKAGE_BYTES = 16 * 1024 * 1024;
	var MAX_SAVE_BYTES = 2 * 1024 * 1024;
	var BASE64_PATTERN =
		/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

	function asBytes(input) {
		if (input instanceof ArrayBuffer) {
			return new Uint8Array(input);
		}
		if (ArrayBuffer.isView(input)) {
			return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
		}
		throw new TypeError("IodineGBA package must be a byte buffer");
	}

	function readAscii(bytes, start, length, label) {
		var value = "";
		for (var i = 0; i < length; ++i) {
			var code = bytes[start + i];
			if (code < 0x20 || code > 0x7e) {
				throw new Error("Invalid " + label + " in IodineGBA package");
			}
			value += String.fromCharCode(code);
		}
		return value;
	}

	function readByteString(bytes, start, length) {
		var value = "";
		for (var i = 0; i < length; ++i) {
			value += String.fromCharCode(bytes[start + i]);
		}
		return value;
	}

	function decodeBase64(value, id) {
		if (
			typeof value !== "string" ||
			value.length % 4 !== 0 ||
			value.length > Math.ceil(MAX_SAVE_BYTES / 3) * 4 ||
			!BASE64_PATTERN.test(value)
		) {
			throw new Error("Invalid Base64 data for " + id);
		}
		var decode = global.atob;
		if (typeof decode !== "function") {
			throw new Error("This browser cannot decode the IodineGBA package");
		}
		var binary;
		try {
			binary = decode(value);
		} catch (error) {
			throw new Error("Invalid Base64 data for " + id);
		}
		if (binary.length > MAX_SAVE_BYTES) {
			throw new Error("Save data is too large: " + id);
		}
		var result = new Uint8Array(binary.length);
		for (var i = 0; i < binary.length; ++i) {
			result[i] = binary.charCodeAt(i);
		}
		return result;
	}

	function encodeBase64(bytes) {
		var encode = global.btoa;
		if (typeof encode !== "function") {
			throw new Error("This browser cannot encode the IodineGBA package");
		}
		var binary = "";
		for (var offset = 0; offset < bytes.length; offset += 8192) {
			var end = Math.min(offset + 8192, bytes.length);
			binary += String.fromCharCode.apply(null, bytes.subarray(offset, end));
		}
		return encode(binary);
	}

	function serialize(entries) {
		if (!Array.isArray(entries) || !entries.length) {
			throw new TypeError("At least one IodineGBA save entry is required");
		}
		var blobs = [];
		var ids = Object.create(null);
		var totalLength = MAGIC.length + 4 + 1 + CONSOLE_ID.length;
		for (var i = 0; i < entries.length; ++i) {
			var entry = entries[i];
			if (!entry || typeof entry.id !== "string" || !entry.id.length || entry.id.length > 255) {
				throw new TypeError("Invalid IodineGBA blob ID");
			}
			if (ids[entry.id]) {
				throw new Error("Duplicate IodineGBA blob ID: " + entry.id);
			}
			ids[entry.id] = true;
			var idBytes = new Uint8Array(entry.id.length);
			for (var j = 0; j < entry.id.length; ++j) {
				var code = entry.id.charCodeAt(j);
				if (code > 0xff) {
					throw new TypeError("IodineGBA blob IDs must contain single-byte characters");
				}
				idBytes[j] = code;
			}
			var data = asBytes(entry.data);
			if (data.length > MAX_SAVE_BYTES) {
				throw new Error("Save data is too large: " + entry.id);
			}
			var encoded = encodeBase64(data);
			totalLength += 1 + idBytes.length + 4 + encoded.length;
			blobs.push({ id: idBytes, encoded: encoded });
		}
		if (totalLength > MAX_PACKAGE_BYTES || totalLength > 0xffffffff) {
			throw new Error("IodineGBA package is too large");
		}

		var output = new Uint8Array(totalLength);
		var view = new DataView(output.buffer);
		var offset = 0;
		for (var m = 0; m < MAGIC.length; ++m) {
			output[offset++] = MAGIC.charCodeAt(m);
		}
		view.setUint32(offset, totalLength, true);
		offset += 4;
		output[offset++] = CONSOLE_ID.length;
		for (var n = 0; n < CONSOLE_ID.length; ++n) {
			output[offset++] = CONSOLE_ID.charCodeAt(n);
		}
		for (var b = 0; b < blobs.length; ++b) {
			var blob = blobs[b];
			output[offset++] = blob.id.length;
			output.set(blob.id, offset);
			offset += blob.id.length;
			view.setUint32(offset, blob.encoded.length, true);
			offset += 4;
			for (var c = 0; c < blob.encoded.length; ++c) {
				output[offset++] = blob.encoded.charCodeAt(c);
			}
		}
		return output;
	}

	function parse(input) {
		var bytes = asBytes(input);
		if (bytes.length > MAX_PACKAGE_BYTES) {
			throw new Error("IodineGBA package is too large");
		}
		if (bytes.length < 18) {
			throw new Error("IodineGBA package is incomplete");
		}
		if (readAscii(bytes, 0, MAGIC.length, "package header") !== MAGIC) {
			throw new Error("This is not an IodineGBA save package");
		}

		var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
		var declaredLength = view.getUint32(13, true);
		if (declaredLength !== bytes.length) {
			throw new Error("IodineGBA package length does not match its header");
		}
		var consoleLength = bytes[17];
		var offset = 18;
		if (offset + consoleLength > declaredLength) {
			throw new Error("IodineGBA package console header is incomplete");
		}
		var consoleID = readAscii(bytes, offset, consoleLength, "console ID");
		offset += consoleLength;
		if (consoleID !== CONSOLE_ID) {
			throw new Error("This IodineGBA package is not for Game Boy Advance");
		}

		var blobs = [];
		var ids = Object.create(null);
		while (offset < declaredLength) {
			if (offset + 1 > declaredLength) {
				throw new Error("IodineGBA package contains an incomplete blob ID");
			}
			var idLength = bytes[offset++];
			if (!idLength || offset + idLength + 4 > declaredLength) {
				throw new Error("IodineGBA package contains an incomplete blob");
			}
			// IodineGBA builds save IDs from raw cartridge-header bytes. Those
			// names are byte strings and may contain values outside printable ASCII.
			var id = readByteString(bytes, offset, idLength);
			offset += idLength;
			if (ids[id]) {
				throw new Error("IodineGBA package contains a duplicate blob: " + id);
			}
			ids[id] = true;
			var dataLength = view.getUint32(offset, true);
			offset += 4;
			if (dataLength > declaredLength - offset) {
				throw new Error("IodineGBA package contains a truncated blob: " + id);
			}
			var encoded = readAscii(bytes, offset, dataLength, "blob data");
			offset += dataLength;
			blobs.push({ id: id, data: decodeBase64(encoded, id) });
		}

		return { consoleID: consoleID, blobs: blobs };
	}

	function isBatterySaveId(id) {
		return typeof id === "string" &&
			id.slice(0, 5) === "SAVE_" &&
			id.slice(0, 10) !== "SAVE_TYPE_";
	}

	function gameNameFromRom(input) {
		var bytes = asBytes(input);
		if (bytes.length < 0xb3) {
			throw new Error("ROM header is too short for an IodineGBA save ID");
		}
		var name = "GUID_";
		for (var offset = 0xac; offset < 0xb3; ++offset) {
			name += String.fromCharCode(bytes[offset] || 0x5f);
		}
		return name;
	}

	global.GameBoyAdvanceIodineSavePackage = {
		parse: parse,
		serialize: serialize,
		isBatterySaveId: isBatterySaveId,
		gameNameFromRom: gameNameFromRom
	};
})(globalThis);
