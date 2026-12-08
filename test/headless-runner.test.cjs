const assert = require("node:assert/strict");
const fs = require("node:fs");
const crypto = require("node:crypto");
const os = require("node:os");
const path = require("node:path");
const v8 = require("node:v8");
const { spawnSync } = require("node:child_process");
const test = require("node:test");

const {
	makeInputSchedule,
	normalizeCheckpointState,
	runHeadlessRom: runHeadlessRomWithBios,
	validateCheckpoint
} = require("../scripts/headless-runner.js");
const {
	parseArguments: parseBenchmarkArguments,
	runBenchmark: runEmulatorBenchmark
} = require("../scripts/emulator-benchmark.js");

function runHeadlessRom(options) {
	return runHeadlessRomWithBios({ ...options, directBoot: true });
}

function makeDiagnosticRom() {
	const rom = Buffer.alloc(0x200);
	rom.writeUInt32LE(0xea00002e, 0x00); // Branch to the diagnostic code at 0xC0.
	rom.write("HEADLESS TEST", 0xa0, "ascii");
	rom.write("TEST", 0xac, "ascii");
	rom[0xb2] = 0x96;
	// ARM7TDMI code: select GBA bitmap mode 3, read KEYINPUT, draw red when
	// A is held and green otherwise, draw a blue pixel, then loop.
	rom.set(
		[
			0x01, 0x03, 0xa0, 0xe3, // mov r0, #0x04000000
			0x2c, 0x10, 0x9f, 0xe5, // ldr r1, [pc, #0x2c]
			0xb0, 0x10, 0xc0, 0xe1, // strh r1, [r0]
			0x28, 0x00, 0x9f, 0xe5, // ldr r0, [pc, #0x28]
			0xb0, 0x10, 0xd0, 0xe1, // ldrh r1, [r0]
			0x06, 0x24, 0xa0, 0xe3, // mov r2, #0x06000000
			0x01, 0x00, 0x11, 0xe3, // tst r1, #1 (KEYINPUT A)
			0x1f, 0x30, 0xa0, 0x03, // moveq r3, #0x1f (A pressed: red)
			0x3e, 0x3e, 0xa0, 0x13, // movne r3, #0x3e0 (released: green)
			0xb0, 0x30, 0xc2, 0xe1, // strh r3, [r2]
			0x02, 0x20, 0x82, 0xe2, // add r2, r2, #2
			0x1f, 0x3b, 0xa0, 0xe3, // mov r3, #0x7c00
			0xb0, 0x30, 0xc2, 0xe1, // strh r3, [r2]
			0xfe, 0xff, 0xff, 0xea, // b .
			0x03, 0x04, 0x00, 0x00, // DISPCNT: mode 3 + BG2
			0x30, 0x01, 0x00, 0x04 // KEYINPUT register address.
		],
		0xc0
	);
	return rom;
}

function makeAudioDiagnosticRom() {
	const rom = Buffer.alloc(0x200);
	rom.writeUInt32LE(0xea00002e, 0x00); // Branch to the audio setup at 0xC0.
	rom.write("AUDIO TEST", 0xa0, "ascii");
	rom.write("AUDI", 0xac, "ascii");
	rom[0xb2] = 0x96;
	const writes = [
		[0x04000084, 0x0080], // Enable the master sound circuit.
		[0x04000080, 0x1177], // Route channel 1 to both speakers at full volume.
		[0x04000062, 0xf080], // Channel 1: 50% duty, maximum initial volume.
		[0x04000064, 0x8700] // Trigger channel 1 at a stable tone frequency.
	];
	const instructions = [];
	const literals = [];
	const codeAddress = 0x080000c0;
	const loopAddress = codeAddress + (writes.length * 3 + 1) * 4;
	const literalAddress = loopAddress + 4;
	for (const [address, value] of writes) {
		const addressLiteral = literalAddress + literals.length * 4;
		literals.push(address);
		const addressLdr = codeAddress + instructions.length * 4;
		instructions.push(0xe59f0000 | (addressLiteral - (addressLdr + 8)));
		const valueLiteral = literalAddress + literals.length * 4;
		literals.push(value);
		const valueLdr = codeAddress + instructions.length * 4;
		instructions.push(0xe59f1000 | (valueLiteral - (valueLdr + 8)));
		instructions.push(0xe1c010b0); // strh r1, [r0]
	}
	instructions.push(0xeafffffe); // b .
	instructions.forEach((instruction, index) => {
		rom.writeUInt32LE(instruction >>> 0, codeAddress - 0x08000000 + index * 4);
	});
	literals.forEach((value, index) => {
		rom.writeUInt32LE(value >>> 0, literalAddress - 0x08000000 + index * 4);
	});
	return rom;
}

