class SRAMSavedata extends MemoryView {
	constructor(size) {
		super(new ArrayBuffer(size), 0);
		new Uint8Array(this.buffer).fill(0xff);

		this.writePending = false;
	}
	store8(offset, value) {
		this.view.setUint8(offset & this.mask8, value & 0xff);
		this.writePending = true;
	}
	load16(offset) {
		var value = this.loadU8(offset);
		return ((value | (value << 8)) << 16) >> 16;
	}
	loadU16(offset) {
		var value = this.loadU8(offset);
		return value | (value << 8);
	}
	load32(offset) {
		var value = this.loadU8(offset);
		return (value * 0x01010101) | 0;
	}
	store16(offset, value) {
		this.store8(offset, value >>> ((offset & 1) << 3));
	}
	store32(offset, value) {
		this.store8(offset, value >>> ((offset & 3) << 3));
	}
}

class FlashSavedata extends MemoryView {
	constructor(size, isAtmel, mmu) {
		super(new ArrayBuffer(size), 0);
		new Uint8Array(this.buffer).fill(0xff);

		this.COMMAND_WIPE = 0x10;
		this.COMMAND_ERASE_SECTOR = 0x30;
		this.COMMAND_ERASE = 0x80;
		this.COMMAND_ID = 0x90;
		this.COMMAND_WRITE = 0xa0;
		this.COMMAND_SWITCH_BANK = 0xb0;
		this.COMMAND_TERMINATE_ID = 0xf0;

		this.ID_PANASONIC = 0x1b32;
		this.ID_SANYO = 0x1362;
		this.ID_ATMEL = 0x3d1f;
		this.isAtmel = !!isAtmel;
		this.mmu = mmu || null;
		this.PROGRAM_CYCLES = 650;
		this.ERASE_SECTOR_CYCLES = 30000;

		this.bank0 = new DataView(this.buffer, 0, 0x00010000);
		if (size > 0x00010000) {
			this.id = this.ID_SANYO;
			this.bank1 = new DataView(this.buffer, 0x00010000);
		} else {
			this.id = this.isAtmel ? this.ID_ATMEL : this.ID_PANASONIC;
			this.bank1 = null;
		}
		this.bank = this.bank0;

		this.idMode = false;
		this.writePending = false;

		this.first = 0;
		this.second = 0;
		this.command = 0;
		this.pendingCommand = 0;
		this.pageWriteBytesRemaining = 0;
		this.busyUntil = 0;
		this.busySector = -1;
		this.busyBank = 0;
		this.lastObservedCycle = null;
	}
	load8(offset) {
		offset &= 0x0000ffff;
		if (this.idMode && offset < 2) {
			return (this.id >> (offset << 3)) & 0xff;
		} else if (offset < 0x10000) {
			if (this.isFlashBusy(offset)) {
				return (this.bank.getUint8(offset) & 0x80) ? 0 : -0x80;
			}
			return this.bank.getInt8(offset);
		} else {
			return 0;
		}
	}
	load16(offset) {
		var value = this.loadU8(offset);
		return ((value | (value << 8)) << 16) >> 16;
	}
	load32(offset) {
		var value = this.loadU8(offset);
		return (value * 0x01010101) | 0;
	}
	loadU8(offset) {
		return this.load8(offset) & 0xff;
	}
	loadU16(offset) {
		var value = this.loadU8(offset);
		return value | (value << 8);
	}
	store8(offset, value) {
		offset &= 0x0000ffff;
		value &= 0xff;
		switch (this.command) {
			case 0:
				if (offset == 0x5555) {
					if (this.second == 0x55) {
						switch (value) {
							case this.COMMAND_ERASE:
								this.pendingCommand = value;
								break;
							case this.COMMAND_ID:
								this.idMode = true;
								break;
							case this.COMMAND_TERMINATE_ID:
								this.idMode = false;
								break;
							default:
								this.command = value;
								break;
						}
						this.second = 0;
						this.first = 0;
					} else {
						this.command = 0;
						this.first = value;
						this.idMode = false;
					}
				} else if (offset == 0x2aaa && this.first == 0xaa) {
					this.first = 0;
					if (this.pendingCommand) {
						this.command = this.pendingCommand;
					} else {
						this.second = value;
					}
				}
				break;
			case this.COMMAND_ERASE:
				switch (value) {
					case this.COMMAND_WIPE:
						if (offset == 0x5555) {
							for (var i = 0; i < this.view.byteLength; i += 4) {
								this.view.setInt32(i, -1);
							}
							this.writePending = true;
						}
						break;
					case this.COMMAND_ERASE_SECTOR:
						var sectorStart = offset & 0xf000;
						for (var i = sectorStart; i < sectorStart + 0x1000; i += 4) {
							this.bank.setInt32(i, -1);
						}
						this.writePending = true;
						this.beginFlashBusy(offset, this.ERASE_SECTOR_CYCLES);
						break;
				}
				this.pendingCommand = 0;
				this.command = 0;
				break;
			case this.COMMAND_WRITE:
				if (this.isAtmel) {
					if (!this.pageWriteBytesRemaining) {
						this.pageWriteBytesRemaining = 0x80;
						var pageStart = offset & 0xff80;
						for (var i = pageStart; i < pageStart + 0x80; i += 4) {
							this.bank.setInt32(i, -1);
						}
					}
					this.bank.setInt8(offset, value);
					--this.pageWriteBytesRemaining;
					if (!this.pageWriteBytesRemaining) {
						this.command = 0;
					}
				} else {
					this.bank.setInt8(offset, value);
					this.command = 0;
				}
				// Keep mGBA's estimated program window, but only sector erases
				// select a DQ7 polling sector.
				this.beginFlashBusy(offset, this.PROGRAM_CYCLES, false);
				this.writePending = true;
				break;
			case this.COMMAND_SWITCH_BANK:
				if (this.bank1 && offset == 0) {
					if (value == 1) {
						this.bank = this.bank1;
					} else {
						this.bank = this.bank0;
					}
				}
				this.command = 0;
				break;
		}
	}
	store16(offset, value) {
		if (offset & 1) {
			value >>>= 8;
		}
		this.store8(offset, value);
	}
	store32(offset, value) {
		this.store8(offset, value >>> ((offset & 3) << 3));
	}
	replaceData(memory) {
		MemoryView.prototype.replaceData.call(this, memory, 0);

		this.bank0 = new DataView(this.buffer, 0, 0x00010000);
		if (memory.byteLength > 0x00010000) {
			this.bank1 = new DataView(this.buffer, 0x00010000);
		} else {
			this.bank1 = null;
		}
		this.bank = this.bank0;
		this.idMode = false;
		this.first = 0;
		this.second = 0;
		this.command = 0;
		this.pendingCommand = 0;
		this.pageWriteBytesRemaining = 0;
		this.clearFlashBusy();
	}
	getCurrentCycle() {
		var cycles = this.mmu && this.mmu.cpu && this.mmu.cpu.cycles;
		return typeof cycles == "number" && Number.isFinite(cycles)
			? cycles
			: null;
	}
	clearFlashBusy() {
		this.busyUntil = 0;
		this.busySector = -1;
		this.busyBank = 0;
		this.lastObservedCycle = null;
	}
	beginFlashBusy(offset, duration, updateBusySector) {
		var cycles = this.getCurrentCycle();
		if (cycles === null) {
			this.clearFlashBusy();
			return;
		}
		this.busyUntil = cycles + duration;
		if (updateBusySector !== false) {
			this.busySector = (offset & 0xffff) >> 12;
		} else {
			this.busySector = -1;
		}
		this.busyBank = this.bank === this.bank1 ? 1 : 0;
		this.lastObservedCycle = cycles;
	}
	isFlashBusy(offset) {
		if (!this.busyUntil) {
			return false;
		}
		var cycles = this.getCurrentCycle();
		if (cycles === null) {
			return false;
		}
		if (
			this.lastObservedCycle !== null &&
			cycles < this.lastObservedCycle
		) {
			// The CPU cycle counter moved backwards (for example, a state restore).
			// Drop the transient timer instead of leaving Flash busy past its deadline.
			this.clearFlashBusy();
			return false;
		}
		this.lastObservedCycle = cycles;
		if (cycles >= this.busyUntil) {
			this.clearFlashBusy();
			return false;
		}
		return (
			this.busyBank === (this.bank === this.bank1 ? 1 : 0) &&
			this.busySector === ((offset & 0xffff) >> 12)
		);
	}
}

