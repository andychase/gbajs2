class GameBoyAdvanceGPIO {
	constructor(core, rom) {
		this.core = core;
		this.rom = rom;

		this.readWrite = 0;
		this.direction = 0;

		var cart = rom && rom.mmu && rom.mmu.cart;
		var code = cart && cart.code;
		if (code === "RZWJ" || code === "RZWE" || code === "RZWP") {
			this.device = new GameBoyAdvanceWarioWareGPIO(
				this,
				core && core.keypad
			);
		} else if (
			code === "V49J" ||
			code === "V49E" ||
			code === "V49P" ||
			code === "2GBP"
		) {
			this.device = new GameBoyAdvanceCartridgeRumble(
				this,
				core && core.keypad
			);
		} else if (
			code === "U3IJ" ||
			code === "U3IE" ||
			code === "U3IP" ||
			code === "U32J" ||
			code === "U32E" ||
			code === "U32P" ||
			code === "U33J"
		) {
			this.device = new GameBoyAdvanceBoktaiGPIO(
				this,
				core && core.cartridgeLightLevel
			);
		} else {
			this.device = new GameBoyAdvanceRTC(this);
		}
	}
	store16(offset, value) {
		switch (offset) {
			case 0xc4:
				this.device.setPins(value & 0xf);
				break;
			case 0xc6:
				this.direction = value & 0xf;
				this.device.setDirection(this.direction);
				break;
			case 0xc8:
				this.readWrite = value & 1;
				break;
			default:
				throw new Error(
					"BUG: Bad offset passed to GPIO: " + offset.toString(16)
				);
		}
		if (this.readWrite) {
			switch (offset) {
				case 0xc4: {
					// The data register mixes output latches and input pin states.
					var old = this.rom.view.getUint16(offset, true);
					old &= ~this.direction;
					this.rom.view.setUint16(
						offset,
						old | (value & this.direction),
						true
					);
					break;
				}
				case 0xc6:
					this.rom.view.setUint16(offset, this.direction, true);
					break;
				case 0xc8:
					this.rom.view.setUint16(offset, this.readWrite, true);
					break;
			}
		}
	}
	store32(offset, value) {
		// The GPIO window is made of adjacent 16-bit registers. A 32-bit ROM
		// write can cover two registers, but the word at 0xC8 must not spill into
		// ordinary ROM bytes at 0xCA.
		this.store16(offset, value & 0xffff);
		if (offset + 2 < 0xca) {
			this.store16(offset + 2, value >>> 16);
		}
	}
	outputPins(nybble) {
		if (this.readWrite) {
			var old = this.rom.view.getUint16(0xc4, true);
			old &= this.direction;
			this.rom.view.setUint16(
				0xc4,
				old | (nybble & ~this.direction & 0xf),
				true
			);
		}
	}
	dispose() {
		if (this.device && typeof this.device.dispose === "function") {
			this.device.dispose();
		}
	}
}

