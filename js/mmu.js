var memoryViewsAreLittleEndian =
	new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

var GBA_GPIO_PRODUCT_CODES = [
	"AXVJ", "AXVE", "AXVP", "AXVI", "AXVS", "AXVD", "AXVF",
	"AXPJ", "AXPE", "AXPP", "AXPI", "AXPS", "AXPD", "AXPF",
	"BPEJ", "BPEE", "BPEP", "BPEI", "BPES", "BPED", "BPEF",
	"BLJJ", "BLJK", "BLVJ", "BR4J", "BKAJ",
	"U3IJ", "U3IE", "U3IP", "U32J", "U32E", "U32P", "U33J",
	"RZWJ", "RZWE", "RZWP", "V49J", "V49E", "V49P", "2GBP"
];
var GBA_EREADER_PRODUCT_CODES = ["PEAJ", "PSAJ", "PSAE"];
var GBA_SAVE_TYPE_OVERRIDE_GROUPS = [
	[
		"FLASH512_V",
		[
			"AWRE", "AWRP", "AW2E", "AW2P", "AFXE", "AGFE",
			"BLJJ", "BLJK", "BLVJ", "BR4J"
		]
	],
	[
		"FLASH1M_V",
		[
			"BFTJ", "BGWJ", "BPEJ", "BPEE", "BPEP", "BPEI", "BPES",
			"BPED", "BPEF", "AXVJ", "AXVE", "AXVP", "AXVI", "AXVS",
			"AXVD", "AXVF", "AXPJ", "AXPE", "AXPP", "AXPI", "AXPS",
			"AXPD", "AXPF", "B24E", "B24P", "BPRJ", "BPRE", "BPRP",
			"BPRI", "BPRS", "BPRD", "BPRF", "BPGJ", "BPGE", "BPGP",
			"BPGI", "BPGS", "BPGD", "BPGF", "BKAJ", "AX4J", "AX4E",
			"AX4P", "PEAJ", "PSAJ", "PSAE"
		]
	],
	[
		"EEPROM_V",
		[
			"U3IJ", "U3IE", "U3IP", "U32J", "U32E", "U32P", "U33J",
			"AC8J", "AC8E", "AC8P", "BDKJ", "ALGP", "ALFJ", "ALFE",
			"ALFP", "BDBE", "BDBP", "KHPJ", "BSME", "AR8E", "AROP",
			"AA2J", "AA2E", "A3AJ", "A3AE", "A3AP", "ALUE", "ALUP",
			"BUHJ", "KYGJ", "KYGE", "KYGP", "TCHK"
		]
	],
	["SRAM_V", ["V49J", "V49E", "V49P", "2GBP", "AREE", "AZCE", "RZWJ", "RZWE", "RZWP"]],
	["NONE", ["AI2E", "AI2P", "ASLE", "ASLF", "A2YE"]]
];
var GBA_SAVE_TYPE_OVERRIDES = Object.create(null);
for (var saveTypeOverrideIndex = 0;
	saveTypeOverrideIndex < GBA_SAVE_TYPE_OVERRIDE_GROUPS.length;
	++saveTypeOverrideIndex) {
	var saveTypeOverrideGroup = GBA_SAVE_TYPE_OVERRIDE_GROUPS[saveTypeOverrideIndex];
	for (var saveTypeCodeIndex = 0;
		saveTypeCodeIndex < saveTypeOverrideGroup[1].length;
		++saveTypeCodeIndex) {
		GBA_SAVE_TYPE_OVERRIDES[saveTypeOverrideGroup[1][saveTypeCodeIndex]] =
			saveTypeOverrideGroup[0];
	}
}

function romContainsMarker(romBytes, marker, start) {
	var firstByte = marker.charCodeAt(0);
	var position = romBytes.indexOf(firstByte, start || 0);
	while (position >= 0 && position + marker.length <= romBytes.length) {
		var matches = true;
		for (var index = 1; index < marker.length; ++index) {
			if (romBytes[position + index] != marker.charCodeAt(index)) {
				matches = false;
				break;
			}
		}
		if (matches) {
			return true;
		}
		position = romBytes.indexOf(firstByte, position + 1);
	}
	return false;
}

function validSavedataStateValue(value, maximum) {
	return Number.isInteger(value) && value >= 0 && value <= maximum;
}

function validFlashCommand(flash, value) {
	return (
		value === 0 ||
		value === flash.COMMAND_WIPE ||
		value === flash.COMMAND_ERASE_SECTOR ||
		value === flash.COMMAND_ERASE ||
		value === flash.COMMAND_ID ||
		value === flash.COMMAND_WRITE ||
		value === flash.COMMAND_SWITCH_BANK ||
		value === flash.COMMAND_TERMINATE_ID
	);
}

class MemoryView {
	constructor(memory, offset) {
		// this.inherit();
		this.setData(memory, offset);
		this.mask = memory.byteLength - 1;
		this.resetMask();
	}
	setData(memory, offset) {
		this.buffer = memory;
		this.byteOffset = typeof offset === "number" ? offset : 0;
		this.view = new DataView(this.buffer, this.byteOffset);
		this.bytes = new Uint8Array(this.buffer, this.byteOffset);
		this.signedBytes = new Int8Array(this.buffer, this.byteOffset);
		var byteLength = this.bytes.byteLength;
		this.halfwords = null;
		this.signedHalfwords = null;
		this.words = null;
		if (
			memoryViewsAreLittleEndian &&
			!(this.byteOffset & 1) &&
			!(byteLength & 1)
		) {
			this.halfwords = new Uint16Array(this.buffer, this.byteOffset);
			this.signedHalfwords = new Int16Array(this.buffer, this.byteOffset);
			if (!(this.byteOffset & 3) && !(byteLength & 3)) {
				this.words = new Int32Array(this.buffer, this.byteOffset);
			}
		}
	}
	resetMask() {
		this.mask8 = this.mask & 0xffffffff;
		this.mask16 = this.mask & 0xfffffffe;
		this.mask32 = this.mask & 0xfffffffc;
	}
	load8(offset) {
		return this.signedBytes[offset & this.mask8];
	}
	load16(offset) {
		// Unaligned 16-bit loads are unpredictable...let's just pretend they work
		offset &= this.mask;
		return this.signedHalfwords && !(offset & 1)
			? this.signedHalfwords[offset >> 1]
			: this.view.getInt16(offset, true);
	}
	loadU8(offset) {
		return this.bytes[offset & this.mask8];
	}
	loadU16(offset) {
		// Unaligned 16-bit loads are unpredictable...let's just pretend they work
		offset &= this.mask;
		return this.halfwords && !(offset & 1)
			? this.halfwords[offset >> 1]
			: this.view.getUint16(offset, true);
	}
	load32(offset) {
		// Unaligned 32-bit loads are "rotated" so they make some semblance of sense
		var rotate = (offset & 3) << 3;
		var alignedOffset = offset & this.mask32;
		var mem = this.words
			? this.words[alignedOffset >> 2]
			: this.view.getInt32(alignedOffset, true);
		return (mem >>> rotate) | (mem << (32 - rotate));
	}
	store8(offset, value) {
		this.bytes[offset & this.mask8] = value;
	}
	store16(offset, value) {
		offset &= this.mask16;
		if (this.halfwords) {
			this.halfwords[offset >> 1] = value;
		} else {
			this.view.setInt16(offset, value, true);
		}
	}
	store32(offset, value) {
		offset &= this.mask32;
		if (this.words) {
			this.words[offset >> 2] = value;
		} else {
			this.view.setInt32(offset, value, true);
		}
	}
	invalidatePage(address) {}
	replaceData(memory, offset) {
		this.setData(memory, offset);
		if (this.icache) {
			this.icache = new Array(this.icache.length);
		}
	}
}
class MemoryBlock extends MemoryView {
	constructor(size, cacheBits) {
		super(new ArrayBuffer(size));
		this.ICACHE_PAGE_BITS = cacheBits;
		this.PAGE_MASK = (2 << this.ICACHE_PAGE_BITS) - 1;
		this.icache = new Array(size >> (this.ICACHE_PAGE_BITS + 1));
	}
	invalidatePage(address) {
		var page =
			this.icache[
				(address & this.mask) >> (this.ICACHE_PAGE_BITS + 1)
			];
		if (page) {
			page.invalid = true;
		}
	}
}

class ROMView extends MemoryView {
	constructor(rom, offset) {
		super(rom, offset);
		this.ICACHE_PAGE_BITS = 10;
		this.PAGE_MASK = (2 << this.ICACHE_PAGE_BITS) - 1;
		this.icache = new Array(rom.byteLength >> (this.ICACHE_PAGE_BITS + 1));
		this.mirrorSize = rom.byteLength == 0x00100000 ? 0x00100000 : 0;
		this.mask = 0x01ffffff;
		this.resetMask();
	}
	// Cartridge reads past the image expose address-derived bus data; a ROM
	// access should never turn an emulated bus read into a DataView exception.
	getReadOffset(offset) {
		if (this.mirrorSize && offset < (this.mirrorSize << 2)) {
			return offset & (this.mirrorSize - 1);
		}
		return offset;
	}
	load8(offset) {
		var readOffset = this.getReadOffset(offset);
		if (readOffset < this.view.byteLength) {
			return this.view.getInt8(readOffset);
		}
		var value = (offset >>> 1) >>> ((offset & 1) << 3);
		return (value & 0xff) << 24 >> 24;
	}
	load16(offset) {
		var alignedOffset = offset & 0xfffffffe;
		var readOffset = this.getReadOffset(alignedOffset);
		if (readOffset + 2 <= this.view.byteLength) {
			return this.view.getInt16(readOffset, true);
		}
		var value = (alignedOffset >>> 1) & 0xffff;
		return (value << 16) >> 16;
	}
	loadU8(offset) {
		var readOffset = this.getReadOffset(offset);
		if (readOffset < this.view.byteLength) {
			return this.view.getUint8(readOffset);
		}
		return ((offset >>> 1) >>> ((offset & 1) << 3)) & 0xff;
	}
	loadU16(offset) {
		var alignedOffset = offset & 0xfffffffe;
		var readOffset = this.getReadOffset(alignedOffset);
		if (readOffset + 2 <= this.view.byteLength) {
			return this.view.getUint16(readOffset, true);
		}
		return (alignedOffset >>> 1) & 0xffff;
	}
	load32(offset) {
		var alignedOffset = offset & 0xfffffffc;
		var readOffset = this.getReadOffset(alignedOffset);
		var value;
		if (readOffset + 4 <= this.view.byteLength) {
			value = this.view.getInt32(readOffset, true);
		} else {
			value =
				((alignedOffset >>> 1) & 0xffff) |
				((((alignedOffset + 2) >>> 1) & 0xffff) << 16);
		}
		var rotate = (offset & 3) << 3;
		return (value >>> rotate) | (value << (32 - rotate));
	}
	store8(offset, value) {}
	store16(offset, value) {
		if (offset < 0xca && offset >= 0xc4) {
			if (this.gpio === undefined) {
				this.gpio = this.mmu.allocGPIO(this);
			}
			if (this.gpio) {
				this.gpio.store16(offset, value);
			}
		}
	}
	store32(offset, value) {
		if (offset < 0xca && offset >= 0xc4) {
			if (this.gpio === undefined) {
				this.gpio = this.mmu.allocGPIO(this);
			}
			if (this.gpio) {
				this.gpio.store32(offset, value);
			}
		}
	}
}

