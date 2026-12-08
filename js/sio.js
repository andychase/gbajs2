class GameBoyAdvanceBattleChipGate {
	constructor() {
		this.flavor = "off";
		this.chipId = 0;
		this.protocolState = -1;
		this.data = [0x00fe, 0xfffe];
	}
	setFlavor(flavor) {
		if (["off", "battlechip", "progress", "beast", "beast-us"].indexOf(flavor) < 0) {
			return false;
		}
		if (this.flavor !== flavor) {
			this.flavor = flavor;
			this.resetProtocol();
		}
		return true;
	}
	setChipId(chipId) {
		if (!Number.isInteger(chipId) || chipId < 0 || chipId > 0xffff) {
			return false;
		}
		this.chipId = chipId;
		return true;
	}
	resetProtocol() {
		this.protocolState = -1;
		this.data = [0x00fe, 0xfffe];
	}
	gateId() {
		switch (this.flavor) {
			case "battlechip":
				return 0xffc6;
			case "progress":
				return 0xffc7;
			case "beast":
				return 0xffc4;
			case "beast-us":
				return 0xff00;
			default:
				return 0xffff;
		}
	}
	transfer(command) {
		if (this.flavor === "off") {
			return null;
		}
		command &= 0xffff;
		if (this.protocolState !== 0 && [
			0xa380, 0xa390, 0xa3a0, 0xa3b0, 0xa3c0, 0xa3d0, 0xa6c0
		].indexOf(command) >= 0) {
			this.protocolState = -1;
		}
		var response = 0xffff;
		switch (this.protocolState) {
			case -1:
				if (command === 0x8fff) {
					response = this.gateId();
				} else {
					// The gate stays in its sync state until the command is seen,
					// but still reports its model ID while waiting for sync.
					this.protocolState = -2;
					response = this.gateId();
				}
				break;
			case 0:
				response = this.gateId();
				break;
			case 1:
			case 2:
				break;
			case 3:
				response = this.data[0];
				this.data[0] = (this.data[0] + 3) & 0x00ff;
				break;
			case 4:
				response = this.data[1];
				this.data[1] = ((this.data[1] - 3) | 0xfc00) & 0xffff;
				break;
			case 5:
				response = this.chipId;
				break;
			case 6:
			case 7:
				response = 0;
				break;
			case 8:
				response = this.gateId();
				this.protocolState = -1;
				break;
		}
		++this.protocolState;
		return response;
	}
	freeze() {
		return {
			type: "gba-battle-chip-gate",
			protocolState: this.protocolState,
			data: this.data.slice()
		};
	}
	isValidState(state) {
		return !!(
			state &&
			state.type === "gba-battle-chip-gate" &&
			Number.isInteger(state.protocolState) && state.protocolState >= -1 && state.protocolState <= 8 &&
			Array.isArray(state.data) && state.data.length === 2 &&
			state.data.every(function (value) {
				return Number.isInteger(value) && value >= 0 && value <= 0xffff;
			})
		);
	}
	defrost(state) {
		if (!this.isValidState(state)) {
			return false;
		}
		// The attached peripheral model and inserted chip are host settings; a
		// game-state restore rewinds only the in-flight wire protocol.
		this.protocolState = state.protocolState;
		this.data = state.data.slice();
		return true;
	}
}

