#!/usr/bin/env node
"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const v8 = require("node:v8");
const {
	runHeadlessRom,
	makeInputSchedule,
	validateCheckpoint
} = require("./headless-runner.js");

function percentile(values, p) {
	if (!values.length) {
		return null;
	}
	const sorted = values.slice().sort((a, b) => a - b);
	return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)];
}

function summarize(values) {
	let max = null;
	for (let index = 0; index < values.length; ++index) {
		if (max === null || values[index] > max) {
			max = values[index];
		}
	}
	return {
		count: values.length,
		p50: percentile(values, 0.5),
		p95: percentile(values, 0.95),
		max: max
	};
}

function validateOptions(options) {
	if (!options || !Number.isSafeInteger(options.frames) || options.frames < 1) {
		throw new TypeError("Measured frame count must be a positive integer");
	}
	const warmupFrames =
		options.warmupFrames === undefined ? 60 : options.warmupFrames;
	if (!Number.isSafeInteger(warmupFrames) || warmupFrames < 0) {
		throw new TypeError("Warm-up frame count must be a non-negative integer");
	}
	if (options.frames + warmupFrames > 1000000) {
		throw new RangeError("Total frame count exceeds the 1,000,000 frame safety limit");
	}
	const repeats = options.repeats === undefined ? 5 : options.repeats;
	if (!Number.isSafeInteger(repeats) || repeats < 1 || repeats > 25) {
		throw new RangeError("Repeat count must be from 1 to 25");
	}
	if ((options.frames + warmupFrames) * repeats > 1000000) {
		throw new RangeError("Total frames across repeats cannot exceed 1,000,000");
	}
	return { warmupFrames, repeats };
}

function hashBuffer(buffer) {
	return crypto.createHash("sha256").update(buffer).digest("hex");
}

function appendAll(target, values) {
	for (let index = 0; index < values.length; ++index) {
		target.push(values[index]);
	}
}

function runBenchmark(options) {
	const validated = validateOptions(options);
	const passes = [];
	const frameTimes = [];
	const frameCpuTimes = [];
	const stepTimes = [];
	const renderTimes = [];
	const stepOutsideRendererTimes = [];
	const frameOverheadTimes = [];
	const cyclesPerFrame = [];
	const scanlinesPerFrame = [];
	const romSetupTimes = [];
	for (let repeat = 0; repeat < validated.repeats; ++repeat) {
		const result = runHeadlessRom({
			rom: options.rom,
			frames: options.frames,
			warmupFrames: validated.warmupFrames,
			profile: true,
			inputSchedule: options.inputSchedule || new Map(),
			bios: options.bios,
			saveData: options.saveData,
			state: options.state,
			rendererState: options.rendererState
		});
		const profile = result.profile;
		const stepOutsideRenderer = profile.emulationStepMs.map(function (
			stepMs,
			index
		) {
			return Math.max(0, stepMs - profile.softwareRenderMs[index]);
		});
		appendAll(frameTimes, profile.emulationFrameMs);
		appendAll(frameCpuTimes, profile.emulationFrameCpuMs);
		appendAll(stepTimes, profile.emulationStepMs);
		appendAll(renderTimes, profile.softwareRenderMs);
		appendAll(stepOutsideRendererTimes, stepOutsideRenderer);
		appendAll(frameOverheadTimes, profile.frameOverheadMs);
		appendAll(cyclesPerFrame, profile.cyclesPerFrame);
		appendAll(scanlinesPerFrame, profile.renderedScanlinesPerFrame);
		romSetupTimes.push(profile.romSetupMs);
		passes.push({
			repeat: repeat + 1,
			framebufferSha256: hashBuffer(result.framebuffer),
			finalCpuCycles: result.cycles,
			cyclesPerMeasuredFrame: summarize(profile.cyclesPerFrame)
		});
	}
	const framebufferHashes = Array.from(
		new Set(passes.map((pass) => pass.framebufferSha256))
	);
	const cycleTotals = Array.from(new Set(passes.map((pass) => pass.finalCpuCycles)));
	return {
		benchmark: "gbajs2-headless-emulator-frame",
		renderPath: "software",
		romSha256: hashBuffer(Buffer.from(options.rom)),
		nodeVersion: process.versions.node,
		platform: process.platform,
		architecture: process.arch,
		warmupFrames: validated.warmupFrames,
		measuredFramesPerRepeat: options.frames,
		repeats: validated.repeats,
		framebufferConsistent: framebufferHashes.length === 1,
		cpuCyclesConsistent: cycleTotals.length === 1,
		samples: {
			emulationFrameMs: summarize(frameTimes),
			emulationFrameCpuMs: summarize(frameCpuTimes),
			romSetupMs: summarize(romSetupTimes),
			emulationStepMs: summarize(stepTimes),
			softwareRenderMs: summarize(renderTimes),
			emulationStepOutsideSoftwareRendererMs: summarize(stepOutsideRendererTimes),
			frameOverheadMs: summarize(frameOverheadTimes),
			cyclesPerFrame: summarize(cyclesPerFrame),
			renderedScanlinesPerFrame: summarize(scanlinesPerFrame)
		},
		passes: passes
	};
}