class BIOSView extends MemoryView {
	constructor(rom, offset) {
		super(rom, offset);

		this.ICACHE_PAGE_BITS = 16;
		this.PAGE_MASK = (2 << this.ICACHE_PAGE_BITS) - 1;
		this.icache = new Array(1);
		this.lastFetchedOpcode = 0;
		this.hleStartupPending = false;
		this.hleIRQHandoffPending = false;
		this.hleIRQReturnPending = false;
	}
	recordFetchedOpcode(opcode, width) {
		if (width == 2) {
			var halfword = opcode & 0xffff;
			this.lastFetchedOpcode = halfword | (halfword << 16);
		} else {
			this.lastFetchedOpcode = opcode >>> 0;
		}
	}
	recordHLESWIReturn(opcode) {
		// HLE calls skip the BIOS SWI handler, but the hardware leaves its final
		// fetched BIOS opcode on the bus when control returns to the cartridge.
		var address = opcode == 0x00 ? 0x0e4 : 0x0190;
		if (this.real) {
			return;
		}
		if (this.buffer.byteLength >= address + 4) {
			this.recordFetchedOpcode(this.view.getUint32(address, true), 4);
		} else {
			// The built-in HLE BIOS is only a few hundred bytes and does not
			// contain the official SWI return sequence at 0x0190. Preserve the
			// documented BIOS bus value for the common HLE return path.
			this.recordFetchedOpcode(
				opcode == 0x00 ? 0xe129f000 : 0xe3a02004,
				4
			);
		}
	}
	beginHLEBoot() {
		this.lastFetchedOpcode = 0;
		this.hleStartupPending =
			!this.real && this.buffer.byteLength < this.mmu.SIZE_BIOS;
		this.hleIRQHandoffPending = false;
		this.hleIRQReturnPending = false;
	}
	recordHLEStartupExit() {
		if (!this.hleStartupPending || this.real) {
			return;
		}
		// The official BIOS leaves the opcode at 0x00DC+8 on the bus after
		// startup. The compact HLE boot stub does not execute that BIOS path.
		this.lastFetchedOpcode = 0xe129f000;
		this.hleStartupPending = false;
	}
	recordHLEIRQHandoff() {
		if (this.real || this.buffer.byteLength >= this.mmu.SIZE_BIOS) {
			return;
		}
		// The compact HLE vector transfers directly to the game's IRQ routine.
		// Hardware has already prefetched the BIOS return instruction by then.
		this.lastFetchedOpcode = 0xe25ef004;
		this.hleIRQHandoffPending = false;
		this.hleIRQReturnPending = true;
	}
	recordHLEIRQReturn() {
		if (this.real || this.buffer.byteLength >= this.mmu.SIZE_BIOS) {
			return;
		}
		// After the IRQ wrapper restores the interrupted context, the official
		// BIOS leaves the opcode at 0x013C+8 on the bus.
		this.lastFetchedOpcode = 0xe55ec002;
		this.hleIRQReturnPending = false;
	}
	getProtectedWord(offset) {
		var rotate = (offset & 3) << 3;
		var value = this.lastFetchedOpcode;
		return (value >>> rotate) | (value << (32 - rotate));
	}
	loadInstruction16(offset) {
		return this.view.getInt16(offset & 0xfffffffe, true);
	}
	loadInstruction32(offset) {
		return this.view.getInt32(offset & 0xfffffffc, true);
	}
	/**
	 * Checks whether the instruction performing this read is outside the BIOS.
	 * The CPU's PC is pipelined: while an instruction executes it points two
	 * instruction widths past that instruction.
	 */
	_checkProtection() {
		if (!this.mmu) {
			return false;
		}
		var cpu = this.mmu.cpu;
		// Before the first fetch after a reset or branch, the PC is only one
		// instruction width past the fetch address. During execution it is two
		// widths past the current instruction.
		var pipelineWidth =
			(cpu.instruction ? 2 : 1) * cpu.instructionWidth;
		var instructionAddress =
			(cpu.gprs[cpu.PC] - pipelineWidth) >>> 0;
		return instructionAddress >= this.mmu.SIZE_BIOS;
	}

	load8(offset) {
		if (this._checkProtection()) {
			var value = this.getProtectedWord(offset);
			return (value << 24) >> 24;
		}
		if (offset >= this.buffer.byteLength) {
			return -1;
		}
		return this.view.getInt8(offset);
	}
	load16(offset) {
		if (this._checkProtection()) {
			var value = this.getProtectedWord(offset);
			return (value << 16) >> 16;
		}
		if (offset >= this.buffer.byteLength) {
			return -1;
		}
		return this.view.getInt16(offset, true);
	}
	loadU8(offset) {
		if (this._checkProtection()) {
			return this.getProtectedWord(offset) & 0xff;
		}
		if (offset >= this.buffer.byteLength) {
			return -1;
		}
		return this.view.getUint8(offset);
	}
	loadU16(offset) {
		if (this._checkProtection()) {
			return this.getProtectedWord(offset) & 0xffff;
		}
		if (offset >= this.buffer.byteLength) {
			return -1;
		}
		return this.view.getUint16(offset, true);
	}
	load32(offset) {
		var value;
		if (this._checkProtection()) {
			value = this.lastFetchedOpcode;
		} else {
			var alignedOffset = offset & 0xfffffffc;
			if (alignedOffset >= this.buffer.byteLength) {
				return -1;
			}
			value = this.view.getInt32(alignedOffset, true);
		}
		var rotate = (offset & 3) << 3;
		return (value >>> rotate) | (value << (32 - rotate));
	}
	store8(offset, value) {}
	store16(offset, value) {}
	store32(offset, value) {}
}

class BadMemory {
	constructor(mmu, cpu) {
		// this.inherit();
		this.cpu = cpu;
		this.mmu = mmu;
	}
	load8(offset) {
		// While an instruction executes, PC addresses the second prefetched
		// instruction; the open bus exposes that prefetched word.
		return this.mmu.load8(
			this.cpu.gprs[this.cpu.PC] +
				(offset & 0x3)
		);
	}
	load16(offset) {
		return this.mmu.load16(
			this.cpu.gprs[this.cpu.PC] +
				(offset & 0x2)
		);
	}
	loadU8(offset) {
		return this.mmu.loadU8(
			this.cpu.gprs[this.cpu.PC] +
				(offset & 0x3)
		);
	}
	loadU16(offset) {
		return this.mmu.loadU16(
			this.cpu.gprs[this.cpu.PC] +
				(offset & 0x2)
		);
	}
	load32(offset) {
		if (this.cpu.execMode == this.cpu.MODE_ARM) {
			return this.mmu.load32(this.cpu.gprs[this.cpu.PC]);
		} else {
			var halfword = this.mmu.loadU16(
				this.cpu.gprs[this.cpu.PC]
			);
			return halfword | (halfword << 16);
		}
	}
	store8(offset, value) {}
	store16(offset, value) {}
	store32(offset, value) {}
	invalidatePage(address) {}
}

class NoSavedata {
	load8() { return -1; }
	load16() { return -1; }
	loadU8() { return 0xff; }
	loadU16() { return 0xffff; }
	load32() { return -1; }
	store8() {}
	store16() {}
	store32() {}
	invalidatePage() {}
}

