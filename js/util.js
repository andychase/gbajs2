function hex(number, leading, usePrefix) {
	if (typeof usePrefix === "undefined") {
		usePrefix = true;
	}
	if (typeof leading === "undefined") {
		leading = 8;
	}
	var string = (number >>> 0).toString(16).toUpperCase();
	leading -= string.length;
	if (leading < 0) return string;
	return (usePrefix ? "0x" : "") + new Array(leading + 1).join("0") + string;
}

class Pointer {
	constructor() {
		this.index = 0;
		this.top = 0;
		this.stack = [];
	}
	advance(amount) {
		var index = this.index;
		this.index += amount;
		return index;
	}
	mark() {
		return this.index - this.top;
	}
	push() {
		this.stack.push(this.top);
		this.top = this.index;
	}
	pop() {
		this.top = this.stack.pop();
	}
	readString(view) {
		var length = view.getUint32(this.advance(4), true);
		var bytes = [];
		for (var i = 0; i < length; ++i) {
			bytes.push(String.fromCharCode(view.getUint8(this.advance(1))));
		}
		return bytes.join("");
	}
}

class Serializer {
	static TAG_INT = 1;
	static TAG_STRING = 2;
	static TAG_STRUCT = 3;
	static TAG_BLOB = 4;
	static TAG_BOOLEAN = 5;
	static TAG_ARRAY = 6;
	static TAG_NULL = 7;
	static TAG_UNDEFINED = 8;
	static TAG_NUMBER = 9;
	static TYPE = "application/octet-stream";
	static MAX_STATE_FILE_BYTES = 16 * 1024 * 1024;
	static MAX_STATE_IMAGE_PIXELS = 4 * 1024 * 1024;

	static pack(value) {
		var object = new DataView(new ArrayBuffer(4));
		object.setUint32(0, value, true);
		return object.buffer;
	}

	static pack8(value) {
		var object = new DataView(new ArrayBuffer(1));
		object.setUint8(0, value, true);
		return object.buffer;
	}

	static packNumber(value) {
		var object = new DataView(new ArrayBuffer(8));
		object.setFloat64(0, value, true);
		return object.buffer;
	}

	static prefix(value) {
		return new Blob(
			[
				Serializer.pack(value.size || value.length || value.byteLength),
				value
			],
			{ type: Serializer.TYPE }
		);
	}

	static serialize(stream) {
		var parts = [];
		var size = 4;
		for (var i in stream) {
			if (Object.prototype.hasOwnProperty.call(stream, i)) {
				var tag;
				var head = Serializer.prefix(i);
				var body = null;
				if (stream[i] === null) {
					tag = Serializer.TAG_NULL;
				} else if (typeof stream[i] === "undefined") {
					tag = Serializer.TAG_UNDEFINED;
				} else if (Array.isArray(stream[i])) {
					tag = Serializer.TAG_ARRAY;
					body = Serializer.serialize(stream[i]);
				} else {
					switch (typeof stream[i]) {
						case "number":
							if (
								Number.isInteger(stream[i]) &&
								stream[i] >= 0 &&
								stream[i] <= 0xffffffff &&
								!Object.is(stream[i], -0)
							) {
								tag = Serializer.TAG_INT;
								body = Serializer.pack(stream[i]);
							} else {
								// CPU cycle counts outgrow 32 bits in long play sessions, and
								// signed/fractional fields must not silently wrap or truncate.
								tag = Serializer.TAG_NUMBER;
								body = Serializer.packNumber(stream[i]);
							}
							break;
						case "string":
							tag = Serializer.TAG_STRING;
							body = Serializer.prefix(stream[i]);
							break;
						case "object":
							if (stream[i].type == Serializer.TYPE) {
								tag = Serializer.TAG_BLOB;
								body = stream[i];
							} else if (
								Object.prototype.toString.call(stream[i]) ===
									"[object ArrayBuffer]" ||
								ArrayBuffer.isView(stream[i])
							) {
								// Deserialized blobs are ArrayBuffers. Preserve them when an
								// imported state is stored again in a save slot.
								tag = Serializer.TAG_BLOB;
								body = Serializer.prefix(stream[i]);
							} else {
								tag = Serializer.TAG_STRUCT;
								body = Serializer.serialize(stream[i]);
							}
							break;
						case "boolean":
							tag = Serializer.TAG_BOOLEAN;
							body = Serializer.pack8(stream[i]);
							break;
						default:
							throw new TypeError(
								"Unsupported save-state value: " + typeof stream[i]
							);
					}
				}
				size += 1 + head.size + (body ? body.size || body.byteLength || body.length : 0);
				parts.push(Serializer.pack8(tag));
				parts.push(head);
				if (body) {
					parts.push(body);
				}
			}
		}
		parts.unshift(Serializer.pack(size));
		return new Blob(parts);
	}