class EEPROMSavedata extends MemoryView {
	constructor(size, mmu) {
		super(new ArrayBuffer(size), 0);
		new Uint8Array(this.buffer).fill(0xff);
		this.mmu = mmu || null;

		this.writeAddress = 0;
		this.readBitsRemaining = 0;
		this.readAddress = 0;

		this.command = 0;
		this.commandBitsRemaining = 0;

		this.realSize = 0;
		this.addressBits = 0;
		// EEPROM supports both 512-byte and 8 KiB cartridges. Keep the raw save
		// file length separate from the protocol size detected on first access.
		this.exportSize = size;
		this.writePending = false;
		this.SETTLE_CYCLES = 115000;
		this.busyUntil = 0;
		this.lastObservedCycle = null;

		this.dma = mmu.core.irq.dma[3];

		this.COMMAND_NULL = 0;
		this.COMMAND_PENDING = 1;
		this.COMMAND_WRITE = 2;
		this.COMMAND_READ_PENDING = 3;
		this.COMMAND_READ = 4;
	}
	load8(offset) {
		// EEPROM data is exposed as one serial bit on the cartridge bus. Treat
		// byte reads as one halfword transaction instead of aborting emulation.
		return this.loadU16(offset);
	}
	load16(offset) {
		return this.loadU16(offset);
	}
	loadU8(offset) {
		return this.loadU16(offset);
	}
	loadU16(offset) {
		if (this.command != this.COMMAND_READ) {
			return this.isEEPROMBusy() ? 0 : 1;
		}
		if (!this.dma.enable) {
			return 1;
		}
		--this.readBitsRemaining;
		if (this.readBitsRemaining < 64) {
			var step = 63 - this.readBitsRemaining;
			var address = (this.readAddress + step) >> 3;
			var data = address < this.buffer.byteLength
				? this.view.getUint8(address, false) >> (0x7 - (step & 0x7))
				: 1;
			if (!this.readBitsRemaining) {
				this.command = this.COMMAND_NULL;
			}
			return data & 0x1;
		}
		return 0;
	}
	load32(offset) {
		var low = this.loadU16(offset);
		var high = this.loadU16(offset + 2);
		return low | (high << 16);
	}
	store8(offset, value) {
		this.store16(offset, value);
	}
	store16(offset, value) {
		switch (this.command) {
			// Read header
			case this.COMMAND_NULL:
			default:
				this.command = value & 0x1;
				break;
			case this.COMMAND_PENDING:
				this.command <<= 1;
				this.command |= value & 0x1;
				if (this.command == this.COMMAND_WRITE) {
					if (!this.realSize) {
						var bits = this.dma.count - 67;
						if (bits != 6 && bits != 10) {
							// EEPROM cartridges expose 512-byte or 8 KiB geometry.
							// Keep malformed or nonstandard DMA lengths bounded to the
							// largest supported chip instead of overflowing save storage.
							bits = 10;
						}
						this.realSize = 8 << bits;
						this.addressBits = bits;
						this.exportSize = this.realSize;
					}
					this.commandBitsRemaining = this.addressBits + 64 + 1;
					this.writeAddress = 0;
				} else {
					if (!this.realSize) {
						var bits = this.dma.count - 3;
						if (bits != 6 && bits != 10) {
							bits = 10;
						}
						this.realSize = 8 << bits;
						this.addressBits = bits;
						this.exportSize = this.realSize;
					}
					this.commandBitsRemaining = this.addressBits + 1;
					this.readAddress = 0;
				}
				break;
			// Do commands
			case this.COMMAND_WRITE:
				// Write
				if (--this.commandBitsRemaining > 64) {
					this.writeAddress <<= 1;
					this.writeAddress |= (value & 0x1) << 6;
				} else if (this.commandBitsRemaining <= 0) {
					this.command = this.COMMAND_NULL;
					this.writePending = true;
				} else {
					var address = this.writeAddress >> 3;
					if (address < this.buffer.byteLength) {
						var current = this.view.getUint8(address);
						current &= ~(1 << (0x7 - (this.writeAddress & 0x7)));
						current |=
							(value & 0x1) << (0x7 - (this.writeAddress & 0x7));
						this.view.setUint8(address, current);
						++this.writeAddress;
						this.beginEEPROMBusy();
					}
				}
				break;
			case this.COMMAND_READ_PENDING:
				// Read
				if (--this.commandBitsRemaining > 0) {
					this.readAddress <<= 1;
					if (value & 0x1) {
						this.readAddress |= 0x40;
					}
				} else {
					this.readBitsRemaining = 68;
					this.command = this.COMMAND_READ;
				}
				break;
		}
	}
	store32(offset, value) {
		this.store16(offset, value & 0xffff);
		this.store16(offset + 2, value >>> 16);
	}
	getCurrentCycle() {
		var cycles = this.mmu && this.mmu.cpu && this.mmu.cpu.cycles;
		return typeof cycles == "number" && Number.isFinite(cycles)
			? cycles
			: null;
	}
	clearEEPROMBusy() {
		this.busyUntil = 0;
		this.lastObservedCycle = null;
	}
	beginEEPROMBusy() {
		var cycles = this.getCurrentCycle();
		if (cycles === null) {
			this.clearEEPROMBusy();
			return;
		}
		this.busyUntil = cycles + this.SETTLE_CYCLES;
		this.lastObservedCycle = cycles;
	}
	isEEPROMBusy() {
		if (!this.busyUntil) {
			return false;
		}
		var cycles = this.getCurrentCycle();
		if (cycles === null) {
			return false;
		}
		if (
			this.lastObservedCycle !== null &&
			cycles < this.lastObservedCycle
		) {
			// A state restore can move the CPU clock backward; discard stale busy time.
			this.clearEEPROMBusy();
			return false;
		}
		this.lastObservedCycle = cycles;
		if (cycles >= this.busyUntil) {
			this.clearEEPROMBusy();
			return false;
		}
		return true;
	}
	getEEPROMBusyRemaining() {
		if (!this.isEEPROMBusy()) {
			return 0;
		}
		return this.busyUntil - this.getCurrentCycle();
	}
	restoreEEPROMBusy(remaining) {
		var cycles = this.getCurrentCycle();
		if (!remaining || cycles === null) {
			this.clearEEPROMBusy();
			return;
		}
		this.busyUntil = cycles + remaining;
		this.lastObservedCycle = cycles;
	}
	replaceData(memory) {
		MemoryView.prototype.replaceData.call(this, memory, 0);
		// A save may be imported while the cartridge is paused partway through
		// an EEPROM command. Discard that partial transfer, but retain the
		// cartridge geometry learned from its DMA sizes.
		this.writeAddress = 0;
		this.readBitsRemaining = 0;
		this.readAddress = 0;
		this.command = this.COMMAND_NULL;
		this.commandBitsRemaining = 0;
		this.clearEEPROMBusy();
	}
}