function makeSramRom() {
	const rom = Buffer.alloc(0x400);
	rom.writeUInt32LE(0xea00007e, 0x00); // Branch to code at 0x200.
	rom.write("SRAM SMOKE", 0xa0, "ascii");
	rom.write("SAVE", 0xac, "ascii");
	rom[0xb2] = 0x96;
	rom.write("SRAM_V", 0xe4, "ascii");
	rom.set(
		[
			0x0e, 0x04, 0xa0, 0xe3, // mov r0, #0x0e000000
			0x5a, 0x10, 0xa0, 0xe3, // mov r1, #0x5a
			0x00, 0x10, 0xc0, 0xe5, // strb r1, [r0]
			0xfe, 0xff, 0xff, 0xea // b .
		],
		0x200
	);
	return rom;
}

function makeRtcSramRom() {
	const rom = makeSramRom();
	rom.write("SIIRTC_V", 0x180, "ascii");
	return rom;
}

function makeSramCopyRom() {
	const rom = Buffer.alloc(0x400);
	rom.writeUInt32LE(0xea00007e, 0x00); // Branch to code at 0x200.
	rom.write("SRAM COPY", 0xa0, "ascii");
	rom.write("COPY", 0xac, "ascii");
	rom[0xb2] = 0x96;
	rom.write("SRAM_V", 0xe4, "ascii");
	rom.set(
		[
			0x0e, 0x04, 0xa0, 0xe3, // mov r0, #0x0e000000
			0x00, 0x10, 0xd0, 0xe5, // ldrb r1, [r0]
			0x01, 0x00, 0x80, 0xe2, // add r0, r0, #1
			0x00, 0x10, 0xc0, 0xe5, // strb r1, [r0]
			0xfe, 0xff, 0xff, 0xea // b .
		],
		0x200
	);
	return rom;
}

function makeFlashRom() {
	const rom = Buffer.alloc(0x300);
	rom.writeUInt32LE(0xea00007e, 0x00); // Branch to code at 0x200.
	rom.write("FLASH SMOKE", 0xa0, "ascii");
	rom.write("SMK1", 0xac, "ascii");
	rom[0xb2] = 0x96;
	rom.write("FLASH512_V", 0xe4, "ascii");
	rom.set(
		[
			0x74, 0x00, 0x9f, 0xe5, // ldr r0, [pc, #0x74] -> 0x0e005555
			0xaa, 0x10, 0xa0, 0xe3, // mov r1, #0xaa
			0x00, 0x10, 0xc0, 0xe5, // strb r1, [r0]
			0x6c, 0x00, 0x9f, 0xe5, // ldr r0, [pc, #0x6c] -> 0x0e002aaa
			0x55, 0x10, 0xa0, 0xe3, // mov r1, #0x55
			0x00, 0x10, 0xc0, 0xe5, // strb r1, [r0]
			0x5c, 0x00, 0x9f, 0xe5, // ldr r0, [pc, #0x5c] -> 0x0e005555
			0xa0, 0x10, 0xa0, 0xe3, // mov r1, #0xa0 (program command)
			0x00, 0x10, 0xc0, 0xe5, // strb r1, [r0]
			0x5c, 0x00, 0x9f, 0xe5, // ldr r0, [pc, #0x5c] -> 0x0e001000
			0x5a, 0x10, 0xa0, 0xe3, // mov r1, #0x5a
			0x00, 0x10, 0xc0, 0xe5, // strb r1, [r0]
			0x44, 0x00, 0x9f, 0xe5, // ldr r0, [pc, #0x44] -> 0x0e005555
			0xaa, 0x10, 0xa0, 0xe3, // mov r1, #0xaa
			0x00, 0x10, 0xc0, 0xe5, // strb r1, [r0]
			0x3c, 0x00, 0x9f, 0xe5, // ldr r0, [pc, #0x3c] -> 0x0e002aaa
			0x55, 0x10, 0xa0, 0xe3, // mov r1, #0x55
			0x00, 0x10, 0xc0, 0xe5, // strb r1, [r0]
			0x2c, 0x00, 0x9f, 0xe5, // ldr r0, [pc, #0x2c] -> 0x0e005555
			0x80, 0x10, 0xa0, 0xe3, // mov r1, #0x80 (erase setup)
			0x00, 0x10, 0xc0, 0xe5, // strb r1, [r0]
			0x20, 0x00, 0x9f, 0xe5, // ldr r0, [pc, #0x20] -> 0x0e005555
			0xaa, 0x10, 0xa0, 0xe3, // mov r1, #0xaa
			0x00, 0x10, 0xc0, 0xe5, // strb r1, [r0]
			0x18, 0x00, 0x9f, 0xe5, // ldr r0, [pc, #0x18] -> 0x0e002aaa
			0x55, 0x10, 0xa0, 0xe3, // mov r1, #0x55
			0x00, 0x10, 0xc0, 0xe5, // strb r1, [r0]
			0x10, 0x00, 0x9f, 0xe5, // ldr r0, [pc, #0x10] -> 0x0e000000
			0x30, 0x10, 0xa0, 0xe3, // mov r1, #0x30 (erase sector 0)
			0x00, 0x10, 0xc0, 0xe5, // strb r1, [r0]
			0xfe, 0xff, 0xff, 0xea, // b .
			0x55, 0x55, 0x00, 0x0e, // 0x0e005555
			0xaa, 0x2a, 0x00, 0x0e, // 0x0e002aaa
			0x00, 0x00, 0x00, 0x0e, // 0x0e000000
			0x00, 0x10, 0x00, 0x0e // 0x0e001000
		],
		0x200
	);
	return rom;
}