	static deserialize(blob, callback) {
		if (
			blob &&
			typeof blob.size === "number" &&
			blob.size > Serializer.MAX_STATE_FILE_BYTES
		) {
			callback(
				null,
				new RangeError("Save-state file exceeds the 16 MiB safety limit")
			);
			return;
		}
		var reader = new FileReader();
		reader.onload = function (data) {
			var state;
			try {
				state = Serializer.deserealizeStream(
					new DataView(data.target.result),
					new Pointer()
				);
			} catch (error) {
				callback(null, error);
				return;
			}
			callback(state);
		};
		reader.onerror = function (event) {
			callback(null, event.target.error || new Error("Could not read save state"));
		};
		reader.readAsArrayBuffer(blob);
	}

	static deserealizeStream(view, pointer, isArray) {
		pointer.push();
		var object = isArray ? [] : {};
		var remaining = view.getUint32(pointer.advance(4), true);
		while (pointer.mark() < remaining) {
			var tag = view.getUint8(pointer.advance(1));
			var head = pointer.readString(view);
			var body;
			switch (tag) {
				case Serializer.TAG_INT:
					body = view.getUint32(pointer.advance(4), true);
					break;
				case Serializer.TAG_NUMBER:
					body = view.getFloat64(pointer.advance(8), true);
					break;
				case Serializer.TAG_STRING:
					body = pointer.readString(view);
					break;
				case Serializer.TAG_STRUCT:
					body = Serializer.deserealizeStream(view, pointer);
					break;
				case Serializer.TAG_ARRAY:
					body = Serializer.deserealizeStream(view, pointer, true);
					break;
				case Serializer.TAG_BLOB:
					var size = view.getUint32(pointer.advance(4), true);
					body = view.buffer.slice(
						pointer.advance(size),
						pointer.advance(0)
					);
					break;
				case Serializer.TAG_BOOLEAN:
					body = !!view.getUint8(pointer.advance(1));
					break;
				case Serializer.TAG_NULL:
					body = null;
					break;
				case Serializer.TAG_UNDEFINED:
					body = undefined;
					break;
				default:
					throw new Error("Unknown serialized data type: " + tag);
			}
			Object.defineProperty(object, head, {
				configurable: true,
				enumerable: true,
				value: body,
				writable: true
			});
		}
		if (pointer.mark() > remaining) {
			throw "Size of serialized data exceeded";
		}
		pointer.pop();
		return object;
	}