class GameBoyAdvanceCartridgeRumble {
	constructor(gpio, keypad) {
		this.gpio = gpio;
		this.keypad = keypad;
		this.pins = 0;
		this.direction = 0;
		this.rumbleActive = false;
		this.rumbleActuator = null;
		this.rumbleUnavailable = false;
		this.lastRumbleAt = -Infinity;
	}
	setPins(nybble) {
		this.pins = nybble & 0xf;
		this.updateRumble();
	}
	setDirection(direction) {
		this.direction = direction & 0xf;
		this.updateRumble();
	}
	getActuator() {
		var gamepads = this.keypad && this.keypad.gamepads;
		if (!gamepads) {
			return null;
		}
		for (var i = 0; i < gamepads.length; ++i) {
			var gamepad = gamepads[i];
			if (!gamepad || gamepad.connected === false) {
				continue;
			}
			if (gamepad.vibrationActuator) {
				return gamepad.vibrationActuator;
			}
			if (gamepad.hapticActuators && gamepad.hapticActuators.length) {
				return gamepad.hapticActuators[0];
			}
		}
		return null;
	}
	updateRumble() {
		var active = !!((this.direction & 8) && (this.pins & 8));
		if (!active) {
			if (this.rumbleActive) {
				this.stopRumble();
			}
			return;
		}
		this.rumbleActive = true;
		var now = Date.now();
		if (this.rumbleUnavailable || now - this.lastRumbleAt < 120) {
			return;
		}
		var actuator;
		try {
			actuator = this.getActuator();
		} catch (error) {
			this.rumbleUnavailable = true;
			return;
		}
		if (!actuator) {
			return;
		}
		this.lastRumbleAt = now;
		this.rumbleActuator = actuator;
		var result;
		try {
			if (typeof actuator.playEffect === "function") {
				result = actuator.playEffect("dual-rumble", {
					duration: 160,
					strongMagnitude: 0.8,
					weakMagnitude: 0.8
				});
			} else if (typeof actuator.pulse === "function") {
				result = actuator.pulse(0.8, 160);
			} else {
				this.rumbleUnavailable = true;
				return;
			}
		} catch (error) {
			this.rumbleUnavailable = true;
			return;
		}
		try {
			if (result && typeof result.catch === "function") {
				var self = this;
				result.catch(function () {
					self.rumbleUnavailable = true;
				});
			}
		} catch (error) {
			this.rumbleUnavailable = true;
		}
	}
	stopRumble() {
		this.rumbleActive = false;
		var actuator = this.rumbleActuator;
		this.rumbleActuator = null;
		if (actuator) {
			try {
				if (typeof actuator.reset !== "function") {
					return;
				}
				var result = actuator.reset();
				if (result && typeof result.catch === "function") {
					result.catch(function () {});
				}
			} catch (error) {
				// Vibration is optional and some browsers reject it outside input gestures.
			}
		}
	}
	dispose() {
		this.stopRumble();
	}
}

class GameBoyAdvanceWarioWareGPIO extends GameBoyAdvanceCartridgeRumble {
	constructor(gpio, keypad) {
		super(gpio, keypad);
		this.sample = 0x6c0;
		this.clockCount = 0;
	}
	setPins(nybble) {
		var previousPins = this.pins;
		this.pins = nybble & 0xf;
		var startRising =
			(this.direction & 1) && !(previousPins & 1) && (this.pins & 1);
		if (startRising) {
			this.sample = this.readGyroSample();
			// The game reads before each falling clock edge. The first read is
			// the initial dummy bit; each falling edge advances the serial output.
			this.clockCount = 0;
			this.gpio.outputPins(0);
		} else if (
			(this.direction & 2) &&
			(previousPins & 2) &&
			!(this.pins & 2)
		) {
			this.clockCount = Math.min(16, this.clockCount + 1);
			this.gpio.outputPins(this.readGyroBit() << 2);
		}
		this.updateRumble();
	}
	readGyroSample() {
		var axis = null;
		if (this.keypad && typeof this.keypad.getGamepadAxis === "function") {
			axis = this.keypad.getGamepadAxis(2);
			if (axis === null) {
				axis = this.keypad.getGamepadAxis(0);
			}
		}
		if (typeof axis !== "number" || !isFinite(axis)) {
			axis = 0;
		}
		axis = Math.max(-1, Math.min(1, axis));
		if (Math.abs(axis) < 0.12 && this.keypad) {
			var down = this.keypad.currentDown;
			var left = !(down & (1 << this.keypad.LEFT));
			var right = !(down & (1 << this.keypad.RIGHT));
			axis = left === right ? 0 : left ? -1 : 1;
		}
		if (axis < 0) {
			return Math.round(0x6c0 + axis * (0x6c0 - 0x354));
		}
		return Math.round(0x6c0 + axis * (0x9e3 - 0x6c0));
	}
	readGyroBit() {
		if (this.clockCount < 4 || this.clockCount > 15) {
			return 0;
		}
		var bit = 15 - this.clockCount;
		return (this.sample >>> bit) & 1;
	}
}