function makeAtmelFlashRom() {
	const rom = Buffer.alloc(0x280);
	rom.writeUInt32LE(0xea00007e, 0x00); // Branch to code at 0x200.
	rom.write("ATMEL FLASH", 0xa0, "ascii");
	rom.write("ATML", 0xac, "ascii");
	rom[0xb2] = 0x96;
	rom.write("FLASH_V", 0xe4, "ascii");
	rom.set(
		[
			0x30, 0x00, 0x9f, 0xe5, // ldr r0, [pc, #0x30] -> 0x0e005555
			0xaa, 0x10, 0xa0, 0xe3, // mov r1, #0xaa
			0x00, 0x10, 0xc0, 0xe5, // strb r1, [r0]
			0x28, 0x00, 0x9f, 0xe5, // ldr r0, [pc, #0x28] -> 0x0e002aaa
			0x55, 0x10, 0xa0, 0xe3, // mov r1, #0x55
			0x00, 0x10, 0xc0, 0xe5, // strb r1, [r0]
			0x20, 0x00, 0x9f, 0xe5, // ldr r0, [pc, #0x20] -> 0x0e005555
			0xa0, 0x10, 0xa0, 0xe3, // mov r1, #0xa0 (page program command)
			0x00, 0x10, 0xc0, 0xe5, // strb r1, [r0]
			0x1c, 0x00, 0x9f, 0xe5, // ldr r0, [pc, #0x1c] -> 0x0e001000
			0x5a, 0x10, 0xa0, 0xe3, // mov r1, #0x5a
			0x00, 0x10, 0xc0, 0xe5, // strb r1, [r0]
			0xfe, 0xff, 0xff, 0xea, // b .
			0x00, 0x00, 0x00, 0x00, // Align literal pool targets.
			0x55, 0x55, 0x00, 0x0e, // 0x0e005555
			0xaa, 0x2a, 0x00, 0x0e, // 0x0e002aaa
			0x55, 0x55, 0x00, 0x0e, // 0x0e005555
			0x00, 0x00, 0x00, 0x00, // Literal-pool padding.
			0x00, 0x10, 0x00, 0x0e // 0x0e001000
		],
		0x200
	);
	return rom;
}

test("headless runner executes ARM code and captures mode-3 VRAM colors", () => {
	const first = runHeadlessRom({ rom: makeDiagnosticRom(), frames: 3 });
	const second = runHeadlessRom({ rom: makeDiagnosticRom(), frames: 3 });
	const aPressed = runHeadlessRom({
		rom: makeDiagnosticRom(),
		frames: 3,
		inputSchedule: makeInputSchedule([{ frame: 0, buttons: ["A"] }], 3)
	});

	assert.equal(first.renderPath, "software");
	assert.equal(first.frames, 3);
	assert.ok(first.cycles > 0);
	assert.equal(first.framebuffer.length, 240 * 160 * 2);
	assert.deepEqual(Array.from(first.framebuffer.subarray(0, 6)), [
		0xe0, 0x03, // no buttons: green
		0x00, 0x7c, // blue
		0x00, 0x00 // backdrop
	]);
	assert.deepEqual(Array.from(aPressed.framebuffer.subarray(0, 4)), [
		0x1f, 0x00, // A held through the standard Gamepad API: red
		0x00, 0x7c // blue
	]);
	assert.equal(
		crypto.createHash("sha256").update(first.framebuffer).digest("hex"),
		crypto.createHash("sha256").update(second.framebuffer).digest("hex")
	);
	assert.equal(first.cycles, second.cycles);
});

