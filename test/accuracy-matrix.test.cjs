const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");

const { runAccuracyMatrix, validateManifest } = require("../scripts/accuracy-matrix.js");
const { runHeadlessRom } = require("../scripts/headless-runner.js");

function makeLoopingRom() {
	const rom = Buffer.alloc(0x200);
	rom.writeUInt32LE(0xeafffffe, 0);
	rom.write("ACCURACY MATRIX", 0xa0, "ascii");
	rom.write("MATR", 0xac, "ascii");
	rom[0xb2] = 0x96;
	return rom;
}

function makeAudioRateRom() {
	const rom = makeLoopingRom();
	rom.writeUInt32LE(0xea00002e, 0);
	const writes = [0x0200, 0x4200, 0x8200, 0xc200].map((value) => [0x04000088, value]);
	const codeAddress = 0x080000c0;
	const instructions = [];
	const literals = [];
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

function sha256(bytes) {
	return crypto.createHash("sha256").update(bytes).digest("hex");
}

test("accuracy matrix captures frames and checks optional mGBA hashes", () => {
	const directory = fs.mkdtempSync(path.join(os.tmpdir(), "gbajs2-accuracy-"));
	const rom = makeLoopingRom();
	const romPath = path.join(directory, "loop.gba");
	const manifestPath = path.join(directory, "manifest.json");
	const outputDirectory = path.join(directory, "captures");
	fs.writeFileSync(romPath, rom);
	const reference = sha256(runHeadlessRom({ rom, frames: 2, directBoot: true }).framebuffer);
	const audioReference = runHeadlessRom({
		rom,
		frames: 2,
		captureAudio: true,
		directBoot: true
	}).audio.pcmSha256;
	fs.writeFileSync(manifestPath, JSON.stringify({
		tests: [
			{
				id: "loop-baseline",
				rom: "loop.gba",
				frames: 2,
				romSha256: sha256(rom),
				expectedFramebufferSha256: reference,
				expectedAudioSha256: audioReference,
				directBoot: true,
				reference: "Synthetic direct boot"
			},
			{ id: "loop-unbaselined", rom: "loop.gba", frames: 2 }
		]
	}));

	const report = runAccuracyMatrix({ manifestPath, outputDirectory });

	assert.equal(report.ok, true);
	assert.deepEqual(report.counts, { pass: 1, mismatch: 0, captured: 1, error: 0 });
	assert.deepEqual(report.audioAgreement, { pass: 1, mismatch: 0, captured: 0, notCompared: 1 });
	assert.equal(report.tests[0].status, "pass");
	assert.equal(report.tests[0].audioStatus, "pass");
	assert.equal(report.tests[0].audio.sampleCount, 0);
	assert.equal(fs.statSync(path.join(outputDirectory, "loop-baseline.s16le")).size, 0);
	assert.equal(report.tests[0].reference, "Synthetic direct boot");
	assert.equal(fs.statSync(path.join(outputDirectory, "loop-baseline.bgr555")).size, 76800);
});

test("accuracy matrix checks the ordered SOUNDBIAS sample-rate path", () => {
	const directory = fs.mkdtempSync(path.join(os.tmpdir(), "gbajs2-audio-rates-"));
	const romPath = path.join(directory, "audio-rates.gba");
	const manifestPath = path.join(directory, "manifest.json");
	const outputDirectory = path.join(directory, "captures");
	fs.writeFileSync(romPath, makeAudioRateRom());
	fs.writeFileSync(manifestPath, JSON.stringify({
		tests: [{
			id: "soundbias-rates",
			rom: "audio-rates.gba",
			frames: 2,
			directBoot: true,
			expectedAudioSampleRates: [32768, 65536, 131072, 262144]
		}]
	}));

	const report = runAccuracyMatrix({ manifestPath, outputDirectory });

	assert.deepEqual(report.tests[0].observedAudioSampleRates, [32768, 65536, 131072, 262144]);
	assert.equal(report.tests[0].audioStatus, "pass");
	assert.equal(report.ok, true);
	assert.equal(fs.existsSync(path.join(outputDirectory, "soundbias-rates.s16le")), true);
	fs.writeFileSync(manifestPath, JSON.stringify({
		tests: [{
			id: "soundbias-rates",
			rom: "audio-rates.gba",
			frames: 2,
			expectedAudioSampleRates: [32768, 65536, 262144]
		}]
	}));
	const mismatch = runAccuracyMatrix({
		manifestPath,
		outputDirectory: path.join(directory, "wrong-captures")
	});
	assert.equal(mismatch.ok, false);
	assert.equal(mismatch.audioAgreement.mismatch, 1);
	assert.equal(mismatch.tests[0].audioStatus, "mismatch");
});

test("accuracy matrix reports independent audio-reference agreement without treating it as a pass gate", () => {
	const directory = fs.mkdtempSync(path.join(os.tmpdir(), "gbajs2-audio-reference-"));
	const rom = makeLoopingRom();
	const romPath = path.join(directory, "loop.gba");
	const manifestPath = path.join(directory, "manifest.json");
	const pcmHash = runHeadlessRom({
		rom,
		frames: 1,
		captureAudio: true,
		directBoot: true
	}).audio.pcmSha256;
	fs.writeFileSync(romPath, rom);
	fs.writeFileSync(manifestPath, JSON.stringify({
		tests: [
			{
				id: "matching-audio-reference",
				rom: "loop.gba",
				frames: 1,
				directBoot: true,
				referenceAudioSha256: pcmHash
			},
			{
				id: "different-audio-reference",
				rom: "loop.gba",
				frames: 1,
				directBoot: true,
				referenceAudioSha256: "0".repeat(64)
			}
		]
	}));

	const report = runAccuracyMatrix({ manifestPath });

	assert.equal(report.ok, true);
	assert.deepEqual(report.audioReferenceAgreement, {
		match: 1,
		different: 1,
		notCompared: 0
	});
	assert.equal(report.tests[0].audioReferenceAgreement, "match");
	assert.equal(report.tests[1].audioReferenceAgreement, "different");
	assert.ok(report.tests.every((entry) => entry.audioPcm));
});

test("accuracy matrix reports mismatches and continues through the manifest", () => {
	const directory = fs.mkdtempSync(path.join(os.tmpdir(), "gbajs2-accuracy-"));
	const romPath = path.join(directory, "loop.gba");
	const manifestPath = path.join(directory, "manifest.json");
	fs.writeFileSync(romPath, makeLoopingRom());
	fs.writeFileSync(manifestPath, JSON.stringify({
		tests: [
			{
				id: "wrong-reference",
				rom: "loop.gba",
				frames: 1,
				directBoot: true,
				expectedFramebufferSha256: "0".repeat(64),
				expectedAudioSha256: "0".repeat(64)
			},
			{ id: "after-mismatch", rom: "loop.gba", frames: 1 }
		]
	}));

	const report = runAccuracyMatrix({ manifestPath });

	assert.equal(report.ok, false);
	assert.equal(report.counts.mismatch, 1);
	assert.equal(report.counts.captured, 1);
	assert.deepEqual(report.audioAgreement, { pass: 0, mismatch: 1, captured: 0, notCompared: 1 });
	assert.equal(report.tests[0].audioStatus, "mismatch");
	assert.equal(report.tests[1].status, "captured");
});

test("accuracy matrix separates canonical pass hashes from emulator agreement", () => {
	const directory = fs.mkdtempSync(path.join(os.tmpdir(), "gbajs2-accuracy-"));
	const romPath = path.join(directory, "loop.gba");
	const manifestPath = path.join(directory, "manifest.json");
	const rom = makeLoopingRom();
	const passHash = sha256(runHeadlessRom({ rom, frames: 1, directBoot: true }).framebuffer);
	fs.writeFileSync(romPath, rom);
	fs.writeFileSync(manifestPath, JSON.stringify({
		tests: [
			{
				id: "canonical-pass-with-different-mgba-frame",
				rom: "loop.gba",
				frames: 1,
				directBoot: true,
				expectedFramebufferSha256: passHash,
				referenceFramebufferSha256: "0".repeat(64),
				reference: "mGBA capture with a known test failure"
			},
			{
				id: "reference-only",
				rom: "loop.gba",
				frames: 1,
				directBoot: true,
				referenceFramebufferSha256: passHash,
				reference: "mGBA capture"
			},
			{ id: "no-reference", rom: "loop.gba", frames: 1 }
		]
	}));

	const report = runAccuracyMatrix({ manifestPath });

	assert.equal(report.ok, true);
	assert.deepEqual(report.counts, {
		pass: 1,
		mismatch: 0,
		captured: 2,
		error: 0
	});
	assert.deepEqual(report.referenceAgreement, {
		match: 1,
		different: 1,
		notCompared: 1
	});
	assert.equal(report.tests[0].status, "pass");
	assert.equal(report.tests[0].referenceAgreement, "different");
	assert.equal(report.tests[1].status, "captured");
	assert.equal(report.tests[1].referenceAgreement, "match");
	assert.equal(report.tests[2].referenceAgreement, "not-compared");
});

test("accuracy matrix CLI writes its report and returns nonzero for mismatch", () => {
	const directory = fs.mkdtempSync(path.join(os.tmpdir(), "gbajs2-accuracy-cli-"));
	const romPath = path.join(directory, "loop.gba");
	const manifestPath = path.join(directory, "manifest.json");
	const outputDirectory = path.join(directory, "captures");
	fs.writeFileSync(romPath, makeLoopingRom());
	fs.writeFileSync(manifestPath, JSON.stringify({
		tests: [{ id: "loop", rom: "loop.gba", frames: 1 }]
	}));
	const run = spawnSync(process.execPath, [
		path.join(__dirname, "../scripts/accuracy-matrix.js"),
		"--manifest", manifestPath,
		"--output-dir", outputDirectory
	], { encoding: "utf8" });

	assert.equal(run.status, 0, run.stderr);
	assert.equal(JSON.parse(fs.readFileSync(path.join(outputDirectory, "report.json"), "utf8")).counts.captured, 1);
});

test("accuracy matrix rejects unsafe or ambiguous manifest entries", () => {
	const valid = { tests: [{ id: "one", rom: "one.gba", frames: 1 }] };
	assert.equal(validateManifest(valid).length, 1);
	assert.throws(
		() => validateManifest({ tests: [{ id: "../capture", rom: "one.gba", frames: 1 }] }),
		/invalid id/
	);
	assert.throws(
		() => validateManifest({ tests: [valid.tests[0], valid.tests[0]] }),
		/duplicate/i
	);
	assert.throws(
		() => validateManifest({ tests: [{ id: "one", rom: "one.gba", frames: 0 }] }),
		/frames/
	);
	assert.throws(
		() => validateManifest({ tests: [{
			id: "one",
			rom: "one.gba",
			frames: 1,
			referenceFramebufferSha256: "bad-hash"
		}] }),
		/reference framebuffer SHA-256/
	);
	assert.throws(
		() => validateManifest({ tests: [{
			id: "one",
			rom: "one.gba",
			frames: 1,
			expectedAudioSha256: "bad-hash"
		}] }),
		/audio SHA-256/
	);
	assert.throws(
		() => validateManifest({ tests: [{
			id: "one",
			rom: "one.gba",
			frames: 1,
			referenceAudioSha256: "bad-hash"
		}] }),
		/reference audio SHA-256/
	);
	assert.throws(
		() => validateManifest({ tests: [{
			id: "one",
			rom: "one.gba",
			frames: 1,
			expectedAudioSampleRates: [32768, 44100]
		}] }),
		/audio sample rates/
	);
});

test("checked-in jsmolka baseline pins all ROMs and reviewed pass/reference hashes", () => {
	const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, "../accuracy/jsmolka.json"), "utf8"));
	const entries = validateManifest(manifest);
	const differences = entries.filter((entry) =>
		entry.expectedFramebufferSha256 !== entry.referenceFramebufferSha256
	);

	assert.equal(manifest.suiteCommit, "a7113b67e63f83a9b321696ddd7042ccfad6c881");
	assert.equal(manifest.canonicalReferenceCommit, "768f13816b2c138a84e0a661759b2713efde1efc");
	assert.equal(entries.length, 13);
	assert.ok(entries.every((entry) => entry.frames === 600));
	assert.ok(entries.every((entry) => entry.rom.startsWith("roms/jsmolka/")));
	assert.ok(entries.every((entry) => entry.romSha256 && entry.expectedFramebufferSha256));
	assert.ok(entries.every((entry) => entry.referenceFramebufferSha256 && entry.reference));
	assert.deepEqual(differences.map((entry) => entry.id), [
		"jsmolka-arm",
		"jsmolka-thumb",
		"jsmolka-unsafe",
		"jsmolka-flash128",
		"jsmolka-flash64"
	]);
});

