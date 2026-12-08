const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const context = vm.createContext({
	hex(value, digits) {
		return (value >>> 0).toString(16).padStart(digits, "0");
	}
});
vm.runInContext(
	`${fs.readFileSync(path.join(root, "js/io.js"), "utf8")}\n` +
		"globalThis.IOTest = GameBoyAdvanceIO;\n" +
		`${fs.readFileSync(path.join(root, "js/sio.js"), "utf8")}\n` +
		"globalThis.SIOTest = GameBoyAdvanceSIO;",
	context
);

function makeMachine() {
	const io = new context.IOTest();
	const sio = new context.SIOTest();
	const interrupts = [];
	const polls = [];
	const core = {
		cpu: { cycles: 100 },
		io,
		sio,
		INFO() {},
		WARN() {},
		STUB(message) { throw new Error(message); },
		irq: {
			IRQ_SIO: 7,
			pollNextEvent() { polls.push(true); },
			raiseIRQ(value) { interrupts.push(value); }
		}
	};
	io.core = core;
	io.sio = sio;
	io.registers = new Uint16Array(0x200);
	sio.core = core;
	sio.clear();
	io.store16(io.RCNT, 0);
	return { core, io, sio, interrupts, polls };
}

function enterUART(machine, control = 0) {
	machine.io.store16(machine.io.SIOCNT, 0x3000 | control);
	assert.equal(machine.sio.mode, machine.sio.SIO_UART);
}

function finishNextCharacter(machine) {
	assert.ok(machine.sio.nextEvent > machine.core.cpu.cycles);
	machine.core.cpu.cycles = machine.sio.nextEvent;
	machine.sio.updateTimers();
}

test("UART control register reports mode and FIFO status and clears errors on read", () => {
	const machine = makeMachine();
	enterUART(machine, 0x4000 | 0x0800 | 0x0100 | 0x0080);

	let control = machine.io.loadU16(machine.io.SIOCNT);
	assert.equal(control & 0x3000, 0x3000);
	assert.equal(control & 0x0020, 0x0020, "empty RX FIFO reports empty");
	assert.equal(control & 0x0100, 0x0100);
	assert.equal(machine.io.loadU16(machine.io.RCNT) & 0x0003, 0x0001);
	assert.equal(machine.io.loadU16(machine.io.RCNT) & 0x000c, 0x000c, "unused UART input pins idle high");
	machine.sio.setUARTCTS(true);
	assert.equal(machine.io.loadU16(machine.io.RCNT) & 0x0001, 0);

	assert.equal(machine.sio.receiveUARTByte(0x42), true);
	control = machine.io.loadU16(machine.io.SIOCNT);
	assert.equal(control & 0x0020, 0, "received data clears the empty flag");
	assert.equal(machine.io.loadU8(machine.io.SIODATA8 | 1), 0);
	assert.equal(machine.sio.uart.rxFIFO.length, 1, "high-byte reads do not pop data");
	assert.equal(machine.io.loadU16(machine.io.SIODATA8), 0x42);
	assert.equal(machine.io.loadU16(machine.io.SIOCNT) & 0x0020, 0x0020);

	for (const byte of [1, 2, 3, 4]) {
		assert.equal(machine.sio.receiveUARTByte(byte), true);
	}
	assert.equal(machine.io.loadU16(machine.io.SIOCNT) & 0x0010, 0);
	assert.equal(machine.sio.receiveUARTByte(5), false, "full FIFO drops overflow byte");
	assert.equal(machine.io.loadU16(machine.io.RCNT) & 0x0002, 0x0002);
	control = machine.io.loadU16(machine.io.SIOCNT);
	assert.equal(control & 0x0040, 0x0040, "receive overflow sets error");
	assert.equal(machine.io.loadU16(machine.io.SIOCNT) & 0x0040, 0);
	assert.equal(machine.interrupts.length, 2, "RX FIFO full and overflow request IRQs");
});

test("UART mode leaves multiplayer data registers readable as I/O backing", () => {
	const machine = makeMachine();
	const registers = [
		machine.io.SIOMULTI0,
		machine.io.SIOMULTI1,
		machine.io.SIOMULTI2,
		machine.io.SIOMULTI3
	];
	const values = [0x1234, 0x5678, 0x9abc, 0xdef0];
	enterUART(machine);
	machine.core.STUB = () => {};
	registers.forEach((address, index) => {
		machine.io.store16(address, values[index]);
	});
	machine.core.STUB = (message) => { throw new Error(message); };

	registers.forEach((address, index) => {
		assert.equal(machine.io.loadU16(address), values[index]);
	});
});

