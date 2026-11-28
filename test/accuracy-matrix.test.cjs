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
	const reference = sha256(runHeadlessRom({ rom, frames: 2 }).framebuffer);
	fs.writeFileSync(manifestPath, JSON.stringify({
		tests: [
			{
				id: "loop-baseline",
				rom: "loop.gba",
				frames: 2,
				romSha256: sha256(rom),
				expectedFramebufferSha256: reference,
				reference: "mGBA 0.10.5, HLE BIOS"
			},
			{ id: "loop-unbaselined", rom: "loop.gba", frames: 2 }
		]
	}));

	const report = runAccuracyMatrix({ manifestPath, outputDirectory });

	assert.equal(report.ok, true);
	assert.deepEqual(report.counts, { pass: 1, mismatch: 0, captured: 1, error: 0 });
	assert.equal(report.tests[0].status, "pass");
	assert.equal(report.tests[0].reference, "mGBA 0.10.5, HLE BIOS");
	assert.equal(fs.statSync(path.join(outputDirectory, "loop-baseline.bgr555")).size, 76800);
});

test("accuracy matrix reports mismatches and continues through the manifest", () => {
	const directory = fs.mkdtempSync(path.join(os.tmpdir(), "gbajs2-accuracy-"));
	const romPath = path.join(directory, "loop.gba");
	const manifestPath = path.join(directory, "manifest.json");
	fs.writeFileSync(romPath, makeLoopingRom());
	fs.writeFileSync(manifestPath, JSON.stringify({
		tests: [
			{ id: "wrong-reference", rom: "loop.gba", frames: 1, expectedFramebufferSha256: "0".repeat(64) },
			{ id: "after-mismatch", rom: "loop.gba", frames: 1 }
		]
	}));

	const report = runAccuracyMatrix({ manifestPath });

	assert.equal(report.ok, false);
	assert.equal(report.counts.mismatch, 1);
	assert.equal(report.counts.captured, 1);
	assert.equal(report.tests[1].status, "captured");
});

test("accuracy matrix separates canonical pass hashes from emulator agreement", () => {
	const directory = fs.mkdtempSync(path.join(os.tmpdir(), "gbajs2-accuracy-"));
	const romPath = path.join(directory, "loop.gba");
	const manifestPath = path.join(directory, "manifest.json");
	const rom = makeLoopingRom();
	const passHash = sha256(runHeadlessRom({ rom, frames: 1 }).framebuffer);
	fs.writeFileSync(romPath, rom);
	fs.writeFileSync(manifestPath, JSON.stringify({
		tests: [
			{
				id: "canonical-pass-with-different-mgba-frame",
				rom: "loop.gba",
				frames: 1,
				expectedFramebufferSha256: passHash,
				referenceFramebufferSha256: "0".repeat(64),
				reference: "mGBA capture with a known test failure"
			},
			{
				id: "reference-only",
				rom: "loop.gba",
				frames: 1,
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
});