function parseArguments(argv) {
	const options = { warmupFrames: 60, repeats: 5 };
	const supplied = new Set();
	const valueOptions = new Set([
		"--rom",
		"--frames",
		"--warmup-frames",
		"--repeats",
		"--inputs",
		"--bios",
		"--save-input",
		"--state-input"
	]);
	for (let index = 0; index < argv.length; ++index) {
		const name = argv[index];
		if (name === "--help" || name === "-h") {
			return { help: true };
		}
		if (!valueOptions.has(name)) {
			throw new Error("Unknown option: " + name);
		}
		const key = name
			.slice(2)
			.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
		if (supplied.has(key)) {
			throw new Error("Option supplied more than once: " + name);
		}
		supplied.add(key);
		const value = argv[++index];
		if (!value || value.startsWith("--")) {
			throw new Error("Missing value for " + name);
		}
		options[key] = value;
	}
	if (!options.rom || options.frames === undefined) {
		throw new Error("--rom and --frames are required");
	}
	for (const key of ["frames", "warmupFrames", "repeats"]) {
		options[key] = Number(options[key]);
		if (!Number.isSafeInteger(options[key])) {
			const flag = key.replace(/[A-Z]/g, (letter) => "-" + letter.toLowerCase());
			throw new Error("--" + flag + " must be an integer");
		}
	}
	validateOptions(options);
	return options;
}

function printUsage() {
	process.stdout.write(
		"Usage: node scripts/emulator-benchmark.js --rom FILE --frames N [options]\n" +
		"Options: --warmup-frames N (default 60), --repeats N (default 5), --inputs JSON, --bios FILE, --save-input FILE, --state-input FILE\n" +
		"Measures software-renderer frame time and emulation time outside the renderer.\n"
	);
}

function sha256(input) {
	return crypto.createHash("sha256").update(input).digest("hex");
}

function main() {
	try {
		const options = parseArguments(process.argv.slice(2));
		if (options.help) {
			printUsage();
			return;
		}
		const rom = fs.readFileSync(options.rom);
		const totalFrames = options.frames + options.warmupFrames;
		const inputSchedule = options.inputs
			? makeInputSchedule(JSON.parse(fs.readFileSync(options.inputs, "utf8")), totalFrames)
			: new Map();
		const stateInput = options.stateInput
			? v8.deserialize(fs.readFileSync(options.stateInput))
			: null;
		const checkpoint = stateInput
			? validateCheckpoint(stateInput, sha256(rom))
			: null;
		if (options.saveInput && checkpoint) {
			throw new Error("--save-input cannot be combined with --state-input");
		}
		const report = runBenchmark({
			rom,
			frames: options.frames,
			warmupFrames: options.warmupFrames,
			repeats: options.repeats,
			inputSchedule,
			bios: options.bios ? fs.readFileSync(options.bios) : undefined,
			saveData: options.saveInput ? fs.readFileSync(options.saveInput) : undefined,
			state: checkpoint ? checkpoint.state : undefined,
			rendererState: checkpoint ? checkpoint.rendererState : undefined
		});
		process.stdout.write(JSON.stringify(report, null, 2) + "\n");
	} catch (error) {
		process.stderr.write("Emulator benchmark failed: " + error.message + "\n");
		process.exitCode = 1;
	}
}

if (require.main === module) {
	main();
}

module.exports = { parseArguments, runBenchmark, summarize, validateOptions };