class GameBoyAdvanceSIO {
	constructor() {
		this.SIO_NORMAL_8 = 0;
		this.SIO_NORMAL_32 = 1;
		this.SIO_MULTI = 2;
		this.SIO_UART = 3;
		this.SIO_GPIO = 8;
		this.SIO_JOYBUS = 12;
		this.JOY_RESET = 0xff;
		this.JOY_POLL = 0x00;
		this.JOY_TRANS = 0x14;
		this.JOY_RECV = 0x15;

		this.BAUD = [9600, 38400, 57600, 115200];
		// Cycles for a multiplayer transfer with only this GBA connected.
		// Values follow the GBA serial transfer timing used by mGBA.
		this.MULTI_TRANSFER_CYCLES = [31976, 8378, 5750, 3140];
		this.NORMAL_TRANSFER_CYCLES_PER_BIT = [64, 8];
		this.UART_CPU_FREQUENCY = 16777216;
		this.uartOutputHandler = null;
		this.battleChipGate = new GameBoyAdvanceBattleChipGate();
	}
	clear() {
		this.mode = this.SIO_GPIO;
		this.previousMode = this.SIO_GPIO;
		// Unconnected GPIO inputs are pulled high. External link transports can
		// override these four sampled pin levels through setGPIOInput().
		this.gpioInput = 0x000f;
		this.sd = false;

		this.irq = false;
		this.nextEvent = 0;
		this.normal = {
			busy: false,
			irq: false,
			mode: this.SIO_NORMAL_8,
			baud: 0,
			internalClock: false,
			send: 0
		};
		this.multiplayer = {
			baud: 0,
			si: 0,
			id: 0,
			error: 0,
			busy: 0,
			send: 0,

			// No player slot contains a received word until a transfer starts.
			states: [0, 0, 0, 0]
		};
		this.uart = {
			control: 0,
			txFIFO: [],
			rxFIFO: [],
			txShift: null,
			error: false,
			ctsReady: false
		};
		this.battleChipGate.resetProtocol();

		this.linkLayer = null;
	}
	setMode(mode) {
		var previousMode = this.mode;
		if (mode & 0x8) {
			mode &= 0xc;
		} else {
			mode &= 0x3;
		}
		var canceledTransfer =
			(this.mode == this.SIO_MULTI &&
				mode != this.SIO_MULTI &&
				this.multiplayer.busy) ||
			((this.mode == this.SIO_NORMAL_8 ||
				this.mode == this.SIO_NORMAL_32) &&
				mode != this.mode &&
				this.normal.busy) ||
			(this.mode == this.SIO_UART && mode != this.SIO_UART);
		if (canceledTransfer) {
			this.nextEvent = 0;
			if (this.mode == this.SIO_MULTI) {
				this.multiplayer.busy = 0;
				if (
					this.linkLayer &&
					typeof this.linkLayer.cancelMultiplayerTransfer == "function"
				) {
					this.linkLayer.cancelMultiplayerTransfer();
				}
			} else if (
				this.mode == this.SIO_NORMAL_8 ||
				this.mode == this.SIO_NORMAL_32
			) {
				this.normal.busy = false;
				if (
					this.linkLayer &&
					typeof this.linkLayer.cancelNormalTransfer == "function"
				) {
					this.linkLayer.cancelNormalTransfer();
				}
			} else {
				this.cancelUARTTransfer();
			}
		}
		this.previousMode = previousMode;
		this.mode = mode;
		if (previousMode == this.SIO_MULTI || mode == this.SIO_MULTI) {
			this.setClockPin(!this.multiplayer.busy);
		}
		if (this.mode == this.SIO_MULTI) {
			this.multiplayer.id = this.linkLayer
				? this.linkLayer.playerId & 3
				: 0;
			// With no active transfer, serial input and data lines idle high.
			this.sd = true;
			this.multiplayer.si = 0x0004;
		} else if (this.mode != this.SIO_MULTI) {
			this.sd = false;
		}
		if (
			previousMode != mode &&
			this.linkLayer &&
			typeof this.linkLayer.setSioMode == "function"
		) {
			this.linkLayer.setSioMode(mode);
		}
		if (
			previousMode != mode &&
			(this.mode == this.SIO_UART || previousMode == this.SIO_UART) &&
			this.linkLayer &&
			typeof this.linkLayer.sendUARTReady == "function"
		) {
			this.linkLayer.sendUARTReady();
		}

		this.core.INFO("Setting SIO mode to " + hex(mode, 1));
		if (canceledTransfer && this.core.irq) {
			this.core.irq.pollNextEvent();
		}
	}
	setClockPin(high) {
		var io = this.core && this.core.io;
		if (!io || !io.registers || typeof io.RCNT != "number") {
			return;
		}
		var index = io.RCNT >> 1;
		io.registers[index] = (io.registers[index] & ~0x0001) | (high ? 1 : 0);
	}
	writeRCNT(value) {
		if (this.mode != this.SIO_GPIO) {
			// In serial modes the low pin-state bits are read-only. Preserve the
			// current SC/SD/SI/SO state, allow the documented writable bits 4-8,
			// and clear reserved bits 9-13.
			var current = this.core.io.registers[this.core.io.RCNT >> 1];
			return (value & 0xc1f0) | (current & 0x000f);
		}

		var result = value & 0x81ff;
		var direction = (result >> 4) & 0x000f;
		var previousSI =
			this.previousMode == this.SIO_GPIO
				? this.readRCNT() & 0x0004
				: 0x0004;
		var currentPins =
			(result & direction) | (this.gpioInput & ~direction & 0x000f);
		if (
			previousSI &&
			!(currentPins & 0x0004) &&
			!(direction & 0x0004) &&
			(result & 0x0100)
		) {
			this.raiseGPIOIRQ();
		}
		return result;
	}
	writeSIOCNT(value) {
		switch (this.mode) {
			case this.SIO_NORMAL_8:
			case this.SIO_NORMAL_32:
				var normal = this.normal;
				normal.irq = !!(value & 0x4000);
				if (!normal.busy && (value & 0x0080)) {
					normal.busy = true;
					this.nextEvent = 0;
					normal.mode = this.mode;
					normal.baud = (value >> 1) & 1;
					normal.internalClock = !!(value & 0x0001);
					if (this.mode == this.SIO_NORMAL_8) {
						normal.send =
							this.core.io.registers[
								this.core.io.SIODATA8 >> 1
							] & 0x00ff;
					} else {
						normal.send =
							(this.core.io.registers[
								this.core.io.SIODATA32_LO >> 1
							] |
							(this.core.io.registers[
								this.core.io.SIODATA32_HI >> 1
							] << 16)) >>> 0;
					}
					var linkedTransfer =
						this.linkLayer &&
						typeof this.linkLayer.startNormalTransfer == "function"
							? this.linkLayer.startNormalTransfer({
									mode: normal.mode,
									baud: normal.baud,
									internalClock: normal.internalClock,
									send: normal.send,
									cycles:
										this.NORMAL_TRANSFER_CYCLES_PER_BIT[
											normal.baud
										] *
										(this.mode == this.SIO_NORMAL_32 ? 32 : 8)
								})
							: null;
					if (linkedTransfer && linkedTransfer.handled === true) {
						if (linkedTransfer.delayCycles > 0) {
							this.nextEvent =
								this.core.cpu.cycles + linkedTransfer.delayCycles;
							this.core.irq.pollNextEvent();
						}
					} else if (normal.internalClock) {
						var bitCount =
							this.mode == this.SIO_NORMAL_32 ? 32 : 8;
						var clock =
							this.NORMAL_TRANSFER_CYCLES_PER_BIT[normal.baud];
						this.nextEvent =
							this.core.cpu.cycles + bitCount * clock;
						this.core.irq.pollNextEvent();
					} else {
						// A slave waits for external clock edges; a standalone unit has no
						// cable clock to finish this transfer.
						this.nextEvent = 0;
					}
				}
				break;
			case this.SIO_MULTI:
				var multiplayer = this.multiplayer;
				var wasBusy = multiplayer.busy;
				multiplayer.baud = value & 0x0003;
				this.irq = !!(value & 0x4000);
				if (this.linkLayer) {
					this.linkLayer.setBaud(this.BAUD[multiplayer.baud]);
				}

				// START is edge-triggered and remains set until the transfer ends.
				if (!wasBusy && (value & 0x0080)) {
					multiplayer.busy = 0x0080;
					multiplayer.error = 0;
					multiplayer.send =
						this.core.io.registers[this.core.io.SIOMLT_SEND >> 1];
					multiplayer.states = [0xffff, 0xffff, 0xffff, 0xffff];
					if (this.linkLayer) {
						var linkedTransfer =
							typeof this.linkLayer.startMultiplayerTransfer == "function"
								? this.linkLayer.startMultiplayerTransfer({
										baud: multiplayer.baud,
										send: multiplayer.send,
										playerId: multiplayer.id,
										cycles: this.MULTI_TRANSFER_CYCLES[multiplayer.baud]
									})
								: null;
						if (!linkedTransfer || linkedTransfer.handled !== true) {
							this.nextEvent =
								this.core.cpu.cycles +
								this.MULTI_TRANSFER_CYCLES[multiplayer.baud];
							this.core.irq.pollNextEvent();
						} else if (linkedTransfer.delayCycles > 0) {
							this.nextEvent =
								this.core.cpu.cycles + linkedTransfer.delayCycles;
							this.core.irq.pollNextEvent();
						} else {
							this.nextEvent = 0;
						}
					} else {
						this.nextEvent =
							this.core.cpu.cycles +
							this.MULTI_TRANSFER_CYCLES[multiplayer.baud];
						this.core.irq.pollNextEvent();
					}
				}
				this.setClockPin(!multiplayer.busy);
				break;
			case this.SIO_UART:
				var uart = this.uart;
				var hadFIFO = !!(uart.control & 0x0100);
				uart.control = value & 0x4f8f;
				if (hadFIFO && !(uart.control & 0x0100)) {
					// Nintendo documents disabling FIFO while in UART mode as the
					// operation that resets both FIFO sequencers.
					uart.txFIFO.length = 0;
					uart.rxFIFO.length = 0;
				}
				this.pumpUARTTransmitter();
				if (
					this.linkLayer &&
					typeof this.linkLayer.sendUARTReady == "function"
				) {
					this.linkLayer.sendUARTReady();
				}
				break;
			case this.SIO_GPIO:
				// This register isn't used in general-purpose mode
				break;
			case this.SIO_JOYBUS:
				// SIOCNT is not used by the JoyBus protocol.
				break;
		}
	}
	sendJoyBusCommand(command, payload) {
		if (this.mode != this.SIO_JOYBUS || !this.core || !this.core.io) {
			return null;
		}
		var io = this.core.io;
		var joyControlIndex = io.JOYCNT >> 1;
		var joyStatusIndex = io.JOYSTAT >> 1;
		var joyControl = io.registers[joyControlIndex];
		switch (command) {
			case this.JOY_RESET:
				io.registers[joyControlIndex] = joyControl | 0x0001;
				this.raiseJoyBusIRQ(joyControl);
				return Uint8Array.of(
					0x00,
					0x04,
					io.registers[joyStatusIndex] & 0x00ff
				);
			case this.JOY_POLL:
				return Uint8Array.of(
					0x00,
					0x04,
					io.registers[joyStatusIndex] & 0x00ff
				);
			case this.JOY_RECV:
				if (
					!payload ||
					payload.length !== 4 ||
					Array.prototype.some.call(payload, function (value) {
						return !Number.isInteger(value) || value < 0 || value > 0xff;
					})
				) {
					throw new TypeError("JoyBus receive command needs four bytes");
				}
				io.registers[io.JOY_RECV >> 1] = payload[0] | (payload[1] << 8);
				io.registers[io.JOY_RECV_HI >> 1] = payload[2] | (payload[3] << 8);
				io.registers[joyControlIndex] = joyControl | 0x0002;
				io.registers[joyStatusIndex] |= 0x0008;
				this.raiseJoyBusIRQ(joyControl);
				return Uint8Array.of(io.registers[joyStatusIndex] & 0x00ff);
			case this.JOY_TRANS:
				var transmitLow = io.registers[io.JOY_TRANS >> 1];
				var transmitHigh = io.registers[io.JOY_TRANS_HI >> 1];
				var status = io.registers[joyStatusIndex] & 0x00ff;
				io.registers[joyControlIndex] = joyControl | 0x0004;
				io.registers[joyStatusIndex] &= ~0x0002;
				this.raiseJoyBusIRQ(joyControl);
				return Uint8Array.of(
					transmitLow & 0xff,
					transmitLow >>> 8,
					transmitHigh & 0xff,
					transmitHigh >>> 8,
					status
				);
			default:
				return null;
		}
	}
	raiseJoyBusIRQ(joyControl) {
		if (
			(joyControl & 0x0040) &&
			this.core.irq &&
			typeof this.core.irq.raiseIRQ == "function"
		) {
			this.core.irq.raiseIRQ(this.core.irq.IRQ_SIO);
		}
	}
	readSIOCNT() {
		if (this.mode == this.SIO_GPIO || this.mode == this.SIO_JOYBUS) {
			var io = this.core.io;
			var unusedModeControl = io.registers[io.SIOCNT >> 1];
			return (unusedModeControl & 0x400f) | 0x0f80;
		}
		var value = (this.mode << 12) & 0xffff;
		switch (this.mode) {
			case this.SIO_NORMAL_8:
			case this.SIO_NORMAL_32:
				var io = this.core.io;
				var control = io.registers[io.SIOCNT >> 1];
				value |= 0x0f00 | (control & 0x400b);
				// SI samples the other unit's SO line. An unconnected line is
				// pulled high; a linked external-clock peer pulls SO low while
				// waiting for the master's transfer start.
				if (
					!this.linkLayer ||
					typeof this.linkLayer.isNormalPeerReady != "function" ||
					!this.linkLayer.isNormalPeerReady(this.mode)
				) {
					value |= 0x0004;
				}
				if (this.normal.busy) {
					value |= 0x0080;
				}
				break;
			case this.SIO_MULTI:
				value |= 0x0f00;
				value |= this.multiplayer.baud;
				value |= this.multiplayer.si;
				value |= !!this.sd << 3;
				value |= this.multiplayer.id << 4;
				value |= this.multiplayer.error;
				value |= this.multiplayer.busy;
				value |= !!this.irq << 14;
				break;
			case this.SIO_UART:
				var uart = this.uart;
				value |= uart.control & 0x4f8f;
				var fifoEnabled = !!(uart.control & 0x0100);
				var sendFull = fifoEnabled
					? uart.txFIFO.length >= 4
					: !!(uart.txShift || uart.txFIFO.length);
				if (sendFull) {
					value |= 0x0010;
				}
				if (!uart.rxFIFO.length) {
					value |= 0x0020;
				}
				if (uart.error) {
					value |= 0x0040;
				}
				// The error flag is cleared by reading SIOCNT. The returned value
				// still contains the error that was present at the start of the read.
				uart.error = false;
				break;
			case this.SIO_GPIO:
				// This register isn't used in general-purpose mode
				break;
			case this.SIO_JOYBUS:
				// SIOCNT is not used by the JoyBus protocol.
				break;
		}
		return value;
	}
	readRCNT() {
		var io = this.core.io;
		var value = io.registers[io.RCNT >> 1];
		if (this.mode == this.SIO_GPIO) {
			var direction = (value >> 4) & 0x000f;
			var pins =
				(value & direction) |
				(this.gpioInput & ~direction & 0x000f);
			return (value & 0xfff0) | pins;
		}
		if (this.mode == this.SIO_MULTI) {
			// Serial input pins are pulled high while idle. SC falls during a
			// multiplayer transfer.
			value = (value & 0xfff0) | (this.multiplayer.busy ? 0x000e : 0x000f);
		} else if (
			this.mode == this.SIO_NORMAL_8 ||
			this.mode == this.SIO_NORMAL_32
		) {
			// An unconnected normal-mode peer leaves SC and SI pulled high.
			value = (value & 0xfff0) | 0x0005;
		} else if (this.mode == this.SIO_UART) {
			var receiveReady =
				!!(this.uart.control & 0x0800) &&
				this.uart.rxFIFO.length <
					(this.uart.control & 0x0100 ? 4 : 1);
			// UART SC is the incoming CTS line (low means ready); SD is the
			// outgoing receive-ready line (low means this GBA can accept data).
			value = (value & 0xfff0) | 0x000c |
				(this.uart.ctsReady ? 0 : 1) |
				(receiveReady ? 0 : 2);
		} else if (this.mode == this.SIO_JOYBUS) {
			value = (value & 0xfff0) | 0x000c;
		}
		return value;
	}
	setGPIOInput(value) {
		value = value & 0x000f;
		var previousSI =
			this.mode == this.SIO_GPIO ? this.readRCNT() & 0x0004 : 0;
		this.gpioInput = value;
		if (this.mode != this.SIO_GPIO || !previousSI) {
			return false;
		}
		var io = this.core && this.core.io;
		if (!io || !io.registers) {
			return false;
		}
		var control = io.registers[io.RCNT >> 1];
		var direction = (control >> 4) & 0x000f;
		if (
			!(direction & 0x0004) &&
			!(this.readRCNT() & 0x0004) &&
			(control & 0x0100)
		) {
			this.raiseGPIOIRQ();
			return true;
		}
		return false;
	}
	raiseGPIOIRQ() {
		if (
			this.core &&
			this.core.irq &&
			typeof this.core.irq.raiseIRQ == "function"
		) {
			this.core.irq.raiseIRQ(this.core.irq.IRQ_SIO);
		}
	}
	updateTimers() {
		if (!this.nextEvent || this.nextEvent > this.core.cpu.cycles) {
			return;
		}

		this.nextEvent = 0;
		if (this.mode == this.SIO_UART) {
			this.completeUARTTransfer();
			return;
		}
		if (
			this.mode == this.SIO_NORMAL_8 ||
			this.mode == this.SIO_NORMAL_32
		) {
			if (!this.normal.busy) {
				return;
			}
			if (
				this.linkLayer &&
				typeof this.linkLayer.finishNormalTransfer == "function"
			) {
				var linkedNormalResult =
					this.linkLayer.finishNormalTransfer();
				if (linkedNormalResult === null) {
					return;
				}
				if (linkedNormalResult) {
					this.completeNormalTransfer(linkedNormalResult.value);
					return;
				}
			}
			this.normal.busy = false;
			var io = this.core.io;
			if (this.mode == this.SIO_NORMAL_8) {
				io.registers[io.SIODATA8 >> 1] = 0x00ff;
			} else {
				io.registers[io.SIODATA32_LO >> 1] = 0xffff;
				io.registers[io.SIODATA32_HI >> 1] = 0xffff;
			}
			if (this.normal.irq) {
				this.core.irq.raiseIRQ(this.core.irq.IRQ_SIO);
			}
			return;
		}
		if (this.mode != this.SIO_MULTI || !this.multiplayer.busy) {
			return;
		}
		var linkedResult;
		if (this.linkLayer && typeof this.linkLayer.finishMultiplayerTransfer == "function") {
			linkedResult = this.linkLayer.finishMultiplayerTransfer();
			if (linkedResult === null) {
				// A connected peer can be a few browser tasks behind the local
				// frame. Keep the transfer busy until its packet or timeout arrives.
				return;
			}
			if (linkedResult) {
				this.completeMultiplayerTransfer(linkedResult);
				return;
			}
		}
		if (linkedResult === undefined) {
			var gateResponse = this.battleChipGate.transfer(
				this.multiplayer.send
			);
			if (gateResponse !== null) {
				this.completeMultiplayerTransfer({
					states: [
						this.multiplayer.send & 0xffff,
						gateResponse,
						0xffff,
						0xffff
					],
					playerId: 0,
					error: false
				});
				return;
			}
		}

		this.multiplayer.states = [
			this.multiplayer.send,
			0xffff,
			0xffff,
			0xffff
		];
		this.multiplayer.busy = 0;
		// With no cable attached, the master's SI input stays high throughout
		// synchronization. The GBA reports that missing response as a
		// communication error after the standalone transfer completes.
		this.multiplayer.error = 0x0040;
		this.setClockPin(true);

		if (this.irq) {
			this.core.irq.raiseIRQ(this.core.irq.IRQ_SIO);
		}
	}
	setLinkLayer(linkLayer) {
		if (this.linkLayer && this.linkLayer !== linkLayer) {
			if (typeof this.linkLayer.detachSIO == "function") {
				this.linkLayer.detachSIO(this);
			}
		}
		this.linkLayer = linkLayer || null;
		if (this.linkLayer) {
			this.multiplayer.id = this.linkLayer.playerId & 3;
			if (this.mode == this.SIO_MULTI) {
				this.sd = true;
			}
		}
	}
	setBattleChipGate(flavor) {
		return this.battleChipGate.setFlavor(flavor);
	}
	setBattleChipId(chipId) {
		return this.battleChipGate.setChipId(chipId);
	}
	completeNormalTransfer(value) {
		if (
			!this.normal.busy ||
			(this.mode != this.SIO_NORMAL_8 && this.mode != this.SIO_NORMAL_32)
		) {
			return false;
		}
		var io = this.core.io;
		if (this.mode == this.SIO_NORMAL_8) {
			io.registers[io.SIODATA8 >> 1] = value & 0x00ff;
		} else {
			value = value >>> 0;
			io.registers[io.SIODATA32_LO >> 1] = value & 0xffff;
			io.registers[io.SIODATA32_HI >> 1] = value >>> 16;
		}
		this.normal.busy = false;
		this.nextEvent = 0;
		if (this.normal.irq) {
			this.core.irq.raiseIRQ(this.core.irq.IRQ_SIO);
		}
		this.core.irq.pollNextEvent();
		return true;
	}
	beginLinkedNormalTransfer(options) {
		if (
			!options ||
			(options.mode != this.SIO_NORMAL_8 &&
				options.mode != this.SIO_NORMAL_32) ||
			this.mode != options.mode ||
			!this.normal.busy
		) {
			return false;
		}
		this.normal.mode = options.mode;
		this.normal.baud = options.baud & 1;
		this.normal.internalClock = false;
		this.normal.send = options.send >>> 0;
		this.nextEvent = this.core.cpu.cycles + Math.max(0, options.cycles | 0);
		this.core.irq.pollNextEvent();
		return true;
	}
	cancelNormalTransfer() {
		this.normal.busy = false;
		this.nextEvent = 0;
		if (this.core && this.core.irq) {
			this.core.irq.pollNextEvent();
		}
	}
	beginLinkedMultiplayerTransfer(options) {
		if (this.mode != this.SIO_MULTI || !options) {
			return false;
		}
		this.multiplayer.baud = options.baud & 3;
		this.multiplayer.id = options.playerId & 3;
		this.multiplayer.send = options.send & 0xffff;
		this.multiplayer.states = [0xffff, 0xffff, 0xffff, 0xffff];
		this.multiplayer.error = 0;
		this.multiplayer.busy = 0x0080;
		this.nextEvent = this.core.cpu.cycles + Math.max(0, options.cycles | 0);
		this.setClockPin(false);
		this.core.irq.pollNextEvent();
		return true;
	}
	completeMultiplayerTransfer(result) {
		if (!result || this.mode != this.SIO_MULTI || !this.multiplayer.busy) {
			return false;
		}
		var states = result.states;
		if (!Array.isArray(states) || states.length !== 4) {
			return false;
		}
		this.multiplayer.states = states.map(function (value) {
			return value & 0xffff;
		});
		this.multiplayer.id = Number.isInteger(result.playerId)
			? result.playerId & 3
			: this.multiplayer.id;
		this.multiplayer.error = result.error ? 0x0040 : 0;
		this.multiplayer.busy = 0;
		this.nextEvent = 0;
		this.setClockPin(true);
		if (this.irq) {
			this.core.irq.raiseIRQ(this.core.irq.IRQ_SIO);
		}
		this.core.irq.pollNextEvent();
		return true;
	}
	freeze() {
		return {
			mode: this.mode,
			gpioInput: this.gpioInput,
			sd: this.sd,
			irq: this.irq,
			nextEvent: this.nextEvent,
			normal: {
				busy: this.normal.busy,
				irq: this.normal.irq,
				mode: this.normal.mode,
				baud: this.normal.baud,
				internalClock: this.normal.internalClock,
				send: this.normal.send
			},
			multiplayer: {
				baud: this.multiplayer.baud,
				si: this.multiplayer.si,
				id: this.multiplayer.id,
				error: this.multiplayer.error,
				busy: this.multiplayer.busy,
				send: this.multiplayer.send,
				states: this.multiplayer.states.slice()
			},
			uart: {
				control: this.uart.control,
				txFIFO: this.uart.txFIFO.slice(),
				rxFIFO: this.uart.rxFIFO.slice(),
				txShift: this.uart.txShift
					? Object.assign({}, this.uart.txShift)
					: null,
				error: this.uart.error,
				ctsReady: this.uart.ctsReady
			},
			battleChipGate: this.battleChipGate.freeze()
		};
	}
	defrost(frost) {
		if (!frost) {
			this.clear();
			return;
		}

		this.mode = frost.mode;
		this.previousMode = frost.mode;
		this.gpioInput =
			typeof frost.gpioInput == "number" ? frost.gpioInput & 0x000f : 0x000f;
		this.sd = frost.sd;
		this.irq = frost.irq;
		this.nextEvent = frost.nextEvent || 0;
		this.normal = Object.assign(
			{
				busy: false,
				irq: false,
				mode: this.SIO_NORMAL_8,
				baud: 0,
				internalClock: false,
				send: 0
			},
			frost.normal || {}
		);
		this.multiplayer = frost.multiplayer || this.multiplayer;
		var restoredUART = Object.assign(
			{
				control: 0,
				txFIFO: [],
				rxFIFO: [],
				txShift: null,
				error: false,
				ctsReady: false
			},
			frost.uart || {}
		);
		restoredUART.control &= 0x4f8f;
		var fifoCapacity = restoredUART.control & 0x0100 ? 4 : 1;
		restoredUART.txFIFO = Array.isArray(restoredUART.txFIFO)
			? restoredUART.txFIFO
				.filter(Number.isInteger)
				.slice(0, fifoCapacity)
				.map(function (value) { return value & 0xff; })
			: [];
		restoredUART.rxFIFO = Array.isArray(restoredUART.rxFIFO)
			? restoredUART.rxFIFO
				.filter(Number.isInteger)
				.slice(0, fifoCapacity)
				.map(function (value) { return value & 0xff; })
			: [];
		if (
			!restoredUART.txShift ||
			!Number.isInteger(restoredUART.txShift.value) ||
			!Number.isInteger(restoredUART.txShift.baud) ||
			!Number.isInteger(restoredUART.txShift.dataBits)
		) {
			restoredUART.txShift = null;
		} else {
			restoredUART.txShift.value &= 0xff;
		}
		restoredUART.error = !!restoredUART.error;
		restoredUART.ctsReady = !!restoredUART.ctsReady;
		this.uart = restoredUART;
		if (frost.battleChipGate) {
			if (!this.battleChipGate.defrost(frost.battleChipGate)) {
				throw new TypeError("Invalid BattleChip Gate state");
			}
		} else {
			this.battleChipGate.resetProtocol();
		}
		if (this.linkLayer && typeof this.linkLayer.onStateRestore == "function") {
			this.linkLayer.onStateRestore();
		}
		if (this.mode == this.SIO_MULTI) {
			this.setClockPin(!this.multiplayer.busy);
		}
	}
	read(slot) {
		switch (this.mode) {
			case this.SIO_NORMAL_32:
				if (slot < 2) {
					return this.core.io.registers[
						(this.core.io.SIODATA32_LO >> 1) + slot
					];
				}
				break;
			case this.SIO_MULTI:
				return this.multiplayer.states[slot];
		}
		// SIOMULTI0-3 are only active in multiplayer mode. Other serial modes
		// leave these unused registers as ordinary readable I/O backing values.
		return this.core.io.registers[
			(this.core.io.SIOMULTI0 >> 1) + slot
		];
	}
	readData8() {
		if (this.mode == this.SIO_UART) {
			return this.readUARTData();
		}
		var value = this.core.io.registers[this.core.io.SIODATA8 >> 1];
		return this.mode == this.SIO_NORMAL_8 ? value & 0x00ff : value;
	}
	setUARTOutputHandler(handler) {
		this.uartOutputHandler = typeof handler == "function" ? handler : null;
	}
	setUARTCTS(ready) {
		this.uart.ctsReady = !!ready;
		this.pumpUARTTransmitter();
	}
	writeUARTData(value) {
		if (
			this.mode != this.SIO_UART ||
			!Number.isInteger(value) ||
			value < 0 ||
			value > 0xffff
		) {
			return false;
		}
		var uart = this.uart;
		var dataMask = uart.control & 0x0080 ? 0x00ff : 0x007f;
		value &= dataMask;
		var fifoEnabled = !!(uart.control & 0x0100);
		if (fifoEnabled) {
			if (uart.txFIFO.length >= 4) {
				return false;
			}
		} else if (uart.txShift || uart.txFIFO.length) {
			return false;
		}
		uart.txFIFO.push(value);
		this.core.io.registers[this.core.io.SIODATA8 >> 1] = value;
		this.pumpUARTTransmitter();
		return true;
	}
	readUARTData() {
		if (this.mode != this.SIO_UART || !this.uart.rxFIFO.length) {
			return 0;
		}
		var wasReady = this.isUARTReceiveReady();
		var value = this.uart.rxFIFO.shift() & 0x00ff;
		var io = this.core.io;
		io.registers[io.SIODATA8 >> 1] = this.uart.rxFIFO.length
			? this.uart.rxFIFO[0] & 0x00ff
			: value;
		if (
			wasReady !== this.isUARTReceiveReady() &&
			this.linkLayer &&
			typeof this.linkLayer.sendUARTReady == "function"
		) {
			this.linkLayer.sendUARTReady();
		}
		return value;
	}
	isUARTReceiveReady() {
		if (this.mode != this.SIO_UART || !(this.uart.control & 0x0800)) {
			return false;
		}
		return (
			this.uart.rxFIFO.length <
			(this.uart.control & 0x0100 ? 4 : 1)
		);
	}
	receiveUARTByte(value, status) {
		if (
			this.mode != this.SIO_UART ||
			!(this.uart.control & 0x0800) ||
			!Number.isInteger(value) ||
			value < 0 ||
			value > 0xff
		) {
			return false;
		}
		status = status || {};
		var uart = this.uart;
		var parityError = !!(uart.control & 0x0200) && !!status.parityError;
		if (status.framingError || parityError) {
			this.setUARTError();
			return false;
		}
		var fifoEnabled = !!(uart.control & 0x0100);
		var capacity = fifoEnabled ? 4 : 1;
		if (uart.rxFIFO.length >= capacity) {
			this.setUARTError();
			return false;
		}
		var mask = uart.control & 0x0080 ? 0x00ff : 0x007f;
		uart.rxFIFO.push(value & mask);
		this.core.io.registers[this.core.io.SIODATA8 >> 1] = uart.rxFIFO[0];
		if (
			uart.control & 0x4000 &&
			(!fifoEnabled || uart.rxFIFO.length == capacity)
		) {
			this.core.irq.raiseIRQ(this.core.irq.IRQ_SIO);
		}
		if (
			this.linkLayer &&
			typeof this.linkLayer.sendUARTReady == "function" &&
			!this.isUARTReceiveReady()
		) {
			this.linkLayer.sendUARTReady();
		}
		return true;
	}
	pumpUARTTransmitter() {
		var uart = this.uart;
		if (
			this.mode != this.SIO_UART ||
			uart.txShift ||
			!uart.txFIFO.length ||
			!(uart.control & 0x0400) ||
			((uart.control & 0x0004) && !uart.ctsReady)
		) {
			return false;
		}
		var dataBits = uart.control & 0x0080 ? 8 : 7;
		var parityEnabled = !!(uart.control & 0x0200);
		var baud = this.BAUD[uart.control & 0x0003];
		var frameBits = 1 + dataBits + (parityEnabled ? 1 : 0) + 1;
		uart.txShift = {
			value: uart.txFIFO.shift() & 0x00ff,
			baud: baud,
			dataBits: dataBits,
			parityEnabled: parityEnabled,
			oddParity: !!(uart.control & 0x0008)
		};
		this.nextEvent =
			this.core.cpu.cycles +
			Math.ceil((this.UART_CPU_FREQUENCY * frameBits) / baud);
		this.core.irq.pollNextEvent();
		return true;
	}
	completeUARTTransfer() {
		var uart = this.uart;
		var completed = uart.txShift;
		if (!completed) {
			return false;
		}
		uart.txShift = null;
		if (this.uartOutputHandler) {
			try {
				this.uartOutputHandler(completed.value, {
					baud: completed.baud,
					dataBits: completed.dataBits,
					parityEnabled: completed.parityEnabled,
					oddParity: completed.oddParity
				});
			} catch (error) {
				this.core.WARN(
					"UART output handler failed: " +
						(error && error.message ? error.message : String(error))
				);
			}
		}
		if (this.linkLayer && typeof this.linkLayer.sendUARTByte == "function") {
			try {
				this.linkLayer.sendUARTByte(completed.value, completed);
			} catch (error) {
				this.core.WARN(
					"UART link failed: " +
						(error && error.message ? error.message : String(error))
				);
			}
		}
		if (uart.txFIFO.length) {
			this.pumpUARTTransmitter();
		} else if (uart.control & 0x4000) {
			// Without FIFO, each completed character requests an interrupt. With
			// FIFO, the interrupt marks the end of the queued transmit batch.
			this.core.irq.raiseIRQ(this.core.irq.IRQ_SIO);
		}
		return true;
	}
	setUARTError() {
		this.uart.error = true;
		if (this.uart.control & 0x4000) {
			this.core.irq.raiseIRQ(this.core.irq.IRQ_SIO);
		}
	}
	cancelUARTTransfer() {
		this.uart.txFIFO.length = 0;
		this.uart.rxFIFO.length = 0;
		this.uart.txShift = null;
		this.nextEvent = 0;
	}
}