test("UART non-FIFO transmit honors enable, CTS, frame settings, baud timing, and IRQ", () => {
	const machine = makeMachine();
	const sent = [];
	machine.sio.setUARTOutputHandler((byte, frame) => sent.push({ byte, frame }));
	enterUART(machine, 0x4000 | 0x0400 | 0x0200 | 0x0008 | 0x0004 | 0x0003);

	assert.equal(machine.io.store16(machine.io.SIODATA8, 0x01c1), undefined);
	assert.equal(machine.sio.nextEvent, 0, "CTS blocks send until remote SC is low");
	assert.equal(machine.io.loadU16(machine.io.SIOCNT) & 0x0010, 0x0010);
	machine.sio.setUARTCTS(true);
	const frameCycles = Math.ceil((16777216 * 10) / 115200);
	assert.equal(machine.sio.nextEvent, machine.core.cpu.cycles + frameCycles);
	assert.equal(machine.io.store16(machine.io.SIODATA8, 0x55), undefined);
	assert.equal(machine.sio.uart.txFIFO.length, 0, "single-register mode rejects writes while full");

	machine.core.cpu.cycles += frameCycles - 1;
	machine.sio.updateTimers();
	assert.deepEqual(sent, []);
	finishNextCharacter(machine);
	assert.equal(sent.length, 1);
	assert.equal(sent[0].byte, 0x41, "7-bit mode masks the high bit");
	assert.deepEqual(
		JSON.parse(JSON.stringify(sent[0].frame)),
		{ baud: 115200, dataBits: 7, parityEnabled: true, oddParity: true }
	);
	assert.deepEqual(machine.interrupts, [7]);
	assert.equal(machine.io.loadU16(machine.io.SIOCNT) & 0x0010, 0);
});

test("UART FIFO transmits the shift byte and four queued bytes in order", () => {
	const machine = makeMachine();
	const sent = [];
	machine.sio.setUARTOutputHandler((byte) => sent.push(byte));
	enterUART(machine, 0x4000 | 0x0400 | 0x0100 | 0x0080);

	for (let byte = 0x10; byte < 0x15; ++byte) {
		assert.equal(machine.io.store16(machine.io.SIODATA8, byte), undefined);
	}
	assert.equal(machine.sio.uart.txFIFO.length, 4);
	assert.equal(machine.io.loadU16(machine.io.SIOCNT) & 0x0010, 0x0010);
	assert.equal(machine.io.store16(machine.io.SIODATA8, 0x15), undefined);
	assert.equal(machine.sio.uart.txFIFO.length, 4, "writes past four FIFO bytes are dropped");

	for (let i = 0; i < 5; ++i) {
		finishNextCharacter(machine);
	}
	assert.deepEqual(sent, [0x10, 0x11, 0x12, 0x13, 0x14]);
	assert.equal(machine.io.loadU16(machine.io.SIOCNT) & 0x0010, 0);
	assert.deepEqual(machine.interrupts, [7], "FIFO batch completion requests one IRQ");
});

test("UART receive errors are dropped and FIFO mode changes reset buffered data", () => {
	const machine = makeMachine();
	enterUART(machine, 0x4000 | 0x0800 | 0x0200 | 0x0100 | 0x0080);
	assert.equal(machine.sio.receiveUARTByte(0x24, { parityError: true }), false);
	assert.equal(machine.sio.uart.rxFIFO.length, 0);
	assert.equal(machine.io.loadU16(machine.io.SIOCNT) & 0x0040, 0x0040);
	assert.equal(machine.sio.uart.error, false, "reading SIOCNT acknowledges the error");

	assert.equal(machine.sio.receiveUARTByte(0x21), true);
	assert.equal(machine.io.store16(machine.io.SIODATA8, 0x31), undefined);
	machine.io.store16(machine.io.SIOCNT, 0x3000 | 0x0800 | 0x0400 | 0x0080);
	assert.deepEqual(Array.from(machine.sio.uart.rxFIFO), []);
	assert.deepEqual(Array.from(machine.sio.uart.txFIFO), []);
});

test("UART pending transmit state survives save states and mode changes cancel it", () => {
	const machine = makeMachine();
	enterUART(machine, 0x4000 | 0x0400 | 0x0100 | 0x0080);
	machine.io.store16(machine.io.SIODATA8, 0x61);
	machine.io.store16(machine.io.SIODATA8, 0x62);
	const frozen = machine.sio.freeze();

	machine.sio.defrost(frozen);
	assert.equal(machine.sio.uart.txShift.value, 0x61);
	assert.deepEqual(Array.from(machine.sio.uart.txFIFO), [0x62]);
	assert.equal(machine.sio.nextEvent, frozen.nextEvent);

	machine.io.store16(machine.io.SIOCNT, 0x0000);
	assert.equal(machine.sio.mode, machine.sio.SIO_NORMAL_8);
	assert.equal(machine.sio.nextEvent, 0);
	assert.equal(machine.sio.uart.txShift, null);
	assert.deepEqual(Array.from(machine.sio.uart.txFIFO), []);
});

test("UART ignores high-byte writes and contains output adapter failures", () => {
	const machine = makeMachine();
	const warnings = [];
	machine.core.WARN = (message) => warnings.push(message);
	enterUART(machine, 0x4000 | 0x0400 | 0x0080);
	machine.io.store8(machine.io.SIODATA8 | 1, 0x55);
	assert.equal(machine.sio.uart.txShift, null);

	machine.sio.setUARTOutputHandler(() => { throw new Error("port closed"); });
	machine.io.store8(machine.io.SIODATA8, 0x35);
	finishNextCharacter(machine);
	assert.match(warnings[0], /port closed/);
	assert.deepEqual(machine.interrupts, [7]);
});