test("checked-in CPU instruction matrix preserves pinned suites and tap releases", () => {
	const manifest = JSON.parse(fs.readFileSync(
		path.join(__dirname, "../accuracy/cpu-instructions.json"),
		"utf8"
	));
	const entries = validateManifest(manifest);
	const armwrestlerLdmStm = entries.find((entry) =>
		entry.id === "armwrestler-arm-ldm-stm"
	);

	assert.equal(manifest.canonicalReferenceCommit, "768f13816b2c138a84e0a661759b2713efde1efc");
	assert.equal(entries.length, 9);
	assert.ok(entries.every((entry) => entry.expectedFramebufferSha256 === entry.referenceFramebufferSha256));
	assert.ok(entries.every((entry) => entry.rom.startsWith("roms/")));
	assert.ok(entries.every((entry) => entry.romSha256));
	assert.ok(manifest.tests.every((entry) => entry.sourceCommit));
	assert.deepEqual(armwrestlerLdmStm.inputs, [
		{ frame: 100, buttons: ["DOWN"] },
		{ frame: 110, buttons: [] },
		{ frame: 120, buttons: ["DOWN"] },
		{ frame: 130, buttons: [] },
		{ frame: 140, buttons: ["START"] }
	]);
});

test("one-command compatibility matrix combines the pinned test suites", () => {
	const manifest = JSON.parse(fs.readFileSync(
		path.join(__dirname, "../accuracy/compatibility-smoke.json"),
		"utf8"
	));
	const entries = validateManifest(manifest);
	const ids = new Set(entries.map((entry) => entry.id));

	assert.equal(entries.length, 22);
	assert.equal(ids.size, 22);
	assert.equal(manifest.sourceSuites.length, 3);
	assert.ok(ids.has("jsmolka-flash128"));
	assert.ok(ids.has("fuzzarm-mixed"));
	assert.ok(ids.has("armwrestler-thumb-ldm-stm"));
	assert.ok(entries.every((entry) => entry.expectedFramebufferSha256));
});

test("CI stages the pinned ROM fixtures before running the compatibility matrix", () => {
	const workflow = fs.readFileSync(
		path.join(__dirname, "../.github/workflows/ci.yml"),
		"utf8"
	);
	const stagingEnd = workflow.indexOf("name: Run pinned ROM compatibility smoke");
	const staging = workflow.slice(0, stagingEnd);

	assert.match(staging, /repository: cadfan\/gba-accuracy-tests/);
	assert.match(staging, /ref: 768f13816b2c138a84e0a661759b2713efde1efc/);
	assert.match(staging, /persist-credentials: false/);
	for (const suite of ["jsmolka", "fuzzarm", "armwrestler"]) {
		assert.match(
			staging,
			new RegExp("download_roms\\.py --suite " + suite)
		);
		assert.match(staging, new RegExp("roms/" + suite));
	}
	assert.match(workflow, /npm run accuracy:smoke/);
});