test("headless runner defaults to emibios and accepts a BIOS override", () => {
	const rom = makeDiagnosticRom();
	const defaultRun = runHeadlessRomWithBios({ rom, frames: 3 });
	const emibiosRun = runHeadlessRomWithBios({
		rom,
		frames: 3,
		bios: fs.readFileSync(path.join(__dirname, "../resources/emibios.bin"))
	});
	assert.equal(defaultRun.cycles, emibiosRun.cycles);
	assert.deepEqual(defaultRun.framebuffer, emibiosRun.framebuffer);
});

test("headless runner captures deterministic PCM from the emulated sound hardware", () => {
	const rom = makeAudioDiagnosticRom();
	const first = runHeadlessRom({ rom, frames: 4, captureAudio: true });
	const second = runHeadlessRom({ rom, frames: 4, captureAudio: true });

	assert.ok(first.audio.sampleCount > 0);
	assert.ok(first.audioPcm.some((byte) => byte !== 0));
	assert.equal(first.audio.pcmSha256.length, 64);
	assert.equal(first.audio.sampleCount, 2031);
	assert.equal(
		first.audio.pcmSha256,
		"0a222b4358732b307d23cd402be648e8a60db5aea918a6f242121f68b0e77892"
	);
	assert.equal(first.audioPcm.length, first.audio.sampleCount * 4);
	assert.equal(
		crypto.createHash("sha256").update(first.audioPcm).digest("hex"),
		first.audio.pcmSha256
	);
	assert.deepEqual(first.audio, second.audio);
	assert.equal(first.audio.sampleRateChanges[0].sampleRate, 32768);
	assert.equal(first.audio.rateChangesTruncated, false);
});

test("emulator benchmark reports repeatable emulation and software-renderer samples", () => {
	const options = parseBenchmarkArguments([
		"--rom", "diagnostic.gba",
		"--frames", "3",
		"--warmup-frames", "2",
		"--repeats", "2"
	]);
	assert.equal(options.frames, 3);
	assert.equal(options.warmupFrames, 2);
	assert.equal(options.repeats, 2);
	assert.throws(
		() => parseBenchmarkArguments([
			"--rom", "diagnostic.gba",
			"--frames", "3",
			"--warmup-frames", "1",
			"--warmup-frames", "2"
		]),
		/Option supplied more than once/
	);

	const report = runEmulatorBenchmark({
		rom: makeDiagnosticRom(),
		frames: options.frames,
		warmupFrames: options.warmupFrames,
		repeats: options.repeats
	});
	assert.equal(report.renderPath, "software");
	assert.equal(report.framebufferConsistent, true);
	assert.equal(report.cpuCyclesConsistent, true);
	assert.equal(report.samples.romSetupMs.count, options.repeats);
	assert.equal(report.samples.emulationFrameMs.count, 6);
	assert.equal(report.samples.emulationFrameCpuMs.count, 6);
	assert.equal(report.samples.emulationStepMs.count, 6);
	assert.equal(report.samples.softwareRenderMs.count, 6);
	assert.equal(report.samples.frameOverheadMs.count, 6);
	assert.equal(report.samples.cyclesPerFrame.count, 6);
	assert.ok(report.samples.emulationFrameMs.p50 >= 0);
	assert.ok(report.samples.emulationFrameCpuMs.p50 >= 0);
	assert.ok(report.samples.romSetupMs.p50 >= 0);
	assert.ok(report.samples.softwareRenderMs.p50 >= 0);
});

