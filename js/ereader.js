/*
 * Copyright (c) 2013-2020 Jeffrey Pfau
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * e-Reader register and dot-code behavior is adapted from mGBA's
 * src/gba/cart/ereader.c. See COPYING-MPL-2.0.
 */
(function (global) {
	"use strict";

	var DOT_STRIDE = 1420;
	var DOT_ROWS = 40;
	var DOT_SIZE = DOT_STRIDE * DOT_ROWS;
	var MAX_CARDS = 16;
	var SERIAL_LENGTH = 92;
	var DATA_LENGTH = 44 * 2;
	var CARD_SIZES = [1308, 1344, 1872, 2076, 2112, 2912, 3520, 5456];
	var NYBBLE_5BIT = [
		[0, 0, 0, 0, 0], [0, 0, 0, 0, 1], [0, 0, 0, 1, 0], [1, 0, 0, 1, 0],
		[0, 0, 1, 0, 0], [0, 0, 1, 0, 1], [0, 0, 1, 1, 0], [1, 0, 1, 1, 0],
		[0, 1, 0, 0, 0], [0, 1, 0, 0, 1], [0, 1, 0, 1, 0], [1, 0, 1, 0, 0],
		[0, 1, 1, 0, 0], [0, 1, 1, 0, 1], [1, 0, 0, 0, 1], [1, 0, 0, 0, 0]
	];
	var ADDRESS_CODES = [
		1023, 1174, 2628, 3373, 4233, 6112, 6450, 7771, 8826, 9491, 11201,
		11432, 12556, 13925, 14519, 16350, 16629, 18332, 18766, 20007, 21379,
		21738, 23096, 23889, 24944, 26137, 26827, 28578, 29190, 30063, 31677,
		31956, 33410, 34283, 35641, 35920, 37364, 38557, 38991, 40742, 41735,
		42094, 43708, 44501, 45169, 46872, 47562, 48803, 49544, 50913, 51251,
		53082, 54014, 54679
	];
	var DUMMY_HEADER_STRIP = [
		[0x00, 0x30, 0x01, 0x01, 0x00, 0x01, 0x05, 0x10, 0x00, 0x00, 0x10, 0x13, 0x00, 0x00, 0x02, 0x00],
		[0x00, 0x30, 0x01, 0x02, 0x00, 0x01, 0x08, 0x10, 0x00, 0x00, 0x10, 0x12, 0x00, 0x00, 0x01, 0x00]
	];
	var DUMMY_HEADER_FIXED = [
		0x00, 0x00, 0x10, 0x00, 0x00, 0x19, 0x00, 0x00, 0x00, 0x08, 0x4e,
		0x49, 0x4e, 0x54, 0x45, 0x4e, 0x44, 0x4f, 0x00, 0x22, 0x00, 0x09
	];
	var CALIBRATION_TEMPLATE = [
		0x43, 0x61, 0x72, 0x64, 0x2d, 0x45, 0x20, 0x52, 0x65, 0x61, 0x64, 0x65,
		0x72, 0x20, 0x32, 0x30, 0x30, 0x31, 0x00, 0x00, 0xcf, 0x72, 0x2f,
		0x37, 0x3a, 0x3a, 0x3a, 0x38, 0x33, 0x30, 0x30, 0x37, 0x3a, 0x39,
		0x37, 0x35, 0x33, 0x2f, 0x2f, 0x34, 0x36, 0x36, 0x37, 0x36, 0x34,
		0x31, 0x2d, 0x30, 0x32, 0x34, 0x35, 0x35, 0x34, 0x30, 0x2a, 0x2d,
		0x2d, 0x2f, 0x31, 0x32, 0x31, 0x2f, 0x29, 0x2a, 0x2c, 0x2b, 0x2c,
		0x2e, 0x2e, 0x2d, 0x18, 0x2d, 0x8f, 0x03, 0x00, 0x00, 0xc0, 0xfd,
		0x77, 0x00, 0x00, 0x00, 0x01
	];
	var BLOCK_HEADER = [
		[0x00, 0x02, 0x00, 0x01, 0x40, 0x10, 0x00, 0x1c, 0x10, 0x6f, 0x40, 0xda, 0x39, 0x25, 0x8e, 0xe0, 0x7b, 0xb5, 0x98, 0xb6, 0x5b, 0xcf, 0x7f, 0x72],
		[0x00, 0x03, 0x00, 0x19, 0x40, 0x10, 0x00, 0x2c, 0x0e, 0x88, 0xed, 0x82, 0x50, 0x67, 0xfb, 0xd1, 0x43, 0xee, 0x03, 0xc6, 0xc6, 0x2b, 0x2c, 0x93]
	];
	var RS_POW = new Uint8Array(255);
	var RS_REV = new Uint8Array(256);
	var RS_GENERATOR = [0x00, 0x4b, 0xeb, 0xd5, 0xef, 0x4c, 0x71, 0x00, 0xf4, 0x00, 0x71, 0x4c, 0xef, 0xd5, 0xeb, 0x4b];
	(function initializeReedSolomonTables() {
		RS_REV.fill(0xff);
		var value = 1;
		for (var i = 0; i < RS_POW.length; ++i) {
			RS_POW[i] = value;
			RS_REV[value] = i;
			value <<= 1;
			if (value & 0x100) {
				value ^= 0x187;
			}
		}
	})();

	function toBytes(value, expectedLength, label) {
		var view = null;
		if (Object.prototype.toString.call(value) === "[object ArrayBuffer]") {
			view = new Uint8Array(value);
		} else if (ArrayBuffer.isView(value)) {
			view = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
		}
		if (!view || (expectedLength !== undefined && view.length !== expectedLength)) {
			throw new TypeError("Invalid e-Reader " + label + " data");
		}
		return new Uint8Array(view);
	}

	function validInteger(value, min, max) {
		return Number.isInteger(value) && value >= min && value <= max;
	}

	class GameBoyAdvanceEReader {
	constructor(mmu) {
		this.mmu = mmu;
		this.data = new Uint8Array(DATA_LENGTH);
		this.serial = new Uint8Array(SERIAL_LENGTH);
		this.dots = null;
		this.cards = [];
		this.scanX = -24;
		this.scanY = 0;
		this.reset();
		this.initializeCalibration();
	}
	initializeCalibration() {
		var save = this.mmu && this.mmu.save;
		if (!save || !save.buffer || save.buffer.byteLength < 0xf000) {
			return;
		}
		var bytes = new Uint8Array(save.buffer);
		var changed = false;
		[0xd000, 0xe000].forEach(function (offset) {
			if (bytes[offset] !== 0xff) {
				return;
			}
			bytes.fill(0, offset, offset + 0x1000);
			bytes.set(CALIBRATION_TEMPLATE, offset);
			changed = true;
		});
		if (changed) {
			save.writePending = true;
		}
	}
	reset() {
		if (!this.data) {
			this.data = new Uint8Array(DATA_LENGTH);
		}
		this.data.fill(0);
		if (!this.serial) {
			this.serial = new Uint8Array(SERIAL_LENGTH);
		}
		this.registerUnknown = 0;
			this.registerReset = 4;
			this.registerControl0 = 0;
			this.registerControl1 = 0x80;
			this.registerLed = 0;
			this.state = 0;
			this.command = 0;
			this.activeRegister = 0;
			this.byte = 0;
	}
		dispose() {
			this.dots = null;
			this.cards.length = 0;
		}
		queueCard(value) {
			var bytes;
			var byteLength =
				Object.prototype.toString.call(value) === "[object ArrayBuffer]"
					? value.byteLength
					: ArrayBuffer.isView(value)
						? value.byteLength
						: -1;
			if (CARD_SIZES.indexOf(byteLength) < 0) {
				return false;
			}
			try {
				bytes = toBytes(value, byteLength, "card");
			} catch (error) {
				return false;
			}
			if (CARD_SIZES.indexOf(bytes.length) < 0 || this.cards.length >= MAX_CARDS) {
				return false;
			}
			this.cards.push(bytes);
			return true;
		}
		read(address) {
			address &= 0x700ff;
			switch (address >>> 17) {
				case 0: return this.registerUnknown;
				case 1: return this.registerReset;
				case 2: {
					var offset = address & 0xfe;
					if (offset + 1 >= this.data.length) {
						return 0;
					}
					return this.data[offset] | (this.data[offset + 1] << 8);
				}
				default: return 0;
			}
		}
		write(address, value) {
			address &= 0x700ff;
			switch (address >>> 17) {
				case 0:
					this.registerUnknown = value & 0x0f;
					break;
				case 1:
					this.registerReset = (value & 0x8a) | 4;
					if (value & 2) {
						this.reset();
					}
					break;
				default:
					break;
			}
		}
		readFlash(address) {
			switch (address & 0xffff) {
				case 0xffb0: return this.registerControl0;
				case 0xffb1: return this.registerControl1;
				default: return 0;
			}
		}
		writeFlash(address, value) {
			switch (address & 0xffff) {
				case 0xffb0:
					this.writeControl0(value);
					break;
				case 0xffb1:
					this.writeControl1(value);
					break;
				case 0xffb2:
					this.registerLed = (this.registerLed & 0xff00) | (value & 0xff);
					break;
				case 0xffb3:
					this.registerLed = (this.registerLed & 0x00ff) | ((value & 0xff) << 8);
					break;
			}
		}
		writeControl0(value) {
			var control = value & 0x7f;
			var oldControl = this.registerControl0;
			var oldClock = !!(oldControl & 2);
			var clock = !!(control & 2);
			var oldData = !!(oldControl & 1);
			var data = !!(control & 1);
			var direction = !!(control & 4);
			if (this.state === 0) {
				if (oldClock && oldData && !data) {
					this.state = 1;
				}
			} else if (oldClock && !oldData && data) {
				this.state = 0;
			} else if (this.state === 1) {
				if (oldClock && !oldData && !clock) {
					this.state = 2;
					this.command = 0;
				}
			} else if (oldClock && !clock) {
				if (direction) {
					this.byte |= (control & 1) << (7 - (this.state - 2));
					++this.state;
					if (this.state === 10) {
						this._receiveSerialByte();
						this.state = 2;
						this.byte = 0;
					}
				} else if (this.command === 0x23) {
					var index = this.activeRegister & 0x7f;
					var bit = index < 0x5a ? (this.serial[index] >>> (7 - (this.state - 2))) & 1 : 0;
					control = (control & 0xfe) | bit;
					++this.state;
					if (this.state === 10) {
						this.activeRegister = (this.activeRegister + 1) & 0xff;
						this.state = 2;
					}
				}
			} else if (!direction) {
				control &= 0x7e;
			}
			this.registerControl0 = control;
			var scanStarted = !(oldControl & 0x10) && !!(control & 0x10);
			if (scanStarted) {
				if (this.scanX > 0) {
					this.scanCard();
				}
				this.scanX = 0;
				this.scanY = 0;
			} else if ((control & 0x18) === 0x18 && !(this.registerControl1 & 2)) {
				this.readData();
			}
		}
		_receiveSerialByte() {
			var register = this.activeRegister & 0x7f;
			switch (this.command) {
				case 0:
					this.command = this.byte;
					break;
				case 0x22:
					this.activeRegister = this.byte;
					this.command = 1;
					break;
				case 1:
					if (register <= 0x5a && register !== 0 && (register < 0x57 || register > 0x5a)) {
						this.serial[register] = this.byte;
					}
					this.activeRegister = (this.activeRegister + 1) & 0xff;
					break;
			}
		}
		writeControl1(value) {
			var control = (value & 0x32) | 0x80;
			this.registerControl1 = control;
			if ((this.registerControl0 & 0x10) && !(control & 2)) {
				++this.scanY;
				var lines = this.serial[0x15] | (this.serial[0x14] << 8);
				if (this.scanY === lines) {
					this.scanY = 0;
					if (this.scanX < 4050) {
						this.scanX += 210;
					}
				}
				this.readData();
			}
		}
		readData() {
			this.data.fill(0);
			if (!this.dots) {
				this.scanCard();
			}
			var y = this.scanY - 10;
			if (this.dots && y >= 0 && y < 120) {
				var rowOffset = DOT_STRIDE * Math.floor(y / 3) + 16;
				for (var i = 0; i < 20; ++i) {
					var x = this.scanX + i * 16;
					// The scanner wires the first eight dots to the high byte and the
					// next eight dots to the low byte of each returned word.
					var packed = 0;
					for (var bit = 0; bit < 8; ++bit) {
						var highIndex = rowOffset + Math.trunc((x + bit) / 3);
						var lowIndex = rowOffset + Math.trunc((x + bit + 8) / 3);
						packed |= ((highIndex >= 0 && highIndex < DOT_SIZE ? this.dots[highIndex] : 0) << (8 + bit));
						packed |= ((lowIndex >= 0 && lowIndex < DOT_SIZE ? this.dots[lowIndex] : 0) << bit);
					}
					var outputOffset = (19 - i) * 2;
					this.data[outputOffset] = packed & 0xff;
					this.data[outputOffset + 1] = packed >>> 8;
				}
			}
			this.registerControl1 |= 1;
			if (this.registerControl0 & 8 && this.mmu && this.mmu.core && this.mmu.core.irq) {
				var delay = Math.min(0x4000, this.registerLed * 2);
				var irq = this.mmu.core.irq;
				if (typeof irq.scheduleIRQ === "function") {
					irq.scheduleIRQ(irq.IRQ_GAMEPAK, delay);
				} else {
					irq.raiseIRQ(irq.IRQ_GAMEPAK);
				}
			}
		}
		scanCard() {
			if (this.dots) {
				this.dots.fill(0);
			}
			if (!this.cards.length) {
				return false;
			}
			if (!this.dots) {
				this.dots = new Uint8Array(DOT_SIZE);
			}
			var card = this.cards.shift();
			this.decodeCard(card);
			return true;
		}
		markDot(x, y, value) {
			if (x >= 0 && x < DOT_STRIDE && y >= 0 && y < DOT_ROWS) {
				this.dots[y * DOT_STRIDE + x] = value ? 1 : 0;
			}
		}
		markAnchor(x, y) {
			var pattern = [
				[0, 1, 1, 1, 0], [1, 1, 1, 1, 1], [1, 1, 1, 1, 1],
				[1, 1, 1, 1, 1], [0, 1, 1, 1, 0]
			];
			for (var row = 0; row < pattern.length; ++row) {
				for (var col = 0; col < pattern[row].length; ++col) {
					this.markDot(x + col, y + row, pattern[row][col]);
				}
			}
		}
		markAlignment(x, y) {
			var positions = [8, 10, 12, 14, 16, 18, 21, 23, 25, 27, 29, 31];
			for (var i = 0; i < positions.length; ++i) {
				this.markDot(x + positions[i], y, 1);
			}
		}
		decodeCard(card) {
			var size = card.length;
			var bitmap = size === 3520 || size === 5456;
			var reduced = size === 1308 || size === 2076;
			var parsed = [1308, 1344, 2076, 2112].indexOf(size) >= 0;
			var blocks = size === 3520 ? 80 : size === 5456 ? 124 : size === 1872 || size === 1308 || size === 1344 ? 18 : 28;
			var base = blocks === 28 ? 25 : 1;
			if (bitmap) {
				for (var line = 0; line < 40; ++line) {
					var start = (line + 2) * blocks;
					for (var bx = 0; bx < blocks; ++bx) {
						var byte = card[start + bx];
						if (bx === 123) {
							byte &= 0xe0;
						}
						for (var bit = 0; bit < 8; ++bit) {
							this.markDot(200 + bx * 8 + bit, line, (byte >>> (7 - bit)) & 1);
						}
					}
				}
				return;
			}
			for (var strip = 0; strip <= blocks; ++strip) {
				var originX = 200;
				var originY = 35 * strip;
				this.markAnchor(originX, originY);
				this.markAnchor(originX, originY + 35);
				this.markDot(originX + 2, originY + 7, 1);
				var address = ADDRESS_CODES[base + strip] || 0;
				for (var addressBit = 0; addressBit < 16; ++addressBit) {
					this.markDot(originX + 2, originY + 16 + addressBit, (address >>> (15 - addressBit)) & 1);
				}
			}
			var blockRS = new Uint8Array(44 * 16);
			var block0 = new Uint8Array(0x30);
			if (reduced) {
				block0.set(DUMMY_HEADER_STRIP[size === 1308 ? 0 : 1]);
			}
			if (parsed && reduced) {
				block0.set(DUMMY_HEADER_FIXED, 0x10);
				block0[0x0d] = card[0];
				block0[0x0c] = card[1];
				block0[0x10] = card[2];
				block0[0x11] = card[3];
				for (var head = 0; head < 8; ++head) {
					block0[0x26 + head] = card[4 + head];
				}
				for (head = 0; head < 12; ++head) {
					block0[0x2e] ^= card[head];
				}
				var dataChecksum = 0;
				for (var part = 1; part < (size + 36) / 48; ++part) {
					var partOffset = part * 48 - 36;
					this.reedSolomon(card.subarray(partOffset, partOffset + 48), blockRS.subarray(part * 16, part * 16 + 16));
					var fragmentChecksum = 0;
					for (var half = 0; half < 0x30; half += 2) {
						fragmentChecksum ^= card[partOffset + half] ^ card[partOffset + half + 1];
						dataChecksum += (card[partOffset + half] << 8) | card[partOffset + half + 1];
					}
					block0[0x2f] += fragmentChecksum;
				}
				block0[0x13] = (~dataChecksum >>> 8) & 0xff;
				block0[0x14] = ~dataChecksum & 0xff;
				for (head = 0; head < 0x2f; ++head) {
					block0[0x2f] += block0[head];
				}
				block0[0x2f] = ~block0[0x2f];
				this.reedSolomon(block0, blockRS.subarray(0, 16));
			} else if (parsed) {
				for (part = 0; part < size / 48; ++part) {
					this.reedSolomon(card.subarray(part * 48, part * 48 + 48), blockRS.subarray(part * 16, part * 16 + 16));
				}
			}
			var blockId = 0;
			var byteOffset = 0;
			for (var blockIndex = 0; blockIndex < blocks; ++blockIndex) {
				var origin = 200 + 35 * blockIndex;
				this.markAlignment(origin + 8, 2 + 35 * blockIndex);
				this.markAlignment(origin + 8, 37 + 35 * blockIndex);
				var blockData = new Uint8Array(104);
				if (parsed) {
					var header = BLOCK_HEADER[size === 1344 ? 0 : 1];
					blockData[0] = header[(2 * blockIndex) % 0x18];
					blockData[1] = header[(2 * blockIndex) % 0x18 + 1];
					for (var dataIndex = 2; dataIndex < 104 && byteOffset < 0x40; ++dataIndex) {
						if (byteOffset >= 0x30) {
							blockData[dataIndex] = blockRS[blockId * 16 + byteOffset - 0x30] || 0;
						} else if (!reduced) {
							blockData[dataIndex] = card[blockId * 0x30 + byteOffset] || 0;
						} else if (blockId > 0) {
							blockData[dataIndex] = card[blockId * 0x30 + byteOffset - 36] || 0;
						} else {
							blockData[dataIndex] = block0[byteOffset] || 0;
						}
						++blockId;
						if (blockId * 0x30 >= size) {
							blockId = 0;
							++byteOffset;
						}
					}
				} else {
					blockData.set(card.subarray(blockIndex * 104, blockIndex * 104 + 104));
				}
				var encoded = new Uint8Array(1040);
				for (var dataByte = 0; dataByte < 104; ++dataByte) {
					var high = NYBBLE_5BIT[blockData[dataByte] >>> 4];
					var low = NYBBLE_5BIT[blockData[dataByte] & 0x0f];
					encoded.set(high, dataByte * 10);
					encoded.set(low, dataByte * 10 + 5);
				}
				var cursor = 0;
				for (var top = 0; top < 3; ++top) {
					for (var colTop = 0; colTop < 26; ++colTop) {
						this.markDot(origin + 7 + colTop, blockIndex * 35 + 4 + top, encoded[cursor++]);
					}
				}
			for (var middle = 0; middle < 26; ++middle) {
					for (var colMiddle = 0; colMiddle < 34; ++colMiddle) {
						this.markDot(origin + 3 + colMiddle, blockIndex * 35 + 7 + middle, encoded[cursor++]);
					}
				}
			for (var bottom = 0; bottom < 3; ++bottom) {
					for (var colBottom = 0; colBottom < 26; ++colBottom) {
						this.markDot(origin + 7 + colBottom, blockIndex * 35 + 33 + bottom, encoded[cursor++]);
					}
				}
			}
		}
		reedSolomon(input, output) {
			var buffer = new Uint8Array(64);
			for (var i = 0; i < 48; ++i) {
				buffer[63 - i] = input[i] || 0;
			}
			for (i = 0; i < 48; ++i) {
				var z = RS_REV[buffer[63 - i] ^ buffer[15]];
				for (var j = 15; j >= 0; --j) {
					var x = j ? buffer[j - 1] : 0;
					if (z !== 0xff) {
						var y = RS_GENERATOR[j];
					if (y !== 0xff) {
						y += z;
						if (y >= 0xff) {
							y -= 0xff;
						}
						x ^= RS_POW[y];
					}
					}
					buffer[j] = x;
				}
			}
			for (i = 0; i < 16; ++i) {
				output[15 - i] = ~buffer[i] & 0xff;
			}
		}
		freeze(forRestore) {
			var snapshot = function (bytes) {
				if (!bytes) {
					return null;
				}
				return forRestore ? bytes.slice().buffer : Serializer.prefix(bytes);
			};
			return {
				data: snapshot(this.data),
				serial: snapshot(this.serial),
				registerUnknown: this.registerUnknown,
				registerReset: this.registerReset,
				registerControl0: this.registerControl0,
				registerControl1: this.registerControl1,
				registerLed: this.registerLed,
				state: this.state,
				command: this.command,
				activeRegister: this.activeRegister,
				byte: this.byte,
				scanX: this.scanX,
				scanY: this.scanY,
				dots: snapshot(this.dots),
				cards: this.cards.map(snapshot)
			};
		}
		validateState(state) {
			if (!state || typeof state !== "object" || !Array.isArray(state.cards) || state.cards.length > MAX_CARDS) {
				throw new TypeError("Save-state e-Reader data is missing or invalid");
			}
			var data = toBytes(state.data, DATA_LENGTH, "register");
			var serial = toBytes(state.serial, SERIAL_LENGTH, "serial");
			var dots = state.dots === null ? null : toBytes(state.dots, DOT_SIZE, "scan");
			var cards = state.cards.map(function (card) {
				var byteLength =
					Object.prototype.toString.call(card) === "[object ArrayBuffer]"
						? card.byteLength
						: ArrayBuffer.isView(card)
							? card.byteLength
							: -1;
				if (CARD_SIZES.indexOf(byteLength) < 0) {
					throw new TypeError("Save-state contains an unsupported e-Reader card");
				}
				var bytes = toBytes(card, undefined, "queued card");
				return bytes;
			});
			var numeric = [
				["registerUnknown", 0, 15], ["registerReset", 0, 255],
				["registerControl0", 0, 127], ["registerControl1", 0, 255],
				["registerLed", 0, 65535], ["state", 0, 10],
				["command", 0, 255], ["activeRegister", 0, 255],
				["byte", 0, 255], ["scanX", -24, 4260], ["scanY", 0, 65535]
			];
			for (var i = 0; i < numeric.length; ++i) {
				var field = numeric[i];
				if (!validInteger(state[field[0]], field[1], field[2])) {
					throw new TypeError("Save-state e-Reader field is invalid: " + field[0]);
				}
			}
			return {
				data: data,
				serial: serial,
				registerUnknown: state.registerUnknown,
				registerReset: state.registerReset,
				registerControl0: state.registerControl0,
				registerControl1: state.registerControl1,
				registerLed: state.registerLed,
				state: state.state,
				command: state.command,
				activeRegister: state.activeRegister,
				byte: state.byte,
				scanX: state.scanX,
				scanY: state.scanY,
				dots: dots,
				cards: cards
			};
		}
		defrost(state) {
			if (!state) {
				this.reset();
				return;
			}
			this.data = state.data.slice();
			this.serial = state.serial.slice();
			this.registerUnknown = state.registerUnknown;
			this.registerReset = state.registerReset;
			this.registerControl0 = state.registerControl0;
			this.registerControl1 = state.registerControl1;
			this.registerLed = state.registerLed;
			this.state = state.state;
			this.command = state.command;
			this.activeRegister = state.activeRegister;
			this.byte = state.byte;
			this.scanX = state.scanX;
			this.scanY = state.scanY;
			this.dots = state.dots ? state.dots.slice() : null;
			this.cards = state.cards.map(function (card) { return card.slice(); });
		}
	}

	GameBoyAdvanceEReader.CARD_SIZES = CARD_SIZES.slice();
	global.GameBoyAdvanceEReader = GameBoyAdvanceEReader;
})(this);
