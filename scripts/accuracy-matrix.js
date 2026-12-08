#!/usr/bin/env node
"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { makeInputSchedule, runHeadlessRom } = require("./headless-runner.js");

const MAX_TESTS = 500;
const ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,79}$/i;
const HASH_PATTERN = /^[a-f0-9]{64}$/i;

function sha256(bytes) {
	return crypto.createHash("sha256").update(bytes).digest("hex");
}

function readOptionalFile(filename, label) {
	if (filename === undefined) {
		return undefined;
	}
	if (typeof filename !== "string" || !filename.trim()) {
		throw new TypeError(label + " must be a non-empty path");
	}
	return filename;
}

function validateManifest(manifest) {
	if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
		throw new TypeError("Accuracy manifest must be a JSON object");
	}
	if (!Array.isArray(manifest.tests) || manifest.tests.length < 1) {
		throw new TypeError("Accuracy manifest must contain a non-empty tests array");
	}
	if (manifest.tests.length > MAX_TESTS) {
		throw new RangeError("Accuracy manifest exceeds the 500 test safety limit");
	}
	const seenIds = new Set();
	return manifest.tests.map(function (entry, index) {
		if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
			throw new TypeError("Test " + index + " must be a JSON object");
		}
		if (typeof entry.id !== "string" || !ID_PATTERN.test(entry.id)) {
			throw new TypeError("Test " + index + " has an invalid id");
		}
		if (seenIds.has(entry.id)) {
			throw new Error("Duplicate accuracy test id: " + entry.id);
		}
		seenIds.add(entry.id);
		if (typeof entry.rom !== "string" || !entry.rom.trim()) {
			throw new TypeError("Test " + entry.id + " needs a ROM path");
		}
		if (!Number.isSafeInteger(entry.frames) || entry.frames < 1 || entry.frames > 1000000) {
			throw new RangeError("Test " + entry.id + " needs 1 to 1,000,000 frames");
		}
		if (entry.expectedFramebufferSha256 !== undefined &&
			(typeof entry.expectedFramebufferSha256 !== "string" ||
				!HASH_PATTERN.test(entry.expectedFramebufferSha256))) {
			throw new TypeError("Test " + entry.id + " has an invalid framebuffer SHA-256");
		}
		if (entry.expectedAudioSha256 !== undefined &&
			(typeof entry.expectedAudioSha256 !== "string" ||
				!HASH_PATTERN.test(entry.expectedAudioSha256))) {
			throw new TypeError("Test " + entry.id + " has an invalid audio SHA-256");
		}
		if (entry.referenceAudioSha256 !== undefined &&
			(typeof entry.referenceAudioSha256 !== "string" ||
				!HASH_PATTERN.test(entry.referenceAudioSha256))) {
			throw new TypeError("Test " + entry.id + " has an invalid reference audio SHA-256");
		}
		if (entry.expectedAudioSampleRates !== undefined &&
			(!Array.isArray(entry.expectedAudioSampleRates) ||
				entry.expectedAudioSampleRates.length < 1 ||
				entry.expectedAudioSampleRates.some((rate) =>
					![32768, 65536, 131072, 262144].includes(rate)))) {
			throw new TypeError("Test " + entry.id + " has invalid expected audio sample rates");
		}
		if (entry.referenceFramebufferSha256 !== undefined &&
			(typeof entry.referenceFramebufferSha256 !== "string" ||
				!HASH_PATTERN.test(entry.referenceFramebufferSha256))) {
			throw new TypeError("Test " + entry.id + " has an invalid reference framebuffer SHA-256");
		}
		if (entry.romSha256 !== undefined &&
			(typeof entry.romSha256 !== "string" || !HASH_PATTERN.test(entry.romSha256))) {
			throw new TypeError("Test " + entry.id + " has an invalid ROM SHA-256");
		}
		if (entry.inputs !== undefined && !Array.isArray(entry.inputs)) {
			throw new TypeError("Test " + entry.id + " inputs must be an array");
		}
		if (entry.captureAudio !== undefined && typeof entry.captureAudio !== "boolean") {
			throw new TypeError("Test " + entry.id + " captureAudio must be a boolean");
		}
		if (entry.directBoot !== undefined && typeof entry.directBoot !== "boolean") {
			throw new TypeError("Test " + entry.id + " directBoot must be a boolean");
		}
		return {
			id: entry.id,
			rom: entry.rom,
			frames: entry.frames,
			inputs: entry.inputs || [],
			bios: readOptionalFile(entry.bios, "BIOS path"),
			saveInput: readOptionalFile(entry.saveInput, "Save path"),
			romSha256: entry.romSha256 && entry.romSha256.toLowerCase(),
			expectedFramebufferSha256:
				entry.expectedFramebufferSha256 && entry.expectedFramebufferSha256.toLowerCase(),
			expectedAudioSha256:
				entry.expectedAudioSha256 && entry.expectedAudioSha256.toLowerCase(),
			expectedAudioSampleRates: entry.expectedAudioSampleRates,
			directBoot: entry.directBoot === true,
			referenceAudioSha256:
				entry.referenceAudioSha256 && entry.referenceAudioSha256.toLowerCase(),
			captureAudio: entry.captureAudio === true,
			referenceFramebufferSha256:
				entry.referenceFramebufferSha256 && entry.referenceFramebufferSha256.toLowerCase(),
			reference: typeof entry.reference === "string" ? entry.reference : null
		};
	});
}