test("headless input schedules validate frames and map pressed buttons active-low", () => {
	const schedule = makeInputSchedule(
		[
			{ frame: 0, buttons: ["A", "START"] },
			{ frame: 2, buttons: [] }
		],
		3
	);
	assert.equal(schedule.get(0), 0x03ff & ~(1 << 0) & ~(1 << 3));
	assert.equal(schedule.get(2), 0x03ff);
	assert.throws(
		() => makeInputSchedule([{ frame: 1, buttons: ["UNKNOWN"] }], 3),
		/Unknown GBA button/
	);
	assert.throws(
		() => makeInputSchedule([{ frame: 3, buttons: [] }], 3),
		/valid frame/
	);
});

test("headless checkpoints replace nested Blobs with serializable byte buffers", async () => {
	const serializedBuffer = (bytes) => {
		const prefix = Buffer.alloc(4);
		prefix.writeUInt32LE(bytes.length);
		return new Blob([prefix, bytes]);
	};
	const checkpoint = await normalizeCheckpointState({
		mmu: { ram: serializedBuffer(Uint8Array.of(1, 2, 3)) },
		video: { palette: serializedBuffer(Uint8Array.of(4, 5)) }
	});

	assert.ok(checkpoint.mmu.ram instanceof ArrayBuffer);
	assert.ok(checkpoint.video.palette instanceof ArrayBuffer);
	assert.deepEqual(Array.from(new Uint8Array(checkpoint.mmu.ram)), [1, 2, 3]);
	assert.deepEqual(Array.from(new Uint8Array(checkpoint.video.palette)), [4, 5]);
});

test("headless checkpoints resume deterministically with a ROM identity check", async () => {
	const rom = makeDiagnosticRom();
	const first = runHeadlessRom({ rom, frames: 2, includeCheckpoint: true });
	const checkpoint = {
		...first.checkpoint,
		state: await normalizeCheckpointState(first.checkpoint.state)
	};
	assert.equal(checkpoint.format, "gbajs2-headless-checkpoint");
	assert.equal(checkpoint.version, 3);
	assert.equal(checkpoint.romSha256, crypto.createHash("sha256").update(rom).digest("hex"));
	assert.equal(validateCheckpoint(checkpoint, checkpoint.romSha256), checkpoint);

	const resumed = runHeadlessRom({
		rom,
		frames: 3,
		state: checkpoint.state,
		rendererState: checkpoint.rendererState
	});
	const continuous = runHeadlessRom({ rom, frames: 5 });
	assert.deepEqual(resumed.framebuffer, continuous.framebuffer);
	assert.equal(resumed.cycles, continuous.cycles);

	const wrongRomHash = crypto
		.createHash("sha256")
		.update(Buffer.concat([rom, Buffer.from([0])]))
		.digest("hex");
	assert.throws(
		() => validateCheckpoint(checkpoint, wrongRomHash),
		/ROM identity does not match/
	);
});

test("headless runner executes cartridge SRAM writes and returns a raw save", () => {
	const result = runHeadlessRom({ rom: makeSramRom(), frames: 3 });
	assert.ok(result.saveData);
	assert.equal(result.saveData.length, 0x8000);
	assert.equal(result.saveData[0], 0x5a);
	assert.equal(result.saveData[1], 0xff);
});

test("headless .sav output and input preserve the mGBA RTC footer", () => {
	const rom = makeRtcSramRom();
	const before = Math.floor(Date.now() / 1000);
	const exported = runHeadlessRom({ rom, frames: 3 });
	assert.ok(exported.saveData);
	assert.equal(exported.saveData.length, 0x8000 + 16);
	assert.equal(exported.saveData[0], 0x5a);
	assert.equal(exported.saveData[0x8000 + 7], 0x40);
	const latch = exported.saveData.readBigUInt64LE(0x8000 + 8);
	assert.ok(latch >= BigInt(before));
	assert.ok(latch <= BigInt(Math.floor(Date.now() / 1000)));

	const restored = runHeadlessRom({
		rom,
		frames: 3,
		saveData: exported.saveData
	});
	assert.equal(restored.saveData.length, 0x8000 + 16);
	assert.equal(restored.saveData[0], 0x5a);
	assert.equal(restored.saveData[0x8000 + 7], 0x40);
});

test("headless runner loads a raw save before the ROM reads and writes SRAM", () => {
	const saveData = Buffer.alloc(0x8000, 0xff);
	saveData[0] = 0xa7;
	const result = runHeadlessRom({
		rom: makeSramCopyRom(),
		frames: 3,
		saveData
	});
	assert.equal(result.saveData[0], 0xa7);
	assert.equal(result.saveData[1], 0xa7);
	assert.equal(result.saveData[2], 0xff);
});