	static serializePNG(blob, base, callback) {
		var canvas = document.createElement("canvas");
		var context = canvas.getContext("2d");
		var pixels = base
			.getContext("2d")
			.getImageData(0, 0, base.width, base.height);
		var transparent = 0;
		for (var y = 0; y < base.height; ++y) {
			for (var x = 0; x < base.width; ++x) {
				if (!pixels.data[(x + y * base.width) * 4 + 3]) {
					++transparent;
				}
			}
		}
		var bytesInCanvas =
			transparent * 3 + (base.width * base.height - transparent);
		for (
			var multiplier = 1;
			bytesInCanvas * multiplier * multiplier < blob.size;
			++multiplier
		);
		var edges = bytesInCanvas * multiplier * multiplier - blob.size;
		var padding = Math.ceil(edges / (base.width * multiplier));
		canvas.setAttribute("width", base.width * multiplier);
		canvas.setAttribute("height", base.height * multiplier + padding);

		var reader = new FileReader();
		reader.onload = function (data) {
			var view = new Uint8Array(data.target.result);
			var pointer = 0;
			var pixelPointer = 0;
			var newPixels = context.createImageData(
				canvas.width,
				canvas.height + padding
			);
			for (var y = 0; y < canvas.height; ++y) {
				for (var x = 0; x < canvas.width; ++x) {
					var oldY = (y / multiplier) | 0;
					var oldX = (x / multiplier) | 0;
					if (
						oldY > base.height ||
						!pixels.data[(oldX + oldY * base.width) * 4 + 3]
					) {
						newPixels.data[pixelPointer++] = view[pointer++];
						newPixels.data[pixelPointer++] = view[pointer++];
						newPixels.data[pixelPointer++] = view[pointer++];
						newPixels.data[pixelPointer++] = 0;
					} else {
						var byte = view[pointer++];
						newPixels.data[pixelPointer++] =
							(pixels.data[(oldX + oldY * base.width) * 4 + 0] & 0xf8) |
							(byte & 7);
						newPixels.data[pixelPointer++] =
							(pixels.data[(oldX + oldY * base.width) * 4 + 1] & 0xf8) |
							((byte >> 3) & 7);
						newPixels.data[pixelPointer++] =
							(pixels.data[(oldX + oldY * base.width) * 4 + 2] & 0xf8) |
							((byte >> 6) & 7);
						newPixels.data[pixelPointer++] =
							pixels.data[(oldX + oldY * base.width) * 4 + 3];
					}
				}
			}
			context.putImageData(newPixels, 0, 0);
			callback(canvas.toDataURL("image/png"));
		};
		reader.readAsArrayBuffer(blob);
		return canvas;
	}

	static deserializePNG(blob, callback) {
		if (
			blob &&
			typeof blob.size === "number" &&
			blob.size > Serializer.MAX_STATE_FILE_BYTES
		) {
			callback(
				null,
				new RangeError("Save-state file exceeds the 16 MiB safety limit")
			);
			return;
		}
		var reader = new FileReader();
		reader.onload = function (data) {
			var image = document.createElement("img");
			image.onload = function () {
				try {
					var width = image.naturalWidth || image.width;
					var height = image.naturalHeight || image.height;
					if (!width || !height) {
						throw new Error("Save-state image is empty");
					}
					if (
						!Number.isSafeInteger(width * height) ||
						width * height > Serializer.MAX_STATE_IMAGE_PIXELS
					) {
						throw new RangeError(
							"Save-state image exceeds the 4 million pixel safety limit"
						);
					}
					var canvas = document.createElement("canvas");
					canvas.width = width;
					canvas.height = height;
					var context = canvas.getContext("2d");
					context.drawImage(image, 0, 0);
					var pixels = context.getImageData(0, 0, width, height);
					var decodedSize = 0;
					for (var pixel = 3; pixel < pixels.data.length; pixel += 4) {
						decodedSize += pixels.data[pixel] ? 1 : 3;
					}
					if (decodedSize > Serializer.MAX_STATE_FILE_BYTES) {
						throw new RangeError(
							"Decoded save-state exceeds the 16 MiB safety limit"
						);
					}
					var bytes = new Uint8Array(decodedSize);
					var bytePointer = 0;
					for (var y = 0; y < height; ++y) {
						for (var x = 0; x < width; ++x) {
							var pixel = (x + y * width) * 4;
							if (!pixels.data[pixel + 3]) {
								bytes[bytePointer++] = pixels.data[pixel];
								bytes[bytePointer++] = pixels.data[pixel + 1];
								bytes[bytePointer++] = pixels.data[pixel + 2];
							} else {
								bytes[bytePointer++] =
									(pixels.data[pixel] & 7) |
									((pixels.data[pixel + 1] & 7) << 3) |
									((pixels.data[pixel + 2] & 7) << 6);
							}
						}
					}
					var newBlob = new Blob([bytes], { type: Serializer.TYPE });
					Serializer.deserialize(newBlob, callback);
				} catch (error) {
					callback(null, error);
				}
			};
			image.onerror = function () {
				callback(null, new Error("Could not decode save-state image"));
			};
			image.setAttribute("src", data.target.result);
		};
		reader.onerror = function (event) {
			callback(null, event.target.error || new Error("Could not read save state"));
		};
		reader.readAsDataURL(blob);
	}
}