function resolveInputPath(filename, manifestDirectory) {
	return path.isAbsolute(filename)
		? filename
		: path.resolve(manifestDirectory, filename);
}

function runAccuracyMatrix(options) {
	if (!options || typeof options.manifestPath !== "string") {
		throw new TypeError("A manifestPath is required");
	}
	const manifestPath = path.resolve(options.manifestPath);
	const manifestDirectory = path.dirname(manifestPath);
	const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
	const tests = validateManifest(manifest);
	const outputDirectory = path.resolve(
		options.outputDirectory || path.join(manifestDirectory, "accuracy-output")
	);
	fs.mkdirSync(outputDirectory, { recursive: true });

	const results = tests.map(function (entry) {
		const result = {
			id: entry.id,
			frames: entry.frames,
			reference: entry.reference,
			status: "error"
		};
		try {
			const romPath = resolveInputPath(entry.rom, manifestDirectory);
			const rom = fs.readFileSync(romPath);
			const romSha256 = sha256(rom);
			result.romSha256 = romSha256;
			if (entry.romSha256 && entry.romSha256 !== romSha256) {
				throw new Error("ROM SHA-256 does not match the manifest");
			}
			const framebuffer = runHeadlessRom({
				rom,
				frames: entry.frames,
				inputSchedule: makeInputSchedule(entry.inputs, entry.frames),
				bios: entry.bios
					? fs.readFileSync(resolveInputPath(entry.bios, manifestDirectory))
					: undefined,
				saveData: entry.saveInput
					? fs.readFileSync(resolveInputPath(entry.saveInput, manifestDirectory))
					: undefined,
				captureAudio: entry.captureAudio || !!entry.expectedAudioSha256 ||
					!!entry.referenceAudioSha256 ||
					!!entry.expectedAudioSampleRates,
				directBoot: entry.directBoot
			});
			const framebufferSha256 = sha256(framebuffer.framebuffer);
			const framebufferPath = path.join(outputDirectory, entry.id + ".bgr555");
			fs.writeFileSync(framebufferPath, framebuffer.framebuffer);
			result.framebufferSha256 = framebufferSha256;
			result.framebuffer = path.basename(framebufferPath);
			result.cycles = framebuffer.cycles;
			if (framebuffer.audio) {
				const audioPath = path.join(outputDirectory, entry.id + ".s16le");
				fs.writeFileSync(audioPath, framebuffer.audioPcm);
				result.audio = framebuffer.audio;
				result.audioPcm = path.basename(audioPath);
			}
			if (entry.referenceFramebufferSha256) {
				result.referenceFramebufferSha256 = entry.referenceFramebufferSha256;
				result.referenceAgreement =
					framebufferSha256 === entry.referenceFramebufferSha256
						? "match"
						: "different";
			} else {
				result.referenceAgreement = "not-compared";
			}
			if (entry.expectedFramebufferSha256) {
				result.expectedFramebufferSha256 = entry.expectedFramebufferSha256;
				result.status = framebufferSha256 === entry.expectedFramebufferSha256
					? "pass"
					: "mismatch";
			} else {
				result.status = "captured";
			}
			if (framebuffer.audio) {
				const audioChecks = [];
				if (entry.expectedAudioSha256) {
					result.expectedAudioSha256 = entry.expectedAudioSha256;
					audioChecks.push(framebuffer.audio.pcmSha256 === entry.expectedAudioSha256);
				}
				if (entry.expectedAudioSampleRates) {
					const sampleRates = framebuffer.audio.sampleRateChanges.map((change) =>
						change.sampleRate
					);
					result.expectedAudioSampleRates = entry.expectedAudioSampleRates;
					result.observedAudioSampleRates = sampleRates;
					audioChecks.push(
						JSON.stringify(sampleRates) === JSON.stringify(entry.expectedAudioSampleRates)
					);
				}
				if (entry.referenceAudioSha256) {
					result.referenceAudioSha256 = entry.referenceAudioSha256;
					result.audioReferenceAgreement =
						framebuffer.audio.pcmSha256 === entry.referenceAudioSha256
							? "match"
							: "different";
				} else {
					result.audioReferenceAgreement = "not-compared";
				}
				if (audioChecks.length) {
					result.audioStatus = audioChecks.every(Boolean) ? "pass" : "mismatch";
				} else {
					result.audioStatus = "captured";
				}
			} else if (
				entry.expectedAudioSha256 || entry.expectedAudioSampleRates ||
				entry.referenceAudioSha256
			) {
				throw new Error("Audio capture was requested but no audio report was produced");
			}
		} catch (error) {
			result.error = error && error.message ? error.message : String(error);
		}
		return result;
	});

	const counts = { pass: 0, mismatch: 0, captured: 0, error: 0 };
	const referenceAgreement = { match: 0, different: 0, notCompared: 0 };
	const audioReferenceAgreement = { match: 0, different: 0, notCompared: 0 };
	const audioAgreement = { pass: 0, mismatch: 0, captured: 0, notCompared: 0 };
	for (const result of results) {
		++counts[result.status];
		if (result.referenceAgreement === "match") {
			++referenceAgreement.match;
		} else if (result.referenceAgreement === "different") {
			++referenceAgreement.different;
		} else {
			++referenceAgreement.notCompared;
		}
		if (result.audioStatus === "pass") {
			++audioAgreement.pass;
		} else if (result.audioStatus === "mismatch") {
			++audioAgreement.mismatch;
		} else if (result.audioStatus === "captured") {
			++audioAgreement.captured;
		} else {
			++audioAgreement.notCompared;
		}
		if (result.audioReferenceAgreement === "match") {
			++audioReferenceAgreement.match;
		} else if (result.audioReferenceAgreement === "different") {
			++audioReferenceAgreement.different;
		} else {
			++audioReferenceAgreement.notCompared;
		}
	}
	return {
		schemaVersion: 1,
		runner: "gbajs2-headless",
		renderPath: "software",
		manifest: path.basename(manifestPath),
		outputDirectory: outputDirectory,
		counts: counts,
		referenceAgreement: referenceAgreement,
		audioReferenceAgreement: audioReferenceAgreement,
		audioAgreement: audioAgreement,
		ok: counts.mismatch === 0 && counts.error === 0 && audioAgreement.mismatch === 0,
		tests: results
	};
}