class GameBoyAdvanceMMU {
	constructor() {
		// this.inherit();
		this.REGION_BIOS = 0x0;
		this.REGION_WORKING_RAM = 0x2;
		this.REGION_WORKING_IRAM = 0x3;
		this.REGION_IO = 0x4;
		this.REGION_PALETTE_RAM = 0x5;
		this.REGION_VRAM = 0x6;
		this.REGION_OAM = 0x7;
		this.REGION_CART0 = 0x8;
		this.REGION_CART1 = 0xa;
		this.REGION_CART2 = 0xc;
		this.REGION_CART_SRAM = 0xe;
		this.REGION_CART_SRAM_MIRROR = 0xf;

		this.BASE_BIOS = 0x00000000;
		this.BASE_WORKING_RAM = 0x02000000;
		this.BASE_WORKING_IRAM = 0x03000000;
		this.BASE_IO = 0x04000000;
		this.BASE_PALETTE_RAM = 0x05000000;
		this.BASE_VRAM = 0x06000000;
		this.BASE_OAM = 0x07000000;
		this.BASE_CART0 = 0x08000000;
		this.BASE_CART1 = 0x0a000000;
		this.BASE_CART2 = 0x0c000000;
		this.BASE_CART_SRAM = 0x0e000000;
		this.BASE_CART_SRAM_MIRROR = 0x0f000000;

		this.BASE_MASK = 0x0f000000;
		this.BASE_OFFSET = 24;
		this.OFFSET_MASK = 0x00ffffff;

		this.SIZE_BIOS = 0x00004000;
		// Built-in HLE BIOS appends a BX LR entry used by SWI 0x2A's jump list.
		this.HLE_BIOS_NOP_CALL = 0x000000dc;
		this.SIZE_WORKING_RAM = 0x00040000;
		this.SIZE_WORKING_IRAM = 0x00008000;
		this.SIZE_IO = 0x00000400;
		this.SIZE_PALETTE_RAM = 0x00000400;
		this.SIZE_VRAM = 0x00018000;
		this.SIZE_OAM = 0x00000400;
		this.SIZE_CART0 = 0x02000000;
		this.SIZE_CART1 = 0x02000000;
		this.SIZE_CART2 = 0x02000000;
		this.MAX_ROM_SIZE = this.SIZE_CART0;
		this.SIZE_CART_SRAM = 0x00008000;
		this.SIZE_CART_FLASH512 = 0x00010000;
		this.SIZE_CART_FLASH1M = 0x00020000;
		this.SIZE_CART_EEPROM = 0x00002000;

		this.DMA_TIMING_NOW = 0;
		this.DMA_TIMING_VBLANK = 1;
		this.DMA_TIMING_HBLANK = 2;
		this.DMA_TIMING_CUSTOM = 3;

		this.DMA_INCREMENT = 0;
		this.DMA_DECREMENT = 1;
		this.DMA_FIXED = 2;
		this.DMA_INCREMENT_RELOAD = 3;

		this.DMA_OFFSET = [1, -1, 0, 1];

		this.WAITSTATES = [0, 0, 2, 0, 0, 0, 0, 0, 4, 4, 4, 4, 4, 4, 4];
		this.WAITSTATES_32 = [0, 0, 5, 0, 0, 1, 1, 0, 7, 7, 9, 9, 13, 13, 8];
		this.WAITSTATES_SEQ = [0, 0, 2, 0, 0, 0, 0, 0, 2, 2, 4, 4, 8, 8, 4];
		this.WAITSTATES_SEQ_32 = [
			0,
			0,
			5,
			0,
			0,
			1,
			1,
			0,
			5,
			5,
			9,
			9,
			17,
			17,
			8
		];
		this.NULLWAIT = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

		for (var i = 15; i < 256; ++i) {
			this.WAITSTATES[i] = 0;
			this.WAITSTATES_32[i] = 0;
			this.WAITSTATES_SEQ[i] = 0;
			this.WAITSTATES_SEQ_32[i] = 0;
			this.NULLWAIT[i] = 0;
		}

		this.ROM_WS = [4, 3, 2, 8];
		this.ROM_WS_SEQ = [
			[2, 1],
			[4, 1],
			[8, 1]
		];

		this.ICACHE_PAGE_BITS = 8;
		this.PAGE_MASK = (2 << this.ICACHE_PAGE_BITS) - 1;

		this.bios = null;
	}
	mmap(region, object) {
		this.memory[region] = object;
	}
	clear() {
		var oldCartridge = this.cart;
		var oldCart =
			this.memory && this.memory[this.REGION_CART0];
		if (oldCart && oldCart.gpio && typeof oldCart.gpio.dispose === "function") {
			oldCart.gpio.dispose();
		}
		if (
			oldCartridge && oldCartridge.ereader &&
			typeof oldCartridge.ereader.dispose === "function"
		) {
			oldCartridge.ereader.dispose();
		}
		this.badMemory = new BadMemory(this, this.cpu);
		this.noSavedata = new NoSavedata();
		this.memory = [
			this.bios,
			this.badMemory,
			new MemoryBlock(this.SIZE_WORKING_RAM, 9),
			new MemoryBlock(this.SIZE_WORKING_IRAM, 7),
		null, // This is owned by GameBoyAdvanceIO
		null, // This is owned by GameBoyAdvancePalette
		null, // This is owned by GameBoyAdvanceVRAM
		null, // This is owned by GameBoyAdvanceOAM
			this.badMemory,
			this.badMemory,
			this.badMemory,
			this.badMemory,
			this.badMemory,
			this.badMemory,
			this.noSavedata,
			this.noSavedata // Unused
		];
		for (var i = 16; i < 256; ++i) {
			this.memory[i] = this.badMemory;
		}

		this.waitstates = this.WAITSTATES.slice(0);
		this.waitstatesSeq = this.WAITSTATES_SEQ.slice(0);
		this.waitstates32 = this.WAITSTATES_32.slice(0);
		this.waitstatesSeq32 = this.WAITSTATES_SEQ_32.slice(0);
		this.waitstatesPrefetch = this.WAITSTATES_SEQ.slice(0);
		this.waitstatesPrefetch32 = this.WAITSTATES_SEQ_32.slice(0);
		this.waitstates[this.REGION_CART_SRAM_MIRROR] = this.waitstates[
			this.REGION_CART_SRAM
		];
		this.waitstatesSeq[this.REGION_CART_SRAM_MIRROR] = this.waitstatesSeq[
			this.REGION_CART_SRAM
		];
		this.waitstates32[this.REGION_CART_SRAM_MIRROR] = this.waitstates32[
			this.REGION_CART_SRAM
		];
		this.waitstatesSeq32[this.REGION_CART_SRAM_MIRROR] = this.waitstatesSeq32[
			this.REGION_CART_SRAM
		];

		this.cart = null;
		this.save = null;

		this.DMA_REGISTER = [
			this.core.io.DMA0CNT_HI >> 1,
			this.core.io.DMA1CNT_HI >> 1,
			this.core.io.DMA2CNT_HI >> 1,
			this.core.io.DMA3CNT_HI >> 1
		];
	}
	freeze(forRestore) {
		var snapshotBuffer = function (buffer) {
			return forRestore ? buffer.slice(0) : Serializer.prefix(buffer);
		};
		var frost = {
			ram: snapshotBuffer(this.memory[this.REGION_WORKING_RAM].buffer),
			iram: snapshotBuffer(
				this.memory[this.REGION_WORKING_IRAM].buffer
			)
		};
		if (this.save instanceof SRAMSavedata) {
			frost.savedata = {
				type: "sram",
				data: snapshotBuffer(this.save.buffer)
			};
		} else if (this.save instanceof FlashSavedata) {
			var flashCycles = this.save.getCurrentCycle();
			var flashBusyRemaining =
				flashCycles !== null &&
				Number.isFinite(this.save.busyUntil) &&
				this.save.busyUntil > flashCycles
					? this.save.busyUntil - flashCycles
					: 0;
			frost.savedata = {
				type: "flash",
				data: snapshotBuffer(this.save.buffer),
				bank: this.save.bank === this.save.bank1 ? 1 : 0,
				idMode: this.save.idMode,
				first: this.save.first,
				second: this.save.second,
				command: this.save.command,
				pendingCommand: this.save.pendingCommand,
				pageWriteBytesRemaining: this.save.pageWriteBytesRemaining,
				busyRemaining: flashBusyRemaining,
				busySector: this.save.busySector,
				busyBank: this.save.busyBank
			};
		} else if (this.save instanceof EEPROMSavedata) {
			frost.savedata = {
				type: "eeprom",
				data: snapshotBuffer(this.save.buffer),
				realSize: this.save.realSize,
				exportSize: this.save.exportSize,
				writeAddress: this.save.writeAddress,
				readBitsRemaining: this.save.readBitsRemaining,
				readAddress: this.save.readAddress,
				command: this.save.command,
				commandBitsRemaining: this.save.commandBitsRemaining,
				busyRemaining: this.save.getEEPROMBusyRemaining()
			};
		}
		var cartView = this.memory[this.REGION_CART0];
		if (
			this.cart &&
			cartView &&
			cartView.gpio &&
			typeof cartView.gpio.freeze === "function"
		) {
			frost.cartridgeGPIO = cartView.gpio.freeze();
		}
		if (
			this.cart &&
			this.cart.tiltSensor &&
			typeof this.cart.tiltSensor.freeze === "function"
		) {
			frost.tiltSensor = this.cart.tiltSensor.freeze();
		}
		if (
			this.cart &&
			this.cart.ereader &&
			typeof this.cart.ereader.freeze === "function"
		) {
			frost.ereader = this.cart.ereader.freeze(forRestore);
		}
		if (this.bios) {
			frost.biosLastFetchedOpcode = this.bios.lastFetchedOpcode;
			frost.biosHLEStartupPending = this.bios.hleStartupPending;
			frost.biosHLEIRQHandoffPending = this.bios.hleIRQHandoffPending;
			frost.biosHLEIRQReturnPending = this.bios.hleIRQReturnPending;
		}
		return frost;
	}
	validateStateSnapshot(frost) {
		if (!frost || typeof frost !== "object") {
			throw new TypeError("Save-state memory data is missing");
		}
		var copyByteBuffer = function (value, label, expectedSize) {
			var view = null;
			var isArrayBuffer =
				value instanceof ArrayBuffer ||
				Object.prototype.toString.call(value) === "[object ArrayBuffer]";
			if (isArrayBuffer) {
				view = new Uint8Array(value);
			} else if (ArrayBuffer.isView(value)) {
				view = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
			}
			if (!view) {
				throw new TypeError("Save-state " + label + " is not a byte buffer");
			}
			if (view.byteLength !== expectedSize) {
				throw new RangeError("Save-state " + label + " has an unexpected size");
			}
			var copy = new Uint8Array(view.byteLength);
			copy.set(view);
			return copy.buffer;
		};
		var state = {
			ram: copyByteBuffer(
				frost.ram,
				"work RAM",
				this.memory[this.REGION_WORKING_RAM].buffer.byteLength
			),
			iram: copyByteBuffer(
				frost.iram,
				"internal RAM",
				this.memory[this.REGION_WORKING_IRAM].buffer.byteLength
			),
			hasSavedataSnapshot: Object.prototype.hasOwnProperty.call(
				frost,
				"savedata"
			),
			saveSnapshot: frost.savedata || null,
			expectedSaveType: this.save instanceof SRAMSavedata
				? "sram"
				: this.save instanceof FlashSavedata
					? "flash"
					: this.save instanceof EEPROMSavedata
					? "eeprom"
					: null,
			savedataBuffer: null,
			hasEReaderSnapshot: Object.prototype.hasOwnProperty.call(
				frost,
				"ereader"
			),
			eReaderSnapshot: frost.ereader || null,
			eReaderState: null,
			expectedEReader: this.cart && this.cart.ereader
		};
		if (state.hasEReaderSnapshot) {
			if (
				!state.expectedEReader ||
				!state.eReaderSnapshot ||
				typeof state.expectedEReader.validateState !== "function"
			) {
				throw new TypeError(
					"Save-state e-Reader data does not match the loaded cartridge"
				);
			}
			state.eReaderState = state.expectedEReader.validateState(
				state.eReaderSnapshot
			);
		}
		if (state.hasSavedataSnapshot) {
			if (
				!state.expectedSaveType ||
				!state.saveSnapshot ||
				state.saveSnapshot.type !== state.expectedSaveType
			) {
				throw new TypeError(
					"Save-state cartridge data does not match the loaded cartridge"
				);
			}
			state.savedataBuffer = copyByteBuffer(
				state.saveSnapshot.data,
				"cartridge data",
				this.save.buffer.byteLength
			);
		}
		return state;
	}
	defrost(frost, validatedState) {
		validatedState = validatedState || this.validateStateSnapshot(frost);
		var saveSnapshot = validatedState.saveSnapshot;
		var hasSavedataSnapshot = validatedState.hasSavedataSnapshot;
		var restoredSavedataState = false;
		var expectedSaveType = validatedState.expectedSaveType;

		// Validate cartridge data before replacing any live RAM. A damaged or
		// mismatched state must not restore CPU/video state while silently keeping
		// the newer battery save, which can make the two timelines disagree.
		this.memory[this.REGION_WORKING_RAM].replaceData(validatedState.ram);
		this.memory[this.REGION_WORKING_IRAM].replaceData(validatedState.iram);
		if (hasSavedataSnapshot) {
			this.save.replaceData(validatedState.savedataBuffer);
			restoredSavedataState = true;
			if (expectedSaveType === "flash") {
				var flash = this.save;
				flash.bank =
					saveSnapshot.bank === 1 && flash.bank1
						? flash.bank1
						: flash.bank0;
				flash.idMode = saveSnapshot.idMode === true;
				flash.first = validSavedataStateValue(
					saveSnapshot.first,
					0xff
				)
					? saveSnapshot.first
					: 0;
				flash.second = validSavedataStateValue(
					saveSnapshot.second,
					0xff
				)
					? saveSnapshot.second
					: 0;
				flash.command = validFlashCommand(flash, saveSnapshot.command)
					? saveSnapshot.command
					: 0;
				flash.pendingCommand = validFlashCommand(
					flash,
					saveSnapshot.pendingCommand
				)
					? saveSnapshot.pendingCommand
					: 0;
				flash.pageWriteBytesRemaining = validSavedataStateValue(
					saveSnapshot.pageWriteBytesRemaining,
					0x80
				)
					? saveSnapshot.pageWriteBytesRemaining
					: 0;
			} else if (expectedSaveType === "eeprom") {
				var eeprom = this.save;
				var realSize = saveSnapshot.realSize;
				eeprom.realSize =
					realSize === 0x200 || realSize === 0x2000 ? realSize : 0;
				eeprom.addressBits = eeprom.realSize
					? Math.log2(eeprom.realSize / 8)
					: 0;
				eeprom.exportSize =
					saveSnapshot.exportSize === 0x200 ||
					saveSnapshot.exportSize === 0x2000
						? saveSnapshot.exportSize
						: eeprom.realSize || eeprom.buffer.byteLength;
				eeprom.writeAddress = validSavedataStateValue(
					saveSnapshot.writeAddress,
					eeprom.buffer.byteLength * 8
				)
					? saveSnapshot.writeAddress
					: 0;
				eeprom.readBitsRemaining = validSavedataStateValue(
					saveSnapshot.readBitsRemaining,
					68
				)
					? saveSnapshot.readBitsRemaining
					: 0;
				eeprom.readAddress = validSavedataStateValue(
					saveSnapshot.readAddress,
					eeprom.buffer.byteLength * 8
				)
					? saveSnapshot.readAddress
					: 0;
				eeprom.command = validSavedataStateValue(
					saveSnapshot.command,
					eeprom.COMMAND_READ
				)
					? saveSnapshot.command
					: eeprom.COMMAND_NULL;
				eeprom.commandBitsRemaining = validSavedataStateValue(
					saveSnapshot.commandBitsRemaining,
					80
				)
					? saveSnapshot.commandBitsRemaining
					: 0;
				var eepromBusyRemaining = validSavedataStateValue(
					saveSnapshot.busyRemaining,
					eeprom.SETTLE_CYCLES
				)
					? saveSnapshot.busyRemaining
					: 0;
				eeprom.restoreEEPROMBusy(eepromBusyRemaining);
			}
			this.save.writePending = true;
		}
		var cartView = this.memory[this.REGION_CART0];
		if (this.cart && frost.cartridgeGPIO && cartView) {
			if (!cartView.gpio) {
				cartView.gpio = this.allocGPIO(cartView);
			}
			if (cartView.gpio && typeof cartView.gpio.defrost === "function") {
				cartView.gpio.defrost(frost.cartridgeGPIO);
			}
		}
		if (
			this.cart &&
			this.cart.tiltSensor &&
			frost.tiltSensor &&
			typeof this.cart.tiltSensor.defrost === "function"
		) {
			this.cart.tiltSensor.defrost(frost.tiltSensor);
		}
		if (this.cart && this.cart.ereader) {
			this.cart.ereader.defrost(validatedState.eReaderState);
		}
		if (this.save instanceof FlashSavedata) {
			// Restore only the remaining Flash busy window. Older snapshots have no
			// savedata state, so clear timers from operations after that snapshot.
			this.save.clearFlashBusy();
			var flash = this.save;
			var busyRemaining = saveSnapshot && saveSnapshot.busyRemaining;
			var busySector = saveSnapshot && saveSnapshot.busySector;
			var busyBank = saveSnapshot && saveSnapshot.busyBank;
			var cycles = flash.getCurrentCycle();
			var lastSector = (flash.buffer.byteLength >> 12) - 1;
			if (
				restoredSavedataState &&
				cycles !== null &&
				validSavedataStateValue(busyRemaining, flash.ERASE_SECTOR_CYCLES) &&
				busyRemaining > 0 &&
				(busySector === -1 ||
					validSavedataStateValue(busySector, lastSector)) &&
				(busyBank === 0 || (busyBank === 1 && flash.bank1))
			) {
				flash.busyUntil = cycles + busyRemaining;
				flash.busySector = busySector;
				flash.busyBank = busyBank;
				flash.lastObservedCycle = cycles;
			}
		}
		if (this.bios) {
			this.bios.lastFetchedOpcode =
				typeof frost.biosLastFetchedOpcode == "number"
					? frost.biosLastFetchedOpcode >>> 0
					: 0;
			this.bios.hleStartupPending =
				typeof frost.biosHLEStartupPending == "boolean"
					? frost.biosHLEStartupPending && !this.bios.real
					: false;
			this.bios.hleIRQHandoffPending =
				typeof frost.biosHLEIRQHandoffPending == "boolean"
					? frost.biosHLEIRQHandoffPending && !this.bios.real
					: false;
			this.bios.hleIRQReturnPending =
				typeof frost.biosHLEIRQReturnPending == "boolean"
					? frost.biosHLEIRQReturnPending && !this.bios.real
				: false;
		}
	}
	loadInstruction16(address) {
		if (this.bios && address >= 0 && address < this.SIZE_BIOS) {
			return this.bios.loadInstruction16(address);
		}
		return this.load16(address);
	}
	loadInstruction32(address) {
		if (this.bios && address >= 0 && address < this.SIZE_BIOS) {
			return this.bios.loadInstruction32(address);
		}
		return this.load32(address);
	}
	loadBios(bios, real) {
		this.bios = new BIOSView(bios);
		this.bios.real = !!real;
		this.bios.mmu = this;
		if (this.memory) {
			this.memory[this.REGION_BIOS] = this.bios;
		}
		if (this.cpu) {
			this.cpu.instruction = null;
			this.cpu.page = null;
			this.cpu.pageRegion = -1;
		}
	}
	isValidRom(rom) {
		if (
			!rom ||
			typeof rom.byteLength != "number" ||
			rom.byteLength < 0xc0 ||
			rom.byteLength > this.MAX_ROM_SIZE
		) {
			return false;
		}
		try {
			return new DataView(rom).getUint8(0xb2) == 0x96;
		} catch (error) {
			// Detached buffers and unsupported input types are invalid ROM data.
			return false;
		}
	}
	allocateCartridgeSaveData(cart, saveType) {
		var save = null;
		switch (saveType) {
			case "FLASH_V":
				save = new FlashSavedata(this.SIZE_CART_FLASH512, true, this);
				break;
			case "FLASH512_V":
				save = new FlashSavedata(this.SIZE_CART_FLASH512, false, this);
				break;
			case "FLASH1M_V":
				save = new FlashSavedata(this.SIZE_CART_FLASH1M, false, this);
				break;
			case "SRAM_V":
			case "SRAM_F_V":
				save = new SRAMSavedata(this.SIZE_CART_SRAM);
				break;
			case "SRAM512_V":
				save = new SRAMSavedata(0x200);
				break;
			case "EEPROM_V":
				save = new EEPROMSavedata(this.SIZE_CART_EEPROM, this);
				break;
			default:
				return false;
		}

		this.save = save;
		cart.saveType = saveType;
		if (save instanceof EEPROMSavedata) {
			this.memory[this.REGION_CART2 + 1] = save;
		} else {
			this.memory[this.REGION_CART_SRAM] = save;
			this.memory[this.REGION_CART_SRAM_MIRROR] = save;
		}
		return true;
	}
	detectCartridgeSaveType(saveType) {
		var cart = this.cart;
		if (!cart || !cart.autoDetectSaveType || this.save) {
			return false;
		}
		if (!this.allocateCartridgeSaveData(cart, saveType)) {
			return false;
		}
		cart.autoDetectSaveType = false;
		if (
			this.core &&
			typeof this.core.onCartridgeSavedataDetected === "function"
		) {
			try {
				this.core.onCartridgeSavedataDetected(saveType);
			} catch (error) {
				// A frontend notification must not interrupt a cartridge bus access.
			}
		}
		return true;
	}
	detectCartridgeSaveTypeFromSize(byteLength) {
		var cart = this.cart;
		if (!cart || !cart.autoDetectSaveType || !Number.isInteger(byteLength)) {
			return false;
		}
		var candidates = [
			[0x200, "EEPROM_V"],
			[0x2000, "EEPROM_V"],
			[0x8000, "SRAM_V"],
			[0x10000, "FLASH512_V"],
			[0x20000, "FLASH1M_V"]
		];
		for (var i = 0; i < candidates.length; ++i) {
			var expectedSize = candidates[i][0];
			if (
				byteLength === expectedSize ||
				(cart.hasGPIO && byteLength === expectedSize + 16)
			) {
				return this.detectCartridgeSaveType(candidates[i][1]);
			}
		}
		return false;
	}
	detectCartridgeSRAMAccess(region, offset, isWrite) {
		if (
			!this.cart ||
			!this.cart.autoDetectSaveType ||
			(region !== this.REGION_CART_SRAM &&
				region !== this.REGION_CART_SRAM_MIRROR)
		) {
			return false;
		}
		var saveType =
			isWrite &&
			region === this.REGION_CART_SRAM &&
			offset === this.BASE_CART_SRAM + 0x5555
			? "FLASH512_V"
			: "SRAM_V";
		return this.detectCartridgeSaveType(saveType);
	}
	loadRom(rom, process) {
		// Reject truncated or malformed inputs before changing any cartridge map.
		if (!this.isValidRom(rom)) {
			return null;
		}
		var cart = {
			title: null,
			code: null,
			maker: null,
			memory: rom,
			saveType: null,
			autoDetectSaveType: false,
			hasGPIO: false,
			hasEReader: false
		};

		var lo = new ROMView(rom);
		lo.mmu = this; // Needed for GPIO
		this.memory[this.REGION_CART0] = lo;
		this.memory[this.REGION_CART1] = lo;
		this.memory[this.REGION_CART2] = lo;

		if (rom.byteLength > 0x01000000) {
			var hi = new ROMView(rom, 0x01000000);
			this.memory[this.REGION_CART0 + 1] = hi;
			this.memory[this.REGION_CART1 + 1] = hi;
			this.memory[this.REGION_CART2 + 1] = hi;
		}

		if (process) {
			var name = "";
			for (var i = 0; i < 12; ++i) {
				var c = lo.loadU8(i + 0xa0);
				if (!c) {
					break;
				}
				name += String.fromCharCode(c);
			}
			cart.title = name;

			var code = "";
			for (var i = 0; i < 4; ++i) {
				var c = lo.loadU8(i + 0xac);
				if (!c) {
					break;
				}
				code += String.fromCharCode(c);
			}
			cart.code = code;

			var maker = "";
			for (var i = 0; i < 2; ++i) {
				var c = lo.loadU8(i + 0xb0);
				if (!c) {
					break;
				}
				maker += String.fromCharCode(c);
			}
			cart.maker = maker;
			cart.hasEReader = GBA_EREADER_PRODUCT_CODES.indexOf(cart.code) >= 0;

			// Find savedata type. Typed-array indexOf performs the long ROM scan in
			// native code instead of allocating a growing string for every byte.
			// Choose the earliest completed marker to preserve the old linear scan's
			// first-match behavior.
			var romBytes = new Uint8Array(rom);
			// Only cartridges with known GPIO hardware expose the ROM window as
			// registers; ordinary cartridge writes at 0xC4-0xC8 are ignored.
			cart.hasGPIO =
				GBA_GPIO_PRODUCT_CODES.indexOf(cart.code) >= 0 ||
				romContainsMarker(romBytes, "SIIRTC_V", 0xc0);
			var saveMarkerGroups = [
				{
					firstByte: 0x46,
					markers: ["FLASH_V", "FLASH512_V", "FLASH1M_V"]
				},
				{ firstByte: 0x53, markers: ["SRAM_V", "SRAM_F_V"] },
				{ firstByte: 0x45, markers: ["EEPROM_V"] }
			];
			var markerEnd = Infinity;
			for (
				var groupIndex = 0;
				groupIndex < saveMarkerGroups.length;
				++groupIndex
			) {
				var group = saveMarkerGroups[groupIndex];
				var minimumMarkerLength = Infinity;
				for (
					var markerIndex = 0;
					markerIndex < group.markers.length;
					++markerIndex
				) {
					minimumMarkerLength = Math.min(
						minimumMarkerLength,
						group.markers[markerIndex].length
					);
				}
				var position = romBytes.indexOf(group.firstByte, 0xe4);
				while (
					position >= 0 &&
					position + minimumMarkerLength < markerEnd &&
					position + minimumMarkerLength <= romBytes.length
				) {
					for (
						markerIndex = 0;
						markerIndex < group.markers.length;
						++markerIndex
					) {
						var marker = group.markers[markerIndex];
						if (position + marker.length > romBytes.length) {
							continue;
						}
						var matches = true;
						for (
							var byteIndex = 1;
							byteIndex < marker.length;
							++byteIndex
						) {
							if (
								romBytes[position + byteIndex] !=
								marker.charCodeAt(byteIndex)
							) {
								matches = false;
								break;
							}
						}
						if (matches) {
							var candidateEnd = position + marker.length;
						if (candidateEnd < markerEnd) {
							cart.saveType = marker;
							markerEnd = candidateEnd;
						}
						}
					}
					position = romBytes.indexOf(group.firstByte, position + 1);
				}
			}
			var hasSaveTypeOverride = Object.prototype.hasOwnProperty.call(
				GBA_SAVE_TYPE_OVERRIDES,
				cart.code
			);
			var forcedNoSave = false;
			if (hasSaveTypeOverride) {
				var saveTypeOverride = GBA_SAVE_TYPE_OVERRIDES[cart.code];
				cart.saveType = saveTypeOverride === "NONE" ? null : saveTypeOverride;
				forcedNoSave = saveTypeOverride === "NONE";
			} else if (cart.code.charAt(0) === "F") {
				// mGBA identifies the Classic NES Series by its F-prefixed product codes.
				cart.saveType = "EEPROM_V";
				}
				if (cart.saveType === "FLASH_V") {
					// Test ROMs and multicart images may carry a generic FLASH_V
					// marker before a more specific save-size marker.
					var hasMarker = function (marker) {
						var firstByte = marker.charCodeAt(0);
						var position = romBytes.indexOf(firstByte, markerEnd);
						while (position >= 0 && position + marker.length <= romBytes.length) {
							var matches = true;
							for (var markerIndex = 1; markerIndex < marker.length; ++markerIndex) {
								if (romBytes[position + markerIndex] != marker.charCodeAt(markerIndex)) {
									matches = false;
									break;
								}
							}
							if (matches) {
								return true;
							}
							position = romBytes.indexOf(firstByte, position + 1);
						}
						return false;
					};
					if (hasMarker("FLASH1M_V")) {
						cart.saveType = "FLASH1M_V";
					} else if (hasMarker("FLASH512_V")) {
						cart.saveType = "FLASH512_V";
					}
				}
				cart.autoDetectSaveType =
					!cart.saveType && !forcedNoSave && cart.code.charAt(0) !== "F";
				if (cart.saveType) {
					this.allocateCartridgeSaveData(cart, cart.saveType);
				}
			}

		// The e-Reader also maps cartridge ROM windows to its card scanner.
		if (
			cart.hasEReader &&
			typeof GameBoyAdvanceEReader === "function"
		) {
			cart.ereader = new GameBoyAdvanceEReader(this);
		}

		if (
			cart.code === "KYGJ" ||
			cart.code === "KYGE" ||
			cart.code === "KYGP" ||
			cart.code === "KHPJ"
		) {
			if (typeof GameBoyAdvanceTiltSensor === "function") {
				cart.tiltSensor = new GameBoyAdvanceTiltSensor(
					this.core && this.core.keypad
				);
			}
		}
		this.cart = cart;
		return cart;
	}
	queueEReaderCard(data) {
		return !!(
			this.cart &&
			this.cart.ereader &&
			this.cart.ereader.queueCard(data)
		);
	}
	loadSavedata(save) {
		if (!this.save) {
			throw new Error("No cartridge save memory is available");
		}
		var input;
		if (Object.prototype.toString.call(save) == "[object ArrayBuffer]") {
			input = new Uint8Array(save);
		} else if (ArrayBuffer.isView(save)) {
			input = new Uint8Array(save.buffer, save.byteOffset, save.byteLength);
		} else {
			throw new TypeError("Savedata must be an ArrayBuffer or byte array");
		}

		var expectedSize = this.save.buffer.byteLength;
		var isValidSmallEEPROM =
			this.save instanceof EEPROMSavedata &&
			input.byteLength == 0x200 &&
			(this.save.realSize == 0 || this.save.realSize == 0x200);
		if (
			!input.byteLength ||
			(input.byteLength < expectedSize && !isValidSmallEEPROM)
		) {
			throw new RangeError(
				"Savedata is too small for this cartridge's " + expectedSize +
				" byte save memory"
			);
		}

		var normalized = new ArrayBuffer(expectedSize);
		var normalizedBytes = new Uint8Array(normalized);
		normalizedBytes.fill(0xff);
		normalizedBytes.set(input.subarray(0, expectedSize));
		this.save.replaceData(normalized);
		if (this.save instanceof EEPROMSavedata) {
			// Preserve the actual .sav size when known. The allocated EEPROM bus
			// backing is always 8 KiB, even for 512-byte EEPROM cartridges.
			var detectedEEPROMSize = this.save.realSize;
			this.save.exportSize =
				detectedEEPROMSize == 0x200 || detectedEEPROMSize == expectedSize
					? detectedEEPROMSize
					: isValidSmallEEPROM
						? 0x200
						: expectedSize;
		}
		// Loading an external save must also make it eligible for browser
		// persistence, including when the player pauses before the next write.
		if (typeof this.save.writePending == "boolean") {
			this.save.writePending = true;
		}
		if (
			input.byteLength != expectedSize &&
			!isValidSmallEEPROM &&
			this.core &&
			typeof this.core.WARN == "function"
		) {
			this.core.WARN(
				"Savedata size " + input.byteLength +
				" bytes does not match this cartridge's " + expectedSize +
				" byte save memory; data was padded or truncated"
			);
		}
	}
	normalizeMemoryOffset(region, offset) {
		offset &= this.OFFSET_MASK;
		if (region == this.REGION_VRAM) {
			// VRAM's 128 KiB mirror maps its upper 32 KiB onto 0x10000-0x17FFF.
			offset &= 0x0001ffff;
			if (offset >= this.SIZE_VRAM) {
				offset -= 0x00008000;
			}
		} else if (region == this.REGION_OAM) {
			offset &= this.SIZE_OAM - 1;
		}
		return offset;
	}
	getEReader() {
		return this.cart && this.cart.ereader;
	}
	isEReaderBusAddress(offset) {
		return (offset & 0x0dfc0000) >= 0x0df80000;
	}
	isEReaderFlashAddress(offset) {
		return (offset & 0x0e00ff80) === 0x0e00ff80;
	}
	load8(offset) {
		var region = offset >>> this.BASE_OFFSET;
		this.detectCartridgeSRAMAccess(region, offset, false);
		var eReader = this.getEReader();
		if (
			(region === this.REGION_CART_SRAM ||
				region === this.REGION_CART_SRAM_MIRROR) &&
			eReader &&
			this.isEReaderFlashAddress(offset)
		) {
			return (eReader.readFlash(offset) << 24) >> 24;
		}
		var tiltSensor = this.getTiltSensor(region);
		if (tiltSensor) {
			var tiltValue = tiltSensor.read(
				this.normalizeMemoryOffset(region, offset)
			);
			if (tiltValue !== null) {
				return (tiltValue << 24) >> 24;
			}
		}
		return this.memory[region].load8(
			this.normalizeMemoryOffset(region, offset)
		);
	}
	load16(offset) {
		var region = offset >>> this.BASE_OFFSET;
		this.detectCartridgeSRAMAccess(region, offset, false);
		if (offset & 1) {
			// ARM7TDMI implements an odd-address LDRSH as an LDRSB.
			return this.load8(offset);
		}
		var eReader = this.getEReader();
		if (
			region === this.REGION_CART2 + 1 &&
			eReader &&
			this.isEReaderBusAddress(offset)
		) {
			return (eReader.read(offset) << 16) >> 16;
		}
		if (
			(region === this.REGION_CART_SRAM ||
				region === this.REGION_CART_SRAM_MIRROR) &&
			eReader &&
			this.isEReaderFlashAddress(offset)
		) {
			var flashValue = eReader.readFlash(offset);
			return ((flashValue | (flashValue << 8)) << 16) >> 16;
		}
		var alignedOffset = this.normalizeMemoryOffset(
			region,
			offset & 0x00fffffe
		);
		var tiltSensor = this.getTiltSensor(region);
		if (tiltSensor) {
			var tiltValue = tiltSensor.read(alignedOffset);
			if (tiltValue !== null) {
				return (tiltValue | (tiltValue << 8)) << 16 >> 16;
			}
		}
		return this.memory[region].load16(alignedOffset);
	}
	load32(offset) {
		var region = offset >>> this.BASE_OFFSET;
		this.detectCartridgeSRAMAccess(region, offset, false);
		var eReader = this.getEReader();
		if (
			region === this.REGION_CART2 + 1 &&
			eReader &&
			this.isEReaderBusAddress(offset)
		) {
			var aligned = offset & 0x00fffffc;
			var cartWord = eReader.read(aligned) | (eReader.read(aligned + 2) << 16);
			var cartRotate = (offset & 3) << 3;
			return (cartWord >>> cartRotate) | (cartWord << (32 - cartRotate));
		}
		if (
			(region === this.REGION_CART_SRAM ||
				region === this.REGION_CART_SRAM_MIRROR) &&
			eReader &&
			this.isEReaderFlashAddress(offset)
		) {
			var flashWord = eReader.readFlash(offset);
			return (flashWord * 0x01010101) | 0;
		}
		var maskedOffset = this.normalizeMemoryOffset(region, offset);
		var tiltSensor = this.getTiltSensor(region);
		if (tiltSensor) {
			var tiltValue = tiltSensor.read(maskedOffset);
			if (tiltValue !== null) {
				return (tiltValue * 0x01010101) | 0;
			}
		}
		return this.memory[region].load32(maskedOffset);
	}
	loadU8(offset) {
		var region = offset >>> this.BASE_OFFSET;
		this.detectCartridgeSRAMAccess(region, offset, false);
		var eReader = this.getEReader();
		if (
			(region === this.REGION_CART_SRAM ||
				region === this.REGION_CART_SRAM_MIRROR) &&
		eReader &&
		this.isEReaderFlashAddress(offset)
		) {
			return eReader.readFlash(offset);
		}
		var maskedOffset = this.normalizeMemoryOffset(region, offset);
		var tiltSensor = this.getTiltSensor(region);
		if (tiltSensor) {
			var tiltValue = tiltSensor.read(maskedOffset);
			if (tiltValue !== null) {
				return tiltValue;
			}
		}
		return this.memory[region].loadU8(maskedOffset);
	}
	loadU16(offset) {
		var region = offset >>> this.BASE_OFFSET;
		this.detectCartridgeSRAMAccess(region, offset, false);
		var eReader = this.getEReader();
		if (
			region === this.REGION_CART2 + 1 &&
			eReader &&
			this.isEReaderBusAddress(offset)
		) {
			var cartValue = eReader.read(offset & 0xfffffffe);
			var cartRotate = (offset & 1) << 3;
			return (cartValue >>> cartRotate) | (cartValue << (32 - cartRotate));
		}
		if (
			(region === this.REGION_CART_SRAM ||
				region === this.REGION_CART_SRAM_MIRROR) &&
			eReader &&
			this.isEReaderFlashAddress(offset)
		) {
			var flashValue = eReader.readFlash(offset);
			flashValue |= flashValue << 8;
			var flashRotate = (offset & 1) << 3;
			return (flashValue >>> flashRotate) | (flashValue << (32 - flashRotate));
		}
		var saveRegion =
			region == this.REGION_CART_SRAM ||
			region == this.REGION_CART_SRAM_MIRROR;
		var readOffset = saveRegion ? offset : offset & 0x00fffffe;
		var maskedOffset = this.normalizeMemoryOffset(region, readOffset);
		var tiltSensor = this.getTiltSensor(region);
		var value = tiltSensor && tiltSensor.read(maskedOffset);
		if (value === null || value === undefined) {
			value = this.memory[region].loadU16(maskedOffset);
		} else {
			value |= value << 8;
		}
		// GBA LDRH keeps the odd-address bus rotation in bits 0-7 and 24-31.
		var rotate = (offset & 1) << 3;
		return (value >>> rotate) | (value << (32 - rotate));
	}
	store8(offset, value) {
		var region = offset >>> this.BASE_OFFSET;
		this.detectCartridgeSRAMAccess(region, offset, true);
		var eReader = this.getEReader();
		if (
			(region === this.REGION_CART_SRAM ||
				region === this.REGION_CART_SRAM_MIRROR) &&
			eReader &&
			this.isEReaderFlashAddress(offset)
		) {
			eReader.writeFlash(offset, value);
			return;
		}
		var maskedOffset = this.normalizeMemoryOffset(region, offset);
		var tiltSensor = this.getTiltSensor(region);
		if (tiltSensor && tiltSensor.write(maskedOffset, value)) {
			return;
		}
		var memory = this.memory[region];
		memory.store8(maskedOffset, value);
		memory.invalidatePage(maskedOffset);
	}
	store16(offset, value) {
		var region = offset >>> this.BASE_OFFSET;
		var eReader = this.getEReader();
		if (
			region === this.REGION_CART2 + 1 &&
			eReader &&
			this.isEReaderBusAddress(offset)
		) {
			eReader.write(offset & 0xfffffffe, value);
			return;
		}
		if (region === this.REGION_CART2 + 1) {
			this.detectCartridgeSaveType("EEPROM_V");
		} else {
			this.detectCartridgeSRAMAccess(region, offset, true);
		}
		if (
			(region === this.REGION_CART_SRAM ||
				region === this.REGION_CART_SRAM_MIRROR) &&
			eReader &&
			this.isEReaderFlashAddress(offset)
		) {
			eReader.writeFlash(offset, value >>> ((offset & 1) << 3));
			return;
		}
		var saveRegion =
			region == this.REGION_CART_SRAM ||
			region == this.REGION_CART_SRAM_MIRROR;
		var maskedOffset = this.normalizeMemoryOffset(
			region,
			saveRegion ? offset : offset & 0x00fffffe
		);
		var tiltSensor = this.getTiltSensor(region);
		if (tiltSensor && tiltSensor.write(maskedOffset, value)) {
			return;
		}
		var memory = this.memory[region];
		memory.store16(maskedOffset, value);
		memory.invalidatePage(maskedOffset);
	}
	store32(offset, value) {
		var region = offset >>> this.BASE_OFFSET;
		var eReader = this.getEReader();
		if (
			region === this.REGION_CART2 + 1 &&
			eReader &&
			this.isEReaderBusAddress(offset)
		) {
			var aligned = offset & 0x00fffffc;
			eReader.write(aligned, value & 0xffff);
			eReader.write(aligned + 2, value >>> 16);
			return;
		}
		if (region === this.REGION_CART2 + 1) {
			this.detectCartridgeSaveType("EEPROM_V");
		} else {
			this.detectCartridgeSRAMAccess(region, offset, true);
		}
		if (
			(region === this.REGION_CART_SRAM ||
				region === this.REGION_CART_SRAM_MIRROR) &&
			eReader &&
			this.isEReaderFlashAddress(offset)
		) {
			eReader.writeFlash(offset, value >>> ((offset & 3) << 3));
			return;
		}
		var saveRegion =
			region == this.REGION_CART_SRAM ||
			region == this.REGION_CART_SRAM_MIRROR;
		var maskedOffset = this.normalizeMemoryOffset(
			region,
			saveRegion ? offset : offset & 0x00fffffc
		);
		var tiltSensor = this.getTiltSensor(region);
		if (tiltSensor && tiltSensor.write(maskedOffset, value)) {
			return;
		}
		var memory = this.memory[region];
		memory.store32(maskedOffset, value);
		memory.invalidatePage(maskedOffset);
		memory.invalidatePage(maskedOffset + 2);
	}
	getTiltSensor(region) {
		if (
			region !== this.REGION_CART_SRAM &&
			region !== this.REGION_CART_SRAM_MIRROR
		) {
			return null;
		}
		return this.cart && this.cart.tiltSensor;
	}
	waitPrefetch(memory) {
		this.cpu.cycles +=
			1 + this.waitstatesPrefetch[memory >>> this.BASE_OFFSET];
	}
	waitPrefetch32(memory) {
		this.cpu.cycles +=
			1 + this.waitstatesPrefetch32[memory >>> this.BASE_OFFSET];
	}
	wait(memory) {
		this.cpu.cycles += 1 + this.waitstates[memory >>> this.BASE_OFFSET];
	}
	wait32(memory) {
		this.cpu.cycles += 1 + this.waitstates32[memory >>> this.BASE_OFFSET];
	}
	waitSeq(memory) {
		this.cpu.cycles += 1 + this.waitstatesSeq[memory >>> this.BASE_OFFSET];
	}
	waitSeq32(memory) {
		this.cpu.cycles +=
			1 + this.waitstatesSeq32[memory >>> this.BASE_OFFSET];
	}
	waitMul(rs) {
		if ((rs & 0xffffff00) == 0xffffff00 || !(rs & 0xffffff00)) {
			this.cpu.cycles += 1;
		} else if ((rs & 0xffff0000) == 0xffff0000 || !(rs & 0xffff0000)) {
			this.cpu.cycles += 2;
		} else if ((rs & 0xff000000) == 0xff000000 || !(rs & 0xff000000)) {
			this.cpu.cycles += 3;
		} else {
			this.cpu.cycles += 4;
		}
	}
	waitMulti32(memory, seq) {
		this.cpu.cycles += 1 + this.waitstates32[memory >>> this.BASE_OFFSET];
		this.cpu.cycles +=
			(1 + this.waitstatesSeq32[memory >>> this.BASE_OFFSET]) * (seq - 1);
	}
	addressToPage(region, address) {
		var memory = this.memory[region];
		if (!memory) {
			memory = this.memory[region] = new BadMemory(this, this.cpu);
		}
		if (memory.ICACHE_PAGE_BITS === undefined) {
			memory.ICACHE_PAGE_BITS = this.ICACHE_PAGE_BITS;
			memory.PAGE_MASK = (2 << memory.ICACHE_PAGE_BITS) - 1;
		}
		if (!memory.icache) {
			memory.icache = [];
		}
		return address >> (memory.ICACHE_PAGE_BITS + 1);
	}
	accessPage(region, pageId) {
		var memory = this.memory[region];
		var page = memory.icache[pageId];
		if (!page || page.invalid) {
			page = {
				thumb: new Array(1 << memory.ICACHE_PAGE_BITS),
				arm: new Array(1 << (memory.ICACHE_PAGE_BITS - 1)),
				invalid: false
			};
			memory.icache[pageId] = page;
		}
		return page;
	}
	scheduleDma(number, info) {
		// Game Pak DRQ is an external cartridge request, not a timing mode.
		// No cartridge DREQ source is wired into this emulator, so leave DMA3
		// armed instead of starting it on an unrelated timing event.
		if (number === 3 && info.drq) {
			return;
		}
		switch (info.timing) {
			case this.DMA_TIMING_NOW:
				this.serviceDma(number, info);
				break;
			case this.DMA_TIMING_HBLANK:
				// Handled implicitly
				break;
			case this.DMA_TIMING_VBLANK:
				// Handled implicitly
				break;
			case this.DMA_TIMING_CUSTOM:
				switch (number) {
					case 0:
						this.core.WARN("Discarding invalid DMA0 scheduling");
						break;
					case 1:
					case 2:
						this.cpu.irq.audio.scheduleFIFODma(number, info);
						break;
					case 3:
						// Video-capture DMA is triggered by the PPU at each eligible
						// scanline. It remains armed here until that event arrives.
						break;
				}
		}
	}
	runHblankDmas(eventCycle) {
		var dma;
		if (eventCycle === undefined) {
			eventCycle = this.cpu.cycles;
		}
		var nextDmaCycle = eventCycle;
		for (var i = 0; i < this.cpu.irq.dma.length; ++i) {
			dma = this.cpu.irq.dma[i];
			if (
				dma.enable &&
				!(i === 3 && dma.drq) &&
				dma.timing == this.DMA_TIMING_HBLANK &&
				(!dma.busyUntil || dma.busyUntil <= eventCycle)
			) {
				this.serviceDma(i, dma, nextDmaCycle);
				nextDmaCycle = Math.max(nextDmaCycle, dma.busyUntil);
			}
		}
	}
	runVblankDmas(eventCycle) {
		var dma;
		if (eventCycle === undefined) {
			eventCycle = this.cpu.cycles;
		}
		var nextDmaCycle = eventCycle;
		for (var i = 0; i < this.cpu.irq.dma.length; ++i) {
			dma = this.cpu.irq.dma[i];
			if (
				dma.enable &&
				!(i === 3 && dma.drq) &&
				dma.timing == this.DMA_TIMING_VBLANK &&
				(!dma.busyUntil || dma.busyUntil <= eventCycle)
			) {
				this.serviceDma(i, dma, nextDmaCycle);
				nextDmaCycle = Math.max(nextDmaCycle, dma.busyUntil);
			}
		}
	}
	runDisplayStartDma(eventCycle, vcount) {
		if (eventCycle === undefined) {
			eventCycle = this.cpu.cycles;
		}
		var video = this.core && this.core.video;
		var dma = this.cpu.irq.dma[3];
		if (
			!video ||
			!Number.isInteger(vcount) ||
			vcount < 2 ||
			vcount >= video.VERTICAL_PIXELS + 2 ||
			!dma ||
			!dma.enable ||
			dma.drq ||
			dma.timing != this.DMA_TIMING_CUSTOM ||
			(dma.busyUntil && dma.busyUntil > eventCycle)
		) {
			return;
		}
		this.serviceDma(3, dma, eventCycle);
		// DMA3 video capture covers scanlines 2 through 161 inclusive. Its
		// enable flag is cleared when the final scanline transfer completes.
		if (vcount === video.VERTICAL_PIXELS + 1 && dma.enable) {
			dma.enable = false;
			var io = this.memory[this.REGION_IO];
			io.registers[this.DMA_REGISTER[3]] &= 0x7fe0;
		}
	}
	serviceDma(number, info, startCycle) {
		if (!info.enable) {
			// There was a DMA scheduled that got canceled
			return;
		}

		var width = info.width;
		var sourceOffset = this.DMA_OFFSET[info.srcControl] * width;
		var destOffset = this.DMA_OFFSET[info.dstControl] * width;
		var wordsRemaining = info.nextCount;
		var sourceAddress = info.nextSource >>> 0;
		var destAddress = info.nextDest >>> 0;
		var dmaLatch = Number.isFinite(info.latch) ? info.latch >>> 0 : 0;
		info.latch = dmaLatch;
		if (width == 4) {
			sourceAddress &= 0xfffffffc;
			destAddress &= 0xfffffffc;
		} else if (width == 2) {
			sourceAddress &= 0xfffffffe;
			destAddress &= 0xfffffffe;
		}
		var sourceStartAddress = sourceAddress;
		var destStartAddress = destAddress;
		var source = sourceAddress & this.OFFSET_MASK;
		var dest = destAddress & this.OFFSET_MASK;
		var sourceRegion = sourceAddress >>> this.BASE_OFFSET;
		var destRegion = destAddress >>> this.BASE_OFFSET;
		var sourceBlock = this.memory[sourceRegion];
		var destBlock = this.memory[destRegion];
		var transferCount = wordsRemaining;
		var sourceLastAddress =
			(sourceStartAddress + Math.max(0, transferCount - 1) * sourceOffset) >>> 0;
		var destLastAddress =
			(destStartAddress + Math.max(0, transferCount - 1) * destOffset) >>> 0;
		// The fast path below holds one memory object for the entire transfer.
		// DMA addresses can cross a 16 MiB bus region, where the mapped object
		// changes (for example, EWRAM to IWRAM). Use MMU accesses for those rare
		// transfers so each halfword/word is resolved against its actual region.
		var crossesRegion =
			(sourceAddress >>> this.BASE_OFFSET) !==
				(sourceLastAddress >>> this.BASE_OFFSET) ||
			(destAddress >>> this.BASE_OFFSET) !==
				(destLastAddress >>> this.BASE_OFFSET);
		// DMA has a three-cycle startup delay and two setup cycles before the
		// first non-sequential bus accesses.
		var transferCycles = transferCount ? 5 : 0;
		var transferStartCycle =
			startCycle === undefined ? this.cpu.cycles : startCycle;
		var sourceView = null;
		var destView = null;
		var sourceMask = 0xffffffff;
		var destMask = 0xffffffff;
		var word;

		if (transferCount) {
			var waitstates = width == 4 ? this.waitstates32 : this.waitstates;
			var waitstatesSeq = width == 4 ? this.waitstatesSeq32 : this.waitstatesSeq;
			var cycleSource = sourceStartAddress;
			var cycleDest = destStartAddress;
			for (var i = 0; i < transferCount; ++i) {
				var cycleSourceRegion = cycleSource >>> this.BASE_OFFSET;
				var cycleDestRegion = cycleDest >>> this.BASE_OFFSET;
				var waitTable = i ? waitstatesSeq : waitstates;
				transferCycles +=
					waitTable[cycleSourceRegion] + waitTable[cycleDestRegion];
				cycleSource += sourceOffset;
				cycleDest += destOffset;
			}
		}

		if (
			!crossesRegion &&
			transferCount &&
			destBlock &&
			destBlock.ICACHE_PAGE_BITS !== undefined
		) {
			var cachePageShift = destBlock.ICACHE_PAGE_BITS + 1;
			var firstDestAddress =
				Math.min(destStartAddress, destLastAddress) & this.OFFSET_MASK;
			var lastDestAddress =
				Math.max(destStartAddress, destLastAddress) & this.OFFSET_MASK;
			var firstPage = firstDestAddress >> cachePageShift;
			var lastPage =
				(lastDestAddress + width - 1) >> cachePageShift;
			for (var page = firstPage; page <= lastPage; ++page) {
				destBlock.invalidatePage(page << cachePageShift);
			}
		}

		if (
			destRegion == this.REGION_WORKING_RAM ||
			destRegion == this.REGION_WORKING_IRAM
		) {
			destView = destBlock.view;
			destMask = destBlock.mask;
		}

		if (
			sourceRegion == this.REGION_WORKING_RAM ||
			sourceRegion == this.REGION_WORKING_IRAM
		) {
			sourceView = sourceBlock.view;
			sourceMask = sourceBlock.mask;
		}

		if (crossesRegion || sourceAddress < this.BASE_WORKING_RAM) {
			while (wordsRemaining--) {
				if (sourceAddress >= this.BASE_WORKING_RAM) {
					word =
						width == 4
							? this.load32(sourceAddress)
							: this.loadU16(sourceAddress);
					dmaLatch =
						width == 4
							? word >>> 0
							: ((word & 0xffff) * 0x10001) >>> 0;
					info.latch = dmaLatch;
				} else {
					word =
						width == 4
							? dmaLatch | 0
							: (destAddress & 2)
								? dmaLatch >>> 16
								: dmaLatch & 0xffff;
				}
				if (width == 4) {
					this.store32(destAddress, word);
				} else {
					this.store16(destAddress, word);
				}
				sourceAddress = (sourceAddress + sourceOffset) >>> 0;
				destAddress = (destAddress + destOffset) >>> 0;
			}
			source = sourceAddress & this.OFFSET_MASK;
			dest = destAddress & this.OFFSET_MASK;
			sourceRegion = sourceAddress >>> this.BASE_OFFSET;
			destRegion = destAddress >>> this.BASE_OFFSET;
		} else if (sourceBlock && destBlock) {
			if (sourceView && destView) {
				if (width == 4) {
					source &= 0xfffffffc;
					dest &= 0xfffffffc;
					while (wordsRemaining--) {
						word = sourceView.getInt32(source & sourceMask, true);
						destView.setInt32(dest & destMask, word, true);
						source += sourceOffset;
						dest += destOffset;
					}
				} else {
					while (wordsRemaining--) {
						word = sourceView.getUint16(source & sourceMask, true);
						destView.setUint16(dest & destMask, word, true);
						source += sourceOffset;
						dest += destOffset;
					}
				}
			} else if (sourceView) {
				if (width == 4) {
					source &= 0xfffffffc;
					dest &= 0xfffffffc;
					while (wordsRemaining--) {
						word = sourceView.getInt32(source & sourceMask, true);
						destBlock.store32(
							this.normalizeMemoryOffset(destRegion, dest),
							word
						);
						source += sourceOffset;
						dest += destOffset;
					}
				} else {
					while (wordsRemaining--) {
						word = sourceView.getUint16(source & sourceMask, true);
						destBlock.store16(
							this.normalizeMemoryOffset(destRegion, dest),
							word
						);
						source += sourceOffset;
						dest += destOffset;
					}
				}
			} else {
				if (width == 4) {
					source &= 0xfffffffc;
					dest &= 0xfffffffc;
					while (wordsRemaining--) {
						word = sourceBlock.load32(
							this.normalizeMemoryOffset(sourceRegion, source)
						);
						destBlock.store32(
							this.normalizeMemoryOffset(destRegion, dest),
							word
						);
						source += sourceOffset;
						dest += destOffset;
					}
				} else {
					while (wordsRemaining--) {
						word = sourceBlock.loadU16(
							this.normalizeMemoryOffset(sourceRegion, source)
						);
						destBlock.store16(
							this.normalizeMemoryOffset(destRegion, dest),
							word
						);
						source += sourceOffset;
						dest += destOffset;
					}
				}
			}
			if (transferCount && sourceStartAddress >= this.BASE_WORKING_RAM) {
				info.latch =
					width == 4
						? word >>> 0
						: ((word & 0xffff) * 0x10001) >>> 0;
			}
		} else {
			this.core.WARN("Invalid DMA");
		}

		if (info.doIrq) {
			info.nextIRQ = transferStartCycle + transferCycles;
		}
		info.busyUntil = transferStartCycle + transferCycles;
		// DMA owns the bus for the whole transfer. Its data is copied above as a
		// single operation, but the CPU and hardware clocks must still spend the
		// corresponding non-sequential and sequential bus cycles.
		this.cpu.cycles += Math.max(
			0,
			transferStartCycle + transferCycles - this.cpu.cycles
		);

		info.nextSource =
			(sourceStartAddress + sourceOffset * transferCount) >>> 0;
		info.nextDest =
			(destStartAddress + destOffset * transferCount) >>> 0;
		info.nextCount = wordsRemaining;

		// Immediate DMA has no later start condition to wait for. The hardware
		// treats Repeat as ineffective for this timing mode; rescheduling it here
		// would synchronously recurse forever through scheduleDma/serviceDma.
		if (!info.repeat || info.timing == this.DMA_TIMING_NOW) {
			info.enable = false;

			// Clear the enable bit in memory
			var io = this.memory[this.REGION_IO];
			io.registers[this.DMA_REGISTER[number]] &= 0x7fe0;
		} else {
			info.nextCount = info.count;
			if (info.dstControl == this.DMA_INCREMENT_RELOAD) {
				info.nextDest = info.dest;
			}
			this.scheduleDma(number, info);
		}
	}
	adjustTimings(word) {
		var sram = word & 0x0003;
		var ws0 = (word & 0x000c) >> 2;
		var ws0seq = (word & 0x0010) >> 4;
		var ws1 = (word & 0x0060) >> 5;
		var ws1seq = (word & 0x0080) >> 7;
		var ws2 = (word & 0x0300) >> 8;
		var ws2seq = (word & 0x0400) >> 10;
		var prefetch = word & 0x4000;

		this.waitstates[this.REGION_CART_SRAM] = this.ROM_WS[sram];
		this.waitstatesSeq[this.REGION_CART_SRAM] = this.ROM_WS[sram];
		this.waitstates32[this.REGION_CART_SRAM] = this.ROM_WS[sram];
		this.waitstatesSeq32[this.REGION_CART_SRAM] = this.ROM_WS[sram];
		this.waitstates[this.REGION_CART_SRAM_MIRROR] = this.ROM_WS[sram];
		this.waitstatesSeq[this.REGION_CART_SRAM_MIRROR] = this.ROM_WS[sram];
		this.waitstates32[this.REGION_CART_SRAM_MIRROR] = this.ROM_WS[sram];
		this.waitstatesSeq32[this.REGION_CART_SRAM_MIRROR] = this.ROM_WS[sram];

		this.waitstates[this.REGION_CART0] = this.waitstates[
			this.REGION_CART0 + 1
		] = this.ROM_WS[ws0];
		this.waitstates[this.REGION_CART1] = this.waitstates[
			this.REGION_CART1 + 1
		] = this.ROM_WS[ws1];
		this.waitstates[this.REGION_CART2] = this.waitstates[
			this.REGION_CART2 + 1
		] = this.ROM_WS[ws2];

		this.waitstatesSeq[this.REGION_CART0] = this.waitstatesSeq[
			this.REGION_CART0 + 1
		] = this.ROM_WS_SEQ[0][ws0seq];
		this.waitstatesSeq[this.REGION_CART1] = this.waitstatesSeq[
			this.REGION_CART1 + 1
		] = this.ROM_WS_SEQ[1][ws1seq];
		this.waitstatesSeq[this.REGION_CART2] = this.waitstatesSeq[
			this.REGION_CART2 + 1
		] = this.ROM_WS_SEQ[2][ws2seq];

		this.waitstates32[this.REGION_CART0] = this.waitstates32[
			this.REGION_CART0 + 1
		] =
			this.waitstates[this.REGION_CART0] +
			1 +
			this.waitstatesSeq[this.REGION_CART0];
		this.waitstates32[this.REGION_CART1] = this.waitstates32[
			this.REGION_CART1 + 1
		] =
			this.waitstates[this.REGION_CART1] +
			1 +
			this.waitstatesSeq[this.REGION_CART1];
		this.waitstates32[this.REGION_CART2] = this.waitstates32[
			this.REGION_CART2 + 1
		] =
			this.waitstates[this.REGION_CART2] +
			1 +
			this.waitstatesSeq[this.REGION_CART2];

		this.waitstatesSeq32[this.REGION_CART0] = this.waitstatesSeq32[
			this.REGION_CART0 + 1
		] = 2 * this.waitstatesSeq[this.REGION_CART0] + 1;
		this.waitstatesSeq32[this.REGION_CART1] = this.waitstatesSeq32[
			this.REGION_CART1 + 1
		] = 2 * this.waitstatesSeq[this.REGION_CART1] + 1;
		this.waitstatesSeq32[this.REGION_CART2] = this.waitstatesSeq32[
			this.REGION_CART2 + 1
		] = 2 * this.waitstatesSeq[this.REGION_CART2] + 1;

		if (prefetch) {
			this.waitstatesPrefetch[
				this.REGION_CART0
			] = this.waitstatesPrefetch[this.REGION_CART0 + 1] = 0;
			this.waitstatesPrefetch[
				this.REGION_CART1
			] = this.waitstatesPrefetch[this.REGION_CART1 + 1] = 0;
			this.waitstatesPrefetch[
				this.REGION_CART2
			] = this.waitstatesPrefetch[this.REGION_CART2 + 1] = 0;

			this.waitstatesPrefetch32[
				this.REGION_CART0
			] = this.waitstatesPrefetch32[this.REGION_CART0 + 1] = 0;
			this.waitstatesPrefetch32[
				this.REGION_CART1
			] = this.waitstatesPrefetch32[this.REGION_CART1 + 1] = 0;
			this.waitstatesPrefetch32[
				this.REGION_CART2
			] = this.waitstatesPrefetch32[this.REGION_CART2 + 1] = 0;
		} else {
			this.waitstatesPrefetch[
				this.REGION_CART0
			] = this.waitstatesPrefetch[
				this.REGION_CART0 + 1
			] = this.waitstatesSeq[this.REGION_CART0];
			this.waitstatesPrefetch[
				this.REGION_CART1
			] = this.waitstatesPrefetch[
				this.REGION_CART1 + 1
			] = this.waitstatesSeq[this.REGION_CART1];
			this.waitstatesPrefetch[
				this.REGION_CART2
			] = this.waitstatesPrefetch[
				this.REGION_CART2 + 1
			] = this.waitstatesSeq[this.REGION_CART2];

			this.waitstatesPrefetch32[
				this.REGION_CART0
			] = this.waitstatesPrefetch32[
				this.REGION_CART0 + 1
			] = this.waitstatesSeq32[this.REGION_CART0];
			this.waitstatesPrefetch32[
				this.REGION_CART1
			] = this.waitstatesPrefetch32[
				this.REGION_CART1 + 1
			] = this.waitstatesSeq32[this.REGION_CART1];
			this.waitstatesPrefetch32[
				this.REGION_CART2
			] = this.waitstatesPrefetch32[
				this.REGION_CART2 + 1
			] = this.waitstatesSeq32[this.REGION_CART2];
		}
	}
	saveNeedsFlush() {
		return !!(this.save && this.save.writePending);
	}
	flushSave() {
		if (this.save) {
			this.save.writePending = false;
		}
	}
	allocGPIO(rom) {
		if (!this.cart || !this.cart.hasGPIO) {
			return null;
		}
		return new GameBoyAdvanceGPIO(this.core, rom);
	}
}