test("headless runner executes Flash programming and sector erase commands", () => {
	const saveData = Buffer.alloc(0x10000, 0xff);
	saveData[0x100] = 0xa6;
	const result = runHeadlessRom({ rom: makeFlashRom(), frames: 1, saveData });
	assert.ok(result.saveData);
	assert.equal(result.saveData.length, 0x10000);
	assert.equal(result.saveData[0], 0xff);
	assert.equal(result.saveData[1], 0xff);
	assert.equal(result.saveData[0x100], 0xff);
	assert.equal(result.saveData[0x1000], 0x5a);
});

test("headless runner detects Atmel FLASH_V and starts 128-byte page programming", () => {
	const saveData = Buffer.alloc(0x10000, 0xff);
	saveData[0x1001] = 0x24;
	const result = runHeadlessRom({ rom: makeAtmelFlashRom(), frames: 1, saveData });
	assert.ok(result.saveData);
	assert.equal(result.saveData.length, 0x10000);
	assert.equal(result.saveData[0x1000], 0x5a);
	assert.equal(result.saveData[0x1001], 0xff);
	assert.equal(result.saveData[0x107f], 0xff);
	assert.equal(result.saveData[0x1080], 0xff);
});

test("headless runner CLI writes a full raw framebuffer", (t) => {
	const directory = fs.mkdtempSync(path.join(os.tmpdir(), "gbajs2-headless-"));
	t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
	const romPath = path.join(directory, "loop.gba");
	const outputPath = path.join(directory, "frame.bgr555");
	fs.writeFileSync(romPath, makeDiagnosticRom());
	const result = spawnSync(
		process.execPath,
		[
			path.resolve(__dirname, "../scripts/headless-runner.js"),
			"--rom", romPath,
			"--frames", "2",
			"--direct-boot",
			"--output", outputPath
		],
		{ encoding: "utf8" }
	);

	assert.equal(result.status, 0, result.stderr);
	assert.match(result.stderr, /Rendered 2 frame/);
	assert.equal(fs.statSync(outputPath).size, 240 * 160 * 2);
});

test("headless runner CLI loads and exports raw SRAM files", (t) => {
	const directory = fs.mkdtempSync(path.join(os.tmpdir(), "gbajs2-save-"));
	t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
	const romPath = path.join(directory, "sram-copy.gba");
	const framePath = path.join(directory, "frame.bgr555");
	const inputSavePath = path.join(directory, "input.sav");
	const outputSavePath = path.join(directory, "output.sav");
	const inputSave = Buffer.alloc(0x8000, 0xff);
	inputSave[0] = 0xa7;
	fs.writeFileSync(romPath, makeSramCopyRom());
	fs.writeFileSync(inputSavePath, inputSave);
	const result = spawnSync(
		process.execPath,
		[
			path.resolve(__dirname, "../scripts/headless-runner.js"),
			"--rom", romPath,
			"--frames", "2",
			"--direct-boot",
			"--output", framePath,
			"--save-input", inputSavePath,
			"--save-output", outputSavePath
		],
		{ encoding: "utf8" }
	);

	assert.equal(result.status, 0, result.stderr);
	const savedata = fs.readFileSync(outputSavePath);
	assert.equal(savedata.length, 0x8000);
	assert.equal(savedata[0], 0xa7);
	assert.equal(savedata[1], 0xa7);
});

test("emulator benchmark CLI runs a ROM and emits a structured report", (t) => {
	const directory = fs.mkdtempSync(path.join(os.tmpdir(), "gbajs2-benchmark-"));
	t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
	const romPath = path.join(directory, "diagnostic.gba");
	fs.writeFileSync(romPath, makeDiagnosticRom());
	const result = spawnSync(
		process.execPath,
		[
			path.resolve(__dirname, "../scripts/emulator-benchmark.js"),
			"--rom", romPath,
			"--frames", "1",
			"--warmup-frames", "0",
			"--repeats", "1"
		],
		{ encoding: "utf8" }
	);

	assert.equal(result.status, 0, result.stderr);
	const report = JSON.parse(result.stdout);
	assert.equal(report.benchmark, "gbajs2-headless-emulator-frame");
	assert.equal(report.measuredFramesPerRepeat, 1);
	assert.equal(report.repeats, 1);
	assert.equal(report.samples.emulationFrameMs.count, 1);
	assert.equal(report.samples.emulationFrameCpuMs.count, 1);
	assert.equal(report.framebufferConsistent, true);
});
