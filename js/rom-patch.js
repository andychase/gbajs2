(function (global) {
	"use strict";

	var MAX_ROM_SIZE = 0x02000000;
	var MAX_PATCH_SIZE = 0x04000000;
	var MAX_IPS_RECORDS = 1000000;
	var crcTable = null;

	function fail(message) {
		throw new Error(message);
	}

	function getBytes(value) {
		if (!value || typeof value.byteLength !== "number") {
			fail("补丁或游戏文件内容无效");
		}
		try {
			if (value instanceof ArrayBuffer) {
				return new Uint8Array(value);
			}
			if (value.buffer && typeof value.byteOffset === "number") {
				return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
			}
			return new Uint8Array(value);
		} catch (error) {
			fail("补丁或游戏文件内容无效");
		}
	}

	function checkSizes(source, patch) {
		if (source.length > MAX_ROM_SIZE) {
			fail("游戏文件超过 32 MiB 容量上限");
		}
		if (!patch.length || patch.length > MAX_PATCH_SIZE) {
			fail("补丁文件为空或超过 64 MiB 上限");
		}
	}

	function hasSignature(bytes, signature) {
		if (bytes.length < signature.length) {
			return false;
		}
		for (var i = 0; i < signature.length; ++i) {
			if (bytes[i] !== signature.charCodeAt(i)) {
				return false;
			}
		}
		return true;
	}

	function getFormat(value) {
		var bytes = getBytes(value);
		if (hasSignature(bytes, "PATCH")) {
			return "IPS";
		}
		if (hasSignature(bytes, "UPS1")) {
			return "UPS";
		}
		if (hasSignature(bytes, "BPS1")) {
			return "BPS";
		}
		return null;
	}

	function crc32(bytes, start, end) {
		if (!crcTable) {
			crcTable = new Uint32Array(256);
			for (var tableIndex = 0; tableIndex < 256; ++tableIndex) {
				var tableValue = tableIndex;
				for (var bit = 0; bit < 8; ++bit) {
					tableValue = tableValue & 1
						? 0xedb88320 ^ (tableValue >>> 1)
						: tableValue >>> 1;
				}
				crcTable[tableIndex] = tableValue >>> 0;
			}
		}
		var crc = 0xffffffff;
		for (var i = start || 0; i < (end === undefined ? bytes.length : end); ++i) {
			crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
		}
		return (crc ^ 0xffffffff) >>> 0;
	}

	function readU24BE(bytes, offset) {
		return bytes[offset] * 0x10000 + bytes[offset + 1] * 0x100 + bytes[offset + 2];
	}

	function scanIPS(bytes, onRecord) {
		if (!hasSignature(bytes, "PATCH")) {
			fail("IPS 补丁标记无效");
		}
		var offset = 5;
		var count = 0;
		var greatestEnd = 0;
		var finalSize = null;
		var ended = false;
		while (offset + 3 <= bytes.length) {
			if (
				bytes[offset] === 0x45 &&
				bytes[offset + 1] === 0x4f &&
				bytes[offset + 2] === 0x46
			) {
				offset += 3;
				ended = true;
				if (offset === bytes.length) {
					break;
				}
				if (offset + 3 !== bytes.length) {
					fail("IPS 补丁结尾无效");
				}
				finalSize = readU24BE(bytes, offset);
				if (finalSize > MAX_ROM_SIZE) {
					fail("补丁结果超过 GBA 卡带的 32 MiB 容量上限");
				}
				offset += 3;
				break;
			}
			if (++count > MAX_IPS_RECORDS) {
				fail("IPS 补丁记录过多");
			}
			var address = readU24BE(bytes, offset);
			offset += 3;
			if (offset + 2 > bytes.length) {
				fail("IPS 补丁记录不完整");
			}
			var length = bytes[offset] * 0x100 + bytes[offset + 1];
			offset += 2;
			var value;
			var rle = length === 0;
			if (rle) {
				if (offset + 3 > bytes.length) {
					fail("IPS 重复数据记录不完整");
				}
				length = bytes[offset] * 0x100 + bytes[offset + 1];
				value = bytes[offset + 2];
				offset += 3;
				if (!length) {
					fail("IPS 重复数据长度无效");
				}
			} else {
				if (offset + length > bytes.length) {
					fail("IPS 补丁数据不完整");
				}
				value = offset;
				offset += length;
			}
			var end = address + length;
			if (end > MAX_ROM_SIZE) {
				fail("补丁结果超过 GBA 卡带的 32 MiB 容量上限");
			}
			greatestEnd = Math.max(greatestEnd, end);
			if (onRecord) {
				onRecord(address, length, value, rle);
			}
		}
		if (!ended || offset !== bytes.length) {
			fail("IPS 补丁结尾无效");
		}
		return {
			length: finalSize === null ? greatestEnd : finalSize,
			finalSize: finalSize,
			greatestEnd: greatestEnd
		};
	}

	function applyIPS(source, patch) {
		var scan = scanIPS(patch);
		var outputLength = scan.finalSize === null
			? Math.max(source.length, scan.length)
			: scan.finalSize;
		if (outputLength > MAX_ROM_SIZE) {
			fail("补丁结果超过 GBA 卡带的 32 MiB 容量上限");
		}
		var output = new Uint8Array(outputLength);
		output.set(source.subarray(0, Math.min(source.length, outputLength)));
		scanIPS(patch, function (address, length, value, rle) {
			var writableEnd = Math.min(address + length, output.length);
			if (rle) {
				output.fill(value, address, writableEnd);
			} else if (writableEnd > address) {
				output.set(patch.subarray(value, value + writableEnd - address), address);
			}
		});
		return output.buffer;
	}

	function readVariable(bytes, state, end) {
		var value = 0;
		var shift = 1;
		while (true) {
			if (state.offset >= end) {
				fail("补丁数据不完整");
			}
			var byte = bytes[state.offset++];
			value += (byte & 0x7f) * shift;
			if (!Number.isSafeInteger(value)) {
				fail("补丁包含超出支持范围的长度");
			}
			if (byte & 0x80) {
				return value;
			}
			shift *= 128;
			value += shift;
			if (!Number.isSafeInteger(value) || shift > Number.MAX_SAFE_INTEGER / 128) {
				fail("补丁包含超出支持范围的长度");
			}
		}
	}

	function readTrailerCRC(bytes, offset) {
		return (
			(bytes[offset] |
				(bytes[offset + 1] << 8) |
				(bytes[offset + 2] << 16) |
				(bytes[offset + 3] << 24)) >>> 0
		);
	}

	function validatePatchCRC(bytes, trailerOffset) {
		if (crc32(bytes, 0, trailerOffset) !== readTrailerCRC(bytes, trailerOffset)) {
			fail("补丁校验失败，文件可能已损坏");
		}
	}

	function applyUPS(source, patch) {
		if (!hasSignature(patch, "UPS1") || patch.length < 16) {
			fail("UPS 补丁文件无效或不完整");
		}
		var trailerOffset = patch.length - 12;
		validatePatchCRC(patch, patch.length - 4);
		var state = { offset: 4 };
		var sourceSize = readVariable(patch, state, trailerOffset);
		var targetSize = readVariable(patch, state, trailerOffset);
		if (sourceSize > MAX_ROM_SIZE || targetSize > MAX_ROM_SIZE) {
			fail("补丁结果超过 GBA 卡带的 32 MiB 容量上限");
		}
		if (state.offset > trailerOffset) {
			fail("UPS 补丁数据不完整");
		}
		var dataEnd = trailerOffset;
		var sourceCRC = readTrailerCRC(patch, trailerOffset);
		var targetCRC = readTrailerCRC(patch, trailerOffset + 4);
		var patchCRC = readTrailerCRC(patch, trailerOffset + 8);
		if (patchCRC !== crc32(patch, 0, trailerOffset + 8)) {
			fail("补丁校验失败，文件可能已损坏");
		}
		var inputCRC = crc32(source);
		var reverse = false;
		if (source.length === sourceSize && inputCRC === sourceCRC) {
			reverse = false;
		} else if (source.length === targetSize && inputCRC === targetCRC) {
			reverse = true;
		} else {
			fail("此 UPS 补丁与所选游戏不匹配");
		}
		var outputSize = reverse ? sourceSize : targetSize;
		var maximumSize = Math.max(sourceSize, targetSize);
		var output = new Uint8Array(outputSize);
		output.set(source.subarray(0, Math.min(source.length, outputSize)));
		var offset = 0;
		while (state.offset < dataEnd) {
			offset += readVariable(patch, state, dataEnd);
			if (!Number.isSafeInteger(offset) || offset > maximumSize) {
				fail("UPS 补丁偏移超出支持范围");
			}
			var terminated = false;
			while (state.offset < dataEnd) {
				var xor = patch[state.offset++];
				if (xor === 0) {
					terminated = true;
					break;
				}
				if (offset >= maximumSize) {
					fail("UPS 补丁数据超出原始与目标长度");
				}
				if (offset < output.length) {
					output[offset] ^= xor;
				}
				++offset;
			}
			if (!terminated) {
				fail("UPS 补丁记录不完整");
			}
			++offset;
		}
		if (state.offset !== dataEnd || crc32(output) !== (reverse ? sourceCRC : targetCRC)) {
			fail("UPS 补丁结果校验失败");
		}
		return output.buffer;
	}

	function applyBPS(source, patch) {
		if (!hasSignature(patch, "BPS1") || patch.length < 16) {
			fail("BPS 补丁文件无效或不完整");
		}
		var trailerOffset = patch.length - 12;
		validatePatchCRC(patch, patch.length - 4);
		var sourceCRC = readTrailerCRC(patch, trailerOffset);
		var targetCRC = readTrailerCRC(patch, trailerOffset + 4);
		if (sourceCRC !== crc32(source)) {
			fail("此 BPS 补丁与所选游戏不匹配");
		}
		var state = { offset: 4 };
		var sourceSize = readVariable(patch, state, trailerOffset);
		var targetSize = readVariable(patch, state, trailerOffset);
		var metadataSize = readVariable(patch, state, trailerOffset);
		if (sourceSize !== source.length) {
			fail("此 BPS 补丁与所选游戏大小不匹配");
		}
		if (targetSize > MAX_ROM_SIZE || metadataSize > trailerOffset - state.offset) {
			fail("BPS 补丁长度或结果大小无效");
		}
		state.offset += metadataSize;
		var output = new Uint8Array(targetSize);
		var outputOffset = 0;
		var sourceRelative = 0;
		var targetRelative = 0;
		while (outputOffset < targetSize) {
			var command = readVariable(patch, state, trailerOffset);
			var action = command & 3;
			var length = Math.floor(command / 4) + 1;
			if (length > targetSize - outputOffset) {
				fail("BPS 补丁命令超出结果长度");
			}
			if (action === 0) {
				if (outputOffset + length > source.length) {
					fail("BPS 补丁读取超出原游戏长度");
				}
				output.set(source.subarray(outputOffset, outputOffset + length), outputOffset);
			} else if (action === 1) {
				if (state.offset + length > trailerOffset) {
					fail("BPS 补丁字面数据不完整");
				}
				output.set(patch.subarray(state.offset, state.offset + length), outputOffset);
				state.offset += length;
			} else if (action === 2 || action === 3) {
				var encodedDelta = readVariable(patch, state, trailerOffset);
				var delta = Math.floor(encodedDelta / 2);
				if (encodedDelta % 2) {
					delta = -delta;
				}
				if (action === 2) {
					sourceRelative += delta;
					if (
						!Number.isSafeInteger(sourceRelative) ||
						sourceRelative < 0 ||
						sourceRelative + length > source.length
					) {
						fail("BPS 补丁原游戏引用超出范围");
					}
					output.set(
						source.subarray(sourceRelative, sourceRelative + length),
						outputOffset
					);
					sourceRelative += length;
				} else {
					targetRelative += delta;
					if (
						!Number.isSafeInteger(targetRelative) ||
						targetRelative < 0 ||
						targetRelative >= outputOffset
					) {
						fail("BPS 补丁结果引用超出范围");
					}
					for (var copyIndex = 0; copyIndex < length; ++copyIndex) {
						if (targetRelative >= outputOffset + copyIndex) {
							fail("BPS 补丁结果引用无效");
						}
						output[outputOffset + copyIndex] = output[targetRelative++];
					}
				}
			} else {
				fail("BPS 补丁命令无效");
			}
			outputOffset += length;
		}
		if (state.offset !== trailerOffset || crc32(output) !== targetCRC) {
			fail("BPS 补丁结果校验失败");
		}
		return output.buffer;
	}

	function apply(sourceValue, patchValue) {
		var source = getBytes(sourceValue);
		var patch = getBytes(patchValue);
		checkSizes(source, patch);
		var format = getFormat(patch);
		if (!format) {
			fail("不支持此补丁格式，请选择 IPS、UPS 或 BPS 文件");
		}
		if (format === "IPS") {
			return applyIPS(source, patch);
		}
		if (format === "UPS") {
			return applyUPS(source, patch);
		}
		return applyBPS(source, patch);
	}

	global.GBARomPatch = {
		MAX_PATCH_SIZE: MAX_PATCH_SIZE,
		MAX_ROM_SIZE: MAX_ROM_SIZE,
		apply: apply,
		getFormat: getFormat
	};
})(typeof window === "undefined" ? globalThis : window);