function parseArguments(argv) {
	const options = {};
	for (let index = 0; index < argv.length; ++index) {
		const name = argv[index];
		if (name === "--help" || name === "-h") {
			return { help: true };
		}
		if (name !== "--manifest" && name !== "--output-dir") {
			throw new Error("Unknown option: " + name);
		}
		const key = name === "--manifest" ? "manifestPath" : "outputDirectory";
		if (options[key] !== undefined) {
			throw new Error("Option supplied more than once: " + name);
		}
		const value = argv[++index];
		if (!value || value.startsWith("--")) {
			throw new Error("Missing value for " + name);
		}
		options[key] = value;
	}
	if (!options.manifestPath) {
		throw new Error("--manifest is required");
	}
	return options;
}

function printUsage() {
	process.stdout.write(
		"Usage: node scripts/accuracy-matrix.js --manifest FILE.json [--output-dir DIR]\n" +
		"Manifest paths are relative to the manifest file. Test entries accept id, rom, frames, inputs, bios, saveInput, directBoot, romSha256, expectedFramebufferSha256, expectedAudioSha256, expectedAudioSampleRates, captureAudio, referenceFramebufferSha256, and reference.\n"
	);
}

if (require.main === module) {
	try {
		const options = parseArguments(process.argv.slice(2));
		if (options.help) {
			printUsage();
		} else {
			const report = runAccuracyMatrix(options);
			const reportPath = path.join(report.outputDirectory, "report.json");
			fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n");
			process.stdout.write(JSON.stringify(report, null, 2) + "\n");
			if (!report.ok) {
				process.exitCode = 1;
			}
		}
	} catch (error) {
		process.stderr.write("Accuracy matrix failed: " + error.message + "\n");
		process.exitCode = 1;
	}
}

module.exports = { parseArguments, runAccuracyMatrix, sha256, validateManifest };