class GameBoyAdvanceTiltSensor {
	constructor(keypad) {
		this.keypad = keypad;
		this.armed = false;
		this.x = 0x3a0;
		this.y = 0x3a0;
	}
	write(offset, value) {
		value &= 0xff;
		if (offset === 0x8000) {
			this.armed = value === 0x55;
			return true;
		}
		if (offset === 0x8100) {
			if (this.armed && value === 0xaa) {
				this.sample();
			}
			this.armed = false;
			return true;
		}
		return false;
	}
	read(offset) {
		switch (offset) {
			case 0x8200:
				return this.x & 0xff;
			case 0x8300:
				return ((this.x >>> 8) & 0xf) | 0x80;
			case 0x8400:
				return this.y & 0xff;
			case 0x8500:
				return (this.y >>> 8) & 0xf;
			default:
				return null;
		}
	}
	sampleAxis(axisIndex) {
		var axis = null;
		if (this.keypad && typeof this.keypad.getGamepadAxis === "function") {
			axis = this.keypad.getGamepadAxis(axisIndex);
		}
		if (typeof axis !== "number" || !isFinite(axis)) {
			axis = 0;
		}
		axis = Math.max(-1, Math.min(1, axis));
		return Math.max(0, Math.min(0xfff, Math.round(0x3a0 + axis * 0xe0)));
	}
	sample() {
		this.x = this.sampleAxis(0);
		this.y = this.sampleAxis(1);
	}
}

class GameBoyAdvanceRTC {
	constructor(gpio) {
		this.gpio = gpio;

		// PINOUT: SCK | SIO | CS | -
		this.pins = 0;
		this.direction = 0;

		this.totalBytes = [
		0, // Force reset
		0, // Empty
		7, // Date/Time
		0, // Force IRQ
		1, // Control register
		0, // Empty
		3, // Time
			0 // Empty
		];
		this.bytesRemaining = 0;

		// Transfer sequence:
		// == Initiate
		// > HI | - | LO | -
		// > HI | - | HI | -
		// == Transfer bit (x8)
		// > LO | x | HI | -
		// > HI | - | HI | -
		// < ?? | x | ?? | -
		// == Terminate
		// >  - | - | LO | -
		this.transferStep = 0;

		this.reading = 0;
		this.bitsRead = 0;
		this.bits = 0;
		this.command = -1;

		this.control = 0x40;
		this.time = [
		0, // Year
		0, // Month
		0, // Day
		0, // Day of week
		0, // Hour
		0, // Minute
			0 // Second
		];
	}
	setPins(nybble) {
		switch (this.transferStep) {
			case 0:
				if ((nybble & 5) == 1) {
					this.transferStep = 1;
				}
				break;
			case 1:
				if (nybble & 4) {
					this.transferStep = 2;
				}
				break;
			case 2:
				// Dropping chip select aborts a transfer regardless of the clock
				// level. Check it before interpreting a low SCK as a data phase.
				if (!(nybble & 4)) {
					this.bitsRead = 0;
					this.bytesRemaining = 0;
					this.command = -1;
					this.transferStep = 0;
					this.gpio.outputPins(2);
				} else if (!(nybble & 1)) {
					this.bits &= ~(1 << this.bitsRead);
					this.bits |= ((nybble & 2) >> 1) << this.bitsRead;
				} else {
					// The CPU drives SIO only while sending command data.
					if (this.direction & 2 && !this.reading) {
						++this.bitsRead;
						if (this.bitsRead == 8) {
							this.processByte();
						}
					} else {
						this.gpio.outputPins(
							5 | (this.sioOutputPin() << 1)
						);
						++this.bitsRead;
						if (this.bitsRead == 8) {
							--this.bytesRemaining;
							if (this.bytesRemaining <= 0) {
								this.command = -1;
							}
							this.bitsRead = 0;
						}
					}
				}
				break;
		}

		this.pins = nybble & 7;
	}
	setDirection(direction) {
		this.direction = direction;
	}
	processByte() {
		--this.bytesRemaining;
		switch (this.command) {
			case -1:
				if ((this.bits & 0x0f) == 0x06) {
					this.command = (this.bits >> 4) & 7;
					this.reading = this.bits & 0x80;

					this.bytesRemaining = this.totalBytes[this.command];
					switch (this.command) {
						case 0:
							this.control = 0;
							break;
						case 2:
						case 6:
							this.updateClock();
							break;
					}
				} else {
					this.gpio.core.WARN(
						"Invalid RTC command byte: " + this.bits.toString(16)
					);
				}
				break;
			case 4:
				// Control
				// Keep the writable control/status bits visible on later reads.
				this.control = this.bits & 0x6a;
				break;
		}
		this.bits = 0;
		this.bitsRead = 0;
		if (!this.bytesRemaining) {
			this.command = -1;
		}
	}
	sioOutputPin() {
		var outputByte = 0;
		switch (this.command) {
			case 4:
				outputByte = this.control;
				break;
			case 2:
			case 6:
				outputByte = this.time[7 - this.bytesRemaining];
				break;
		}
		var output = (outputByte >> this.bitsRead) & 1;
		return output;
	}
	updateClock(date) {
		date = date || new Date();
		// The GBA cartridge RTC stores years 2000-2099 as two BCD digits.
		this.time[0] = this.bcd(date.getFullYear() % 100);
		this.time[1] = this.bcd(date.getMonth() + 1);
		this.time[2] = this.bcd(date.getDate());
		// RTC weekday numbering starts at Sunday (0), matching Date#getDay().
		this.time[3] = date.getDay();
		if (this.control & 0x40) {
			// 24 hour
			this.time[4] = this.bcd(date.getHours());
		} else {
			// GBA RTC 12-hour mode encodes 12 o'clock as 00 and stores PM in bit 7.
			this.time[4] = this.bcd(date.getHours() % 12);
			if (date.getHours() >= 12) {
				this.time[4] |= 0x80;
			}
		}
		this.time[5] = this.bcd(date.getMinutes());
		this.time[6] = this.bcd(date.getSeconds());
	}
	bcd(binary) {
		var counter = binary % 10;
		binary /= 10;
		counter += binary % 10 << 4;
		return counter;
	}
}

