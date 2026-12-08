(function (root) {
	"use strict";

	var ZIP_EOCD_SIGNATURE = 0x06054b50;
	var ZIP_CENTRAL_SIGNATURE = 0x02014b50;
	var ZIP_LOCAL_SIGNATURE = 0x04034b50;
	var ZIP_MAX_COMMENT_SIZE = 0xffff;
	var ZIP_MAX_ENTRIES = 4096;
	var ZIP_MAX_DIRECTORY_SIZE = 16 * 1024 * 1024;
	var MAX_GBA_ROM_SIZE = 32 * 1024 * 1024;
	var crcTable = null;

	function fail(message) {
		throw new Error(message);
	}

	function isZipFile(file) {
		return !!(file && typeof file.name === "string" && /\.zip$/i.test(file.name));
	}

	function readBlob(blob) {
		if (blob && typeof blob.arrayBuffer === "function") {
			return blob.arrayBuffer();
		}
		if (typeof FileReader !== "function") {
			return Promise.reject(new Error("当前浏览器无法读取 ZIP 文件"));
		}
		return new Promise(function (resolve, reject) {
			var reader = new FileReader();
			reader.onload = function () {
				resolve(reader.result);
			};
			reader.onerror = function () {
				reject(new Error("无法读取 ZIP 文件"));
			};
			reader.onabort = function () {
				reject(new Error("读取 ZIP 文件已取消"));
			};
			reader.readAsArrayBuffer(blob);
		});
	}

	function getCRC32Table() {
		if (crcTable) {
			return crcTable;
		}
		crcTable = new Uint32Array(256);
		for (var i = 0; i < 256; ++i) {
			var value = i;
			for (var bit = 0; bit < 8; ++bit) {
				value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
			}
			crcTable[i] = value >>> 0;
		}
		return crcTable;
	}

	function calculateCRC32(bytes) {
		var table = getCRC32Table();
		var crc = 0xffffffff;
		for (var i = 0; i < bytes.length; ++i) {
			crc = table[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
		}
		return (crc ^ 0xffffffff) >>> 0;
	}

	function findEndRecord(bytes, absoluteOffset) {
		var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
		for (var offset = bytes.length - 22; offset >= 0; --offset) {
			if (view.getUint32(offset, true) !== ZIP_EOCD_SIGNATURE) {
				continue;
			}
			var commentLength = view.getUint16(offset + 20, true);
			if (offset + 22 + commentLength === bytes.length) {
				return {
					view: view,
					offset: offset,
					absoluteOffset: absoluteOffset + offset
				};
			}
		}
		fail("ZIP 文件目录损坏或不完整");
	}

	function decodeFilename(bytes) {
		if (typeof TextDecoder === "function") {
			return new TextDecoder("utf-8").decode(bytes);
		}
		var name = "";
		for (var i = 0; i < bytes.length; ++i) {
			name += String.fromCharCode(bytes[i]);
		}
		return name;
	}

	function readCentralEntries(file, directoryOffset, directorySize, entryCount) {
		return readBlob(file.slice(directoryOffset, directoryOffset + directorySize)).then(
			function (directoryBuffer) {
				var bytes = new Uint8Array(directoryBuffer);
				var view = new DataView(directoryBuffer);
				var entries = [];
				var offset = 0;
				for (var i = 0; i < entryCount; ++i) {
					if (
						offset + 46 > bytes.length ||
						view.getUint32(offset, true) !== ZIP_CENTRAL_SIGNATURE
					) {
						fail("ZIP 文件目录中有无法识别的条目");
					}
					var flags = view.getUint16(offset + 8, true);
					var method = view.getUint16(offset + 10, true);
					var crc = view.getUint32(offset + 16, true);
					var compressedSize = view.getUint32(offset + 20, true);
					var uncompressedSize = view.getUint32(offset + 24, true);
					var filenameLength = view.getUint16(offset + 28, true);
					var extraLength = view.getUint16(offset + 30, true);
					var commentLength = view.getUint16(offset + 32, true);
					var diskNumber = view.getUint16(offset + 34, true);
					var localHeaderOffset = view.getUint32(offset + 42, true);
					var nextOffset = offset + 46 + filenameLength + extraLength + commentLength;
					if (nextOffset > bytes.length) {
						fail("ZIP 文件目录条目长度无效");
					}
					var filename = decodeFilename(
						bytes.subarray(offset + 46, offset + 46 + filenameLength)
					);
					if (
						compressedSize === 0xffffffff ||
						uncompressedSize === 0xffffffff ||
						localHeaderOffset === 0xffffffff ||
						diskNumber !== 0
					) {
						fail("暂不支持 ZIP64 或分卷压缩包");
					}
					if (/\.gba$/i.test(filename) && !/[\\/]$/.test(filename)) {
						entries.push({
							filename: filename,
							flags: flags,
							method: method,
							crc: crc,
							compressedSize: compressedSize,
							uncompressedSize: uncompressedSize,
							directoryOffset: directoryOffset,
							localHeaderOffset: localHeaderOffset
						});
					}
					offset = nextOffset;
				}
				if (offset > bytes.length) {
					fail("ZIP 文件目录长度无效");
				}
				return entries;
			}
		);
	}

	function inflateRaw(compressedBytes, expectedSize) {
		if (typeof DecompressionStream !== "function" || typeof Blob !== "function") {
			return Promise.reject(new Error("当前浏览器不支持 ZIP 解压，请改用未压缩的 .gba 文件"));
		}
		var stream;
		try {
			stream = new Blob([compressedBytes]).stream().pipeThrough(
				new DecompressionStream("deflate-raw")
			);
		} catch (error) {
			return Promise.reject(new Error("当前浏览器不支持 ZIP 的 DEFLATE 格式"));
		}
		var reader = stream.getReader();
		var chunks = [];
		var total = 0;
		return new Promise(function (resolve, reject) {
			function readNext() {
				reader.read().then(
					function (result) {
						if (result.done) {
							if (total !== expectedSize) {
								reject(new Error("ZIP 内游戏的解压大小与目录记录不一致"));
								return;
							}
							var output = new Uint8Array(total);
							var outputOffset = 0;
							for (var i = 0; i < chunks.length; ++i) {
								output.set(chunks[i], outputOffset);
								outputOffset += chunks[i].byteLength;
							}
							resolve(output);
							return;
						}
						var chunk = result.value;
						total += chunk.byteLength;
						if (total > expectedSize || total > MAX_GBA_ROM_SIZE) {
							reader.cancel().catch(function () {});
							reject(new Error("ZIP 内游戏解压后超过允许大小"));
							return;
						}
						chunks.push(chunk);
						readNext();
						},
					function () {
						reject(new Error("ZIP 内游戏数据无法解压"));
					}
				);
			}
			readNext();
		});
	}

	function extractGbaRom(file) {
		if (!file || typeof file.slice !== "function" || typeof file.size !== "number") {
			return Promise.reject(new TypeError("请选择有效的 ZIP 文件"));
		}
		var tailOffset = Math.max(0, file.size - (22 + ZIP_MAX_COMMENT_SIZE));
		return readBlob(file.slice(tailOffset, file.size)).then(function (tailBuffer) {
			var record = findEndRecord(new Uint8Array(tailBuffer), tailOffset);
			var view = record.view;
			var offset = record.offset;
			var diskNumber = view.getUint16(offset + 4, true);
			var directoryDisk = view.getUint16(offset + 6, true);
			var entriesOnDisk = view.getUint16(offset + 8, true);
			var entryCount = view.getUint16(offset + 10, true);
			var directorySize = view.getUint32(offset + 12, true);
			var directoryOffset = view.getUint32(offset + 16, true);
			if (
				diskNumber !== 0 ||
				directoryDisk !== 0 ||
				entriesOnDisk !== entryCount
			) {
				fail("暂不支持分卷 ZIP 文件");
			}
			if (
				entryCount === 0xffff ||
				directorySize === 0xffffffff ||
				directoryOffset === 0xffffffff
			) {
				fail("暂不支持 ZIP64 压缩包");
			}
			if (
				entryCount > ZIP_MAX_ENTRIES ||
				directorySize > ZIP_MAX_DIRECTORY_SIZE ||
				directoryOffset + directorySize > record.absoluteOffset
			) {
				fail("ZIP 文件目录超出允许范围");
			}
			return readCentralEntries(file, directoryOffset, directorySize, entryCount);
		}).then(function (entries) {
			if (!entries.length) {
				fail("ZIP 文件中没有 .gba 游戏");
			}
			if (entries.length !== 1) {
				fail("ZIP 文件包含多个 .gba 游戏，请解压后选择其中一个");
			}
			var entry = entries[0];
			if (entry.flags & 1) {
				fail("ZIP 内游戏已加密，无法加载");
			}
			if (entry.uncompressedSize > MAX_GBA_ROM_SIZE) {
				fail("ZIP 内游戏超过 32 MiB，无法加载");
			}
			if (entry.compressedSize > MAX_GBA_ROM_SIZE) {
				fail("ZIP 内游戏压缩数据超过允许大小");
			}
			if (entry.method !== 0 && entry.method !== 8) {
				fail("ZIP 使用了不支持的压缩格式");
			}
			if (entry.localHeaderOffset + 30 > entry.directoryOffset) {
				fail("ZIP 内游戏的文件头无效");
			}
			return readBlob(file.slice(entry.localHeaderOffset, entry.localHeaderOffset + 30)).then(
				function (headerBuffer) {
					if (headerBuffer.byteLength !== 30) {
						fail("ZIP 内游戏的文件头不完整");
					}
					var header = new DataView(headerBuffer);
					if (header.getUint32(0, true) !== ZIP_LOCAL_SIGNATURE) {
						fail("ZIP 内游戏的文件头无效");
					}
					var localFlags = header.getUint16(6, true);
					var localMethod = header.getUint16(8, true);
					var filenameLength = header.getUint16(26, true);
					var extraLength = header.getUint16(28, true);
					if ((localFlags & 1) || localMethod !== entry.method) {
						fail("ZIP 内游戏的压缩信息不一致");
					}
					var dataOffset = entry.localHeaderOffset + 30 + filenameLength + extraLength;
					var dataEnd = dataOffset + entry.compressedSize;
					if (
						dataOffset < entry.localHeaderOffset ||
						dataEnd > entry.directoryOffset ||
						dataEnd > file.size
					) {
						fail("ZIP 内游戏的数据范围无效");
					}
					return readBlob(file.slice(dataOffset, dataEnd));
				}
			).then(function (compressedBuffer) {
				var compressedBytes = new Uint8Array(compressedBuffer);
				var decoded = entry.method === 0
					? Promise.resolve(compressedBytes)
					: inflateRaw(compressedBytes, entry.uncompressedSize);
				return decoded.then(function (romBytes) {
					if (romBytes.byteLength !== entry.uncompressedSize) {
						fail("ZIP 内游戏的解压大小与目录记录不一致");
					}
					if (calculateCRC32(romBytes) !== entry.crc) {
						fail("ZIP 内游戏校验失败，文件可能已损坏");
					}
					if (typeof Blob !== "function") {
						fail("当前浏览器无法将 ZIP 内游戏交给模拟器");
					}
					return new Blob([romBytes], { type: "application/octet-stream" });
				});
			});
		});
	}

	var api = {
		isZipFile: isZipFile,
		extractGbaRom: extractGbaRom,
		calculateCRC32: calculateCRC32,
		MAX_GBA_ROM_SIZE: MAX_GBA_ROM_SIZE
	};
	root.GBARomArchive = api;
	if (typeof module === "object" && module && module.exports) {
		module.exports = api;
	}
})(typeof globalThis === "object" ? globalThis : this);
