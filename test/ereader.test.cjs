const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const context = vm.createContext({ console, Blob });
for (const file of ["js/util.js", "js/mmu.js", "js/savedata.js", "js/ereader.js"]) {
	vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context, {
		filename: file
	});
}

const MMU = vm.runInContext("GameBoyAdvanceMMU", context);
const EReader = vm.runInContext("GameBoyAdvanceEReader", context);

function makeMachine(code = "PEAJ") {
	const mmu = new MMU();
	mmu.core = {
		io: {
			DMA0CNT_HI: 0,
			DMA1CNT_HI: 0,
			DMA2CNT_HI: 0,
			DMA3CNT_HI: 0
		},
		irq: {
			IRQ_GAMEPAK: 13,
			dma: [{}, {}, {}, {}],
			scheduleIRQ() {}
		}
	};
	mmu.cpu = { cycles: 0, gprs: [] };
	mmu.clear();
	const rom = new ArrayBuffer(0x200);
	const view = new DataView(rom);
	view.setUint8(0xb2, 0x96);
	for (let i = 0; i < code.length && i < 4; ++i) {
		view.setUint8(0xac + i, code.charCodeAt(i));
	}
	mmu.loadRom(rom, true);
	return mmu;
}

test("e-Reader product codes select the reader and 128 KiB Flash save", () => {
	for (const code of ["PEAJ", "PSAJ", "PSAE"]) {
		const mmu = makeMachine(code);
		assert.ok(mmu.cart.ereader instanceof EReader);
		assert.equal(mmu.cart.saveType, "FLASH1M_V");
		assert.equal(mmu.save.buffer.byteLength, 0x20000);
		assert.equal(mmu.save.writePending, true);
	}
	assert.equal(makeMachine("TEST").cart.ereader, undefined);
});

test("e-Reader ROM and Flash registers use their cartridge bus windows", () => {
	const mmu = makeMachine();
	const reader = mmu.cart.ereader;
	mmu.store16(0x0df80000, 0x0b);
	assert.equal(mmu.load16(0x0df80000), 0x0b);
	mmu.store16(0x0dfa0000, 2);
	assert.equal(mmu.load16(0x0dfa0000), 4);
	reader.data[0x24] = 0x78;
	reader.data[0x25] = 0x56;
	assert.equal(mmu.loadU16(0x0dfc0024), 0x5678);
	assert.equal(mmu.loadU16(0x0dfc0088), 0);

	mmu.store8(0x0e00ffb2, 0x34);
	mmu.store8(0x0e00ffb3, 0x12);
	assert.equal(reader.registerLed, 0x1234);
	assert.equal(mmu.loadU8(0x0e00ffb0), 0);
	assert.equal(mmu.loadU8(0x0e00ffb1), 0x80);
	mmu.store8(0x0e000010, 0x5a);
	assert.equal(mmu.loadU8(0x0e000010), 0xff);
});

test("e-Reader serial writes, card formats, and bounded queue work", () => {
	const mmu = makeMachine();
	const reader = mmu.cart.ereader;
	function sendByte(value) {
		for (let bit = 7; bit >= 0; --bit) {
			const line = 0x04 | ((value >>> bit) & 1);
			reader.writeFlash(0xffb0, line | 0x02);
			reader.writeFlash(0xffb0, line);
		}
	}
	reader.writeFlash(0xffb0, 0x03);
	reader.writeFlash(0xffb0, 0x02);
	reader.writeFlash(0xffb0, 0x00);
	sendByte(0x22);
	sendByte(0x10);
	sendByte(0xa5);
	assert.equal(reader.serial[0x10], 0xa5);

	for (const size of EReader.CARD_SIZES) {
		const card = new Uint8Array(size);
		card.fill(0xa5);
		assert.equal(mmu.queueEReaderCard(card), true);
		reader.scanCard();
		assert.equal(reader.dots.byteLength, 1420 * 40);
		assert.ok(reader.dots.some((value) => value === 1));
	}
	assert.equal(mmu.queueEReaderCard(new Uint8Array(1234)), false);
	for (let i = 0; i < 16; ++i) {
		assert.equal(mmu.queueEReaderCard(new Uint8Array(1308)), true);
	}
	assert.equal(mmu.queueEReaderCard(new Uint8Array(1308)), false);
	assert.equal(reader.cards.length, 16);
});

test("e-Reader can load a card queued after an empty scan", () => {
	const reader = makeMachine().cart.ereader;
	reader.readData();
	assert.equal(reader.dots, null);
	assert.ok(reader.data.every((value) => value === 0));

	const card = new Uint8Array(3520);
	card.fill(0xff);
	assert.equal(reader.queueCard(card), true);
	reader.readData();
	assert.ok(reader.dots.some((value) => value === 1));
	assert.equal(reader.cards.length, 0);
});

test("e-Reader scan state and queued cards restore safely", () => {
	const mmu = makeMachine();
	const reader = mmu.cart.ereader;
	assert.equal(mmu.queueEReaderCard(new Uint8Array(1344)), true);
	reader.scanCard();
	reader.scanX = 210;
	reader.scanY = 14;
	reader.registerLed = 0x1234;
	assert.equal(mmu.queueEReaderCard(new Uint8Array(1308)), true);
	const saved = mmu.freeze(true);
	reader.scanX = 0;
	reader.registerLed = 0;
	reader.cards.length = 0;
	const validated = mmu.validateStateSnapshot(saved);
	mmu.defrost(saved, validated);
	assert.equal(reader.scanX, 210);
	assert.equal(reader.scanY, 14);
	assert.equal(reader.registerLed, 0x1234);
	assert.equal(reader.dots.length, 1420 * 40);
	assert.equal(reader.cards.length, 1);
	assert.equal(reader.cards[0].length, 1308);

	const invalid = mmu.freeze(true);
	invalid.ereader.data = new ArrayBuffer(4);
	assert.throws(() => mmu.validateStateSnapshot(invalid), /e-Reader register/);
});

test("delayed cartridge IRQs fire on the requested emulated cycle", () => {
	const irqSource = fs.readFileSync(path.join(root, "js/irq.js"), "utf8");
	vm.runInContext(irqSource, context);
	const IRQ = vm.runInContext("GameBoyAdvanceInterruptHandler", context);
	const irq = Object.create(IRQ.prototype);
	let raised = [];
	irq.cpu = { cycles: 100, raiseIRQ() {} };
	irq.core = { ASSERT(condition, message) { assert.ok(condition, message); }, sio: null };
	irq.video = { nextEvent: 500, updateTimers() {} };
	irq.audio = { enabled: false, updateTimers() {} };
	irq.IRQ_GAMEPAK = 13;
	irq.io = { IF: 0x202, registers: new Uint16Array(0x400) };
	irq.timersEnabled = 0;
	irq.timers = [];
	irq.dma = Array.from({ length: 4 }, () => ({ doIrq: false, nextIRQ: 0 }));
	irq.pendingTimedIRQs = [];
	irq.interruptFlags = 0;
	irq.enabledIRQs = 0;
	irq.enable = false;
	irq.stopped = false;
	const raise = irq.raiseIRQ;
	irq.raiseIRQ = function (type) {
		raised.push([type, this.cpu.cycles]);
		return raise.call(this, type);
	};
	irq.scheduleIRQ(irq.IRQ_GAMEPAK, 7);
	assert.equal(irq.nextEvent, 107);
	irq.cpu.cycles = 107;
	irq.updateTimers();
	assert.deepEqual(raised, [[irq.IRQ_GAMEPAK, 107]]);
	assert.equal(irq.pendingTimedIRQs.length, 0);
});