class GameBoyAdvanceBoktaiGPIO {
	constructor(gpio, lightLevel) {
		this.gpio = gpio;
		this.rtc = new GameBoyAdvanceRTC(gpio);
		this.lightSensor = new GameBoyAdvanceLightSensor(gpio, lightLevel);
		this.pins = 0;
	}
	setPins(pins) {
		this.pins = pins & 0xf;
		this.rtc.setPins(this.pins);
		this.lightSensor.setPins(this.pins);
	}
	setDirection(direction) {
		this.rtc.setDirection(direction);
		this.lightSensor.setDirection(direction);
		this.lightSensor.setPins(this.pins);
	}
	setLightLevel(level) {
		this.lightSensor.setLightLevel(level);
	}
}

class GameBoyAdvanceLightSensor {
	constructor(gpio, lightLevel) {
		this.gpio = gpio;
		this.pins = 0;
		this.direction = 0;
		this.counter = 0;
		this.edge = false;
		this.sample = 0xff;
		this.lightLevel = 0;
		this.setLightLevel(lightLevel);
	}
	setLightLevel(level) {
		level = Number(level);
		if (!isFinite(level)) {
			level = 0;
		}
		this.lightLevel = Math.max(0, Math.min(100, Math.round(level)));
	}
	getSample() {
		// mGBA's no-sensor default is 0xFF; brighter simulated light reaches
		// the sensor threshold sooner, down to the brightest table value 5.
		return 0xff - Math.round((this.lightLevel * 250) / 100);
	}
	setPins(pins) {
		this.pins = pins & 0xf;
		// Boktai uses pin 2 as chip select; while selected, RTC owns the pins.
		if (this.pins & 4) {
			return;
		}
		if (this.pins & 2) {
			this.counter = 0;
			this.edge = true;
			this.sample = this.getSample();
		}
		if ((this.pins & 1) && this.edge) {
			++this.counter;
		}
		this.edge = !(this.pins & 1);
		this.gpio.outputPins(
			(this.counter >= this.sample ? 8 : 0) | (this.pins & 7)
		);
	}
	setDirection(direction) {
		this.direction = direction & 0xf;
	}
}
