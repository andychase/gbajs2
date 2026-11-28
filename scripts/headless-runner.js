#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");
const v8 = require("node:v8");
const { performance } = require("node:perf_hooks");

const PROJECT_ROOT = path.resolve(__dirname, "..");
const WIDTH = 240;
const HEIGHT = 160;
const BUTTON_NAMES = [
	"A",
	"B",
	"SELECT",
	"START",
	"RIGHT",
	"LEFT",
	"UP",
	"DOWN",
	"R",
	"L"
];
const STANDARD_PAD_BUTTONS = [
	1, // A: right face button
	0, // B: bottom face button
	8, // Select
	9, // Start
	15, // Right
	14, // Left
	12, // Up
	13, // Down
	5, // R
	4 // L
];
const CHECKPOINT_FORMAT = "gbajs2-headless-checkpoint";
const CHECKPOINT_VERSION = 3;

function productionScripts() {
	const html = fs.readFileSync(path.join(PROJECT_ROOT, "index.html"), "utf8");
	const inlineScript = html.match(/<script\b(?![^>]*\bsrc=)[^>]*>/i);
	if (!inlineScript) {
		throw new Error("Could not find the emulator startup script in index.html");
	}
	const beforeApplicationCode = html.slice(0, inlineScript.index);
	const sources = Array.from(
		beforeApplicationCode.matchAll(
			/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>\s*<\/script>/gi
		),
		(match) => match[1]
	);
	if (!sources.length) {
		throw new Error("No external emulator scripts were found in index.html");
	}
	return sources.map((source) => {
		const filename = path.resolve(PROJECT_ROOT, source);
		if (!filename.startsWith(PROJECT_ROOT + path.sep)) {
			throw new Error("Emulator script escapes the project directory: " + source);
		}
		return filename;
	});
}

function toArrayBuffer(input, label) {
	if (input instanceof ArrayBuffer) {
		return input.slice(0);
	}
	if (ArrayBuffer.isView(input)) {
		return input.buffer.slice(
			input.byteOffset,
			input.byteOffset + input.byteLength
		);
	}
	throw new TypeError(label + " must be an ArrayBuffer or typed array");
}

function hashRom(input) {
	const bytes = Buffer.from(
		input instanceof ArrayBuffer
			? new Uint8Array(input)
			: new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
	);
	return crypto.createHash("sha256").update(bytes).digest("hex");
}

function captureRendererState(renderer) {
	const affineFields = ["sx", "sy", "dx", "dy", "dmx", "dmy", "refx", "refy"];
	return {
		backgrounds: renderer.bg.map((background) => {
			const state = {};
			for (const field of affineFields) {
				state[field] = background[field];
			}
			return state;
		}),
		pixelData: renderer.pixelData.data.buffer.slice(
			renderer.pixelData.data.byteOffset,
			renderer.pixelData.data.byteOffset + renderer.pixelData.data.byteLength
		)
	};
}

function restoreRendererState(renderer, state) {
	if (!state) {
		return;
	}
	if (
		!Array.isArray(state.backgrounds) ||
		state.backgrounds.length !== renderer.bg.length ||
		!(state.pixelData instanceof ArrayBuffer) ||
		state.pixelData.byteLength !== renderer.pixelData.data.byteLength
	) {
		throw new Error("Headless checkpoint contains invalid renderer state");
	}
	const affineFields = ["sx", "sy", "dx", "dy", "dmx", "dmy", "refx", "refy"];
	for (let index = 0; index < renderer.bg.length; ++index) {
		for (const field of affineFields) {
			const value = state.backgrounds[index][field];
			if (typeof value !== "number" || !Number.isFinite(value)) {
				throw new Error("Headless checkpoint contains invalid affine state");
			}
			renderer.bg[index][field] = value;
		}
	}
	renderer.pixelData.data.set(new Uint8ClampedArray(state.pixelData));
}

async function normalizeCheckpointState(value, seen = new Map()) {
	if (value === null || typeof value !== "object") {
		return value;
	}
	if (seen.has(value)) {
		return seen.get(value);
	}
	if (
		typeof value.arrayBuffer === "function" &&
		typeof value.stream === "function" &&
		typeof value.size === "number" &&
		typeof value.type === "string"
	) {
		const prefixed = await value.arrayBuffer();
		if (prefixed.byteLength < 4) {
			throw new Error("Headless checkpoint contains a truncated save-state buffer");
		}
		const declaredLength = new DataView(prefixed).getUint32(0, true);
		if (declaredLength !== prefixed.byteLength - 4) {
			throw new Error("Headless checkpoint contains an invalid save-state buffer");
		}
		const buffer = prefixed.slice(4);
		seen.set(value, buffer);
		return buffer;
	}
	if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
		return value;
	}

	const result = Array.isArray(value) ? [] : {};
	seen.set(value, result);
	const keys = Object.keys(value);
	const normalized = await Promise.all(
		keys.map((key) => normalizeCheckpointState(value[key], seen))
	);
	for (let i = 0; i < keys.length; ++i) {
		result[keys[i]] = normalized[i];
	}
	return result;
}

function validateCheckpoint(checkpoint, romSha256) {
	if (
		!checkpoint ||
		checkpoint.format !== CHECKPOINT_FORMAT ||
		checkpoint.version !== CHECKPOINT_VERSION ||
		checkpoint.nodeVersion !== process.versions.node ||
		checkpoint.romSha256 !== romSha256 ||
		!checkpoint.state ||
		!checkpoint.rendererState
	) {
		throw new Error(
			"Headless checkpoint format, Node.js version, or ROM identity does not match"
		);
	}
	return checkpoint;
}

function makeInputSchedule(schedule, frameCount) {
	if (schedule === undefined || schedule === null) {
		return new Map();
	}
	if (!Array.isArray(schedule)) {
		throw new TypeError("Input schedule must be an array");
	}
	const byFrame = new Map();
	for (const item of schedule) {
		if (
			!item ||
			!Number.isSafeInteger(item.frame) ||
			item.frame < 0 ||
			item.frame >= frameCount ||
			!Array.isArray(item.buttons)
		) {
			throw new TypeError("Each input needs a valid frame and buttons array");
		}
		if (byFrame.has(item.frame)) {
			throw new Error("Input schedule has duplicate frame " + item.frame);
		}
		let pressed = 0;
		for (const name of item.buttons) {
			if (typeof name !== "string") {
				throw new TypeError("Input button names must be strings");
			}
			const index = BUTTON_NAMES.indexOf(name.toUpperCase());
			if (index < 0) {
				throw new Error("Unknown GBA button: " + name);
			}
			pressed |= 1 << index;
		}
		byFrame.set(item.frame, 0x03ff & ~pressed);
	}
	return byFrame;
}

function makeHeadlessContext() {
	const pixelContext = {
		createImageData(width, height) {
			return {
				width: width,
				height: height,
				data: new Uint8ClampedArray(width * height * 4)
			};
		},
		putImageData() {}
	};
	const canvas = {
		width: WIDTH,
		height: HEIGHT,
		offsetWidth: WIDTH,
		offsetHeight: HEIGHT,
		getContext(type) {
			return type === "2d" ? pixelContext : null;
		}
	};
	const inertConsole = {
		log() {},
		warn() {},
		error() {}
	};
	const gamepad = {
		id: "gbajs2 headless standard gamepad",
		index: 0,
		connected: true,
		mapping: "standard",
		buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
		axes: [0, 0, 0, 0]
	};
	const navigator = { getGamepads: () => [gamepad] };
	const context = vm.createContext({
		console: inertConsole,
		Blob,
		URL,
		atob: globalThis.atob,
		btoa: globalThis.btoa,
		performance: { now: () => Date.now() },
		navigator,
		document: {
			hidden: false,
			addEventListener() {},
			createElement(name) {
				if (name === "canvas") {
					return canvas;
				}
				return { getContext: () => pixelContext };
			}
		},
		Worker: function HeadlessWorker() {
			throw new Error("Web Workers are disabled in headless mode");
		},
		addEventListener() {},
		setTimeout,
		clearTimeout
	});
	context.window = context;
	for (const filename of productionScripts()) {
		vm.runInContext(fs.readFileSync(filename, "utf8"), context, {
			filename
		});
	}
	return { context, canvas, gamepad };
}

function setStandardPadButtons(gamepad, buttonsDown) {
	const pressedMask = ~buttonsDown & 0x03ff;
	const pressedButtons = new Set();
	for (let index = 0; index < STANDARD_PAD_BUTTONS.length; ++index) {
		if (pressedMask & (1 << index)) {
			pressedButtons.add(STANDARD_PAD_BUTTONS[index]);
		}
	}
	gamepad.buttons = Array.from({ length: 17 }, (_, index) => ({
		pressed: pressedButtons.has(index),
		value: pressedButtons.has(index) ? 1 : 0
	}));
}

function toBgr555(imageData) {
	if (
		!imageData ||
		!imageData.data ||
		imageData.data.length !== WIDTH * HEIGHT * 4
	) {
		throw new Error("The software renderer did not produce a complete frame");
	}
	const output = Buffer.allocUnsafe(WIDTH * HEIGHT * 2);
	for (let source = 0, target = 0; source < imageData.data.length; source += 4) {
		const red = imageData.data[source] >>> 3;
		const green = imageData.data[source + 1] >>> 3;
		const blue = imageData.data[source + 2] >>> 3;
		output[target++] = red | (green << 5);
		output[target++] = (green >>> 3) | (blue << 2);
	}
	return output;
}

function runHeadlessRom(options) {
	if (!options || !Number.isSafeInteger(options.frames) || options.frames < 1) {
		throw new TypeError("A positive frame count is required");
	}
	const profile = options.profile === true;
	const warmupFrames = profile
		? options.warmupFrames === undefined
			? 0
			: options.warmupFrames
		: 0;
	if (!Number.isSafeInteger(warmupFrames) || warmupFrames < 0) {
		throw new TypeError("Warm-up frame count must be a non-negative integer");
	}
	const totalFrames = options.frames + warmupFrames;
	if (totalFrames > 1000000) {
		throw new RangeError("Frame count exceeds the 1,000,000 frame safety limit");
	}
	const rom = toArrayBuffer(options.rom, "ROM");
	const romSha256 = hashRom(options.rom);
	const { context, canvas, gamepad } = makeHeadlessContext();
	const GameBoyAdvance = vm.runInContext("GameBoyAdvance", context);
	const gba = new GameBoyAdvance();
	const profileData = profile
		? {
			emulationFrameMs: [],
			emulationFrameCpuMs: [],
			emulationStepMs: [],
			softwareRenderMs: [],
			frameOverheadMs: [],
			cyclesPerFrame: [],
			renderedScanlinesPerFrame: []
		}
		: null;
	let softwareRenderMs = 0;
	let emulationStepMs = 0;
	let renderedScanlines = 0;
	let restoreScanline = null;
	let restoreStep = null;
	const defaultBios = vm.runInContext("biosBin", context);
	const bios = options.bios ? toArrayBuffer(options.bios, "BIOS") : defaultBios;
	const { inputSchedule = new Map() } = options;
	const schedule = inputSchedule instanceof Map
		? inputSchedule
		: makeInputSchedule(inputSchedule, totalFrames);

	try {
		gba.setCanvas(canvas);
		gba.setBios(bios, !!options.bios);
		const romSetupStart = profile ? performance.now() : 0;
		if (!gba.setRom(rom)) {
			throw new Error("ROM is invalid or shorter than a GBA cartridge header");
		}
		const romSetupMs = profile ? performance.now() - romSetupStart : null;
		if (options.saveData) {
			gba.setSavedata(toArrayBuffer(options.saveData, "Save data"));
		}
		if (options.state && options.saveData) {
			throw new Error("A headless checkpoint cannot be combined with --save-input");
		}
		if (options.state) {
			gba.defrost(options.state);
			restoreRendererState(gba.video.renderPath, options.rendererState);
		}
		if (profile) {
			const originalStep = gba.step;
			const originalStepDescriptor = Object.getOwnPropertyDescriptor(gba, "step");
			gba.step = function () {
				const start = performance.now();
				try {
					return originalStep.apply(this, arguments);
				} finally {
					emulationStepMs += performance.now() - start;
				}
			};
			restoreStep = function () {
				if (originalStepDescriptor) {
					Object.defineProperty(gba, "step", originalStepDescriptor);
				} else {
					delete gba.step;
				}
			};
			const renderPath = gba.video.renderPath;
			if (!renderPath || typeof renderPath.drawScanline !== "function") {
				throw new Error("The software renderer cannot be profiled");
			}
			const originalDrawScanline = renderPath.drawScanline;
			const originalDrawScanlineDescriptor = Object.getOwnPropertyDescriptor(
				renderPath,
				"drawScanline"
			);
			renderPath.drawScanline = function () {
				const start = performance.now();
				try {
					return originalDrawScanline.apply(this, arguments);
				} finally {
					softwareRenderMs += performance.now() - start;
					++renderedScanlines;
				}
			};
			restoreScanline = function () {
				if (originalDrawScanlineDescriptor) {
					Object.defineProperty(
						renderPath,
						"drawScanline",
						originalDrawScanlineDescriptor
					);
				} else {
					delete renderPath.drawScanline;
				}
			};
		}
		for (let frame = 0; frame < totalFrames; ++frame) {
			if (schedule.has(frame)) {
				setStandardPadButtons(gamepad, schedule.get(frame));
				gba.keypad.pollGamepads();
			}
			const frameStartCycles = gba.cpu.cycles;
			const frameStartRenderMs = softwareRenderMs;
			const frameStartStepMs = emulationStepMs;
			const frameStartScanlines = renderedScanlines;
			const frameStartMs = profile ? performance.now() : 0;
			const frameStartCpuUsage = profile ? process.cpuUsage() : null;
			gba.advanceFrame();
			if (profile && frame >= warmupFrames) {
				const frameMs = performance.now() - frameStartMs;
				const frameCpuUsage = process.cpuUsage(frameStartCpuUsage);
				const stepMs = emulationStepMs - frameStartStepMs;
				const renderMs = softwareRenderMs - frameStartRenderMs;
				profileData.emulationFrameMs.push(frameMs);
				profileData.emulationFrameCpuMs.push(
					(frameCpuUsage.user + frameCpuUsage.system) / 1000
				);
				profileData.emulationStepMs.push(stepMs);
				profileData.softwareRenderMs.push(
					renderMs
				);
				profileData.frameOverheadMs.push(Math.max(0, frameMs - stepMs));
				profileData.cyclesPerFrame.push(gba.cpu.cycles - frameStartCycles);
				profileData.renderedScanlinesPerFrame.push(
					renderedScanlines - frameStartScanlines
				);
			}
		}
		const saveView = gba.getSavedataView();
		const result = {
			framebuffer: toBgr555(gba.video.renderPath.pixelData),
			saveData: saveView
				? Buffer.from(
					new Uint8Array(
						saveView.buffer,
						saveView.byteOffset,
						saveView.byteLength
					)
				)
				: null,
			frames: options.frames,
			cycles: gba.cpu.cycles,
			renderPath: "software"
		};
		if (profileData) {
			result.profile = {
				warmupFrames: warmupFrames,
				measuredFrames: options.frames,
				romSetupMs: romSetupMs,
				emulationFrameMs: profileData.emulationFrameMs,
				emulationFrameCpuMs: profileData.emulationFrameCpuMs,
				emulationStepMs: profileData.emulationStepMs,
				softwareRenderMs: profileData.softwareRenderMs,
				frameOverheadMs: profileData.frameOverheadMs,
				cyclesPerFrame: profileData.cyclesPerFrame,
				renderedScanlinesPerFrame: profileData.renderedScanlinesPerFrame
			};
		}
		if (options.includeCheckpoint) {
			result.checkpoint = {
				format: CHECKPOINT_FORMAT,
				version: CHECKPOINT_VERSION,
				nodeVersion: process.versions.node,
				romSha256: romSha256,
				state: gba.freeze(),
				rendererState: captureRendererState(gba.video.renderPath)
			};
		}
		return result;
	} finally {
		if (restoreScanline) {
			restoreScanline();
		}
		if (restoreStep) {
			restoreStep();
		}
		gba.pause();
	}
}

function parseArguments(argv) {
	const options = {};
	for (let index = 0; index < argv.length; ++index) {
		const name = argv[index];
		if (name === "--help" || name === "-h") {
			return { help: true };
		}
		if (!/^--(?:rom|frames|output|inputs|bios|save-input|save-output|state-input|state-output)$/.test(name)) {
			throw new Error("Unknown option: " + name);
		}
		const optionName = name.slice(2).replace(/-([a-z])/g, (match, letter) => letter.toUpperCase());
		if (options[optionName] !== undefined) {
			throw new Error("Option supplied more than once: " + name);
		}
		const value = argv[++index];
		if (!value || value.startsWith("--")) {
			throw new Error("Missing value for " + name);
		}
		options[optionName] = value;
	}
	if (!options.rom || !options.frames || !options.output) {
		throw new Error("--rom, --frames, and --output are required");
	}
	options.frames = Number(options.frames);
	if (!Number.isSafeInteger(options.frames) || options.frames < 1) {
		throw new Error("--frames must be a positive integer");
	}
	return options;
}

function printUsage() {
	process.stdout.write(
		"Usage: node scripts/headless-runner.js --rom FILE --frames N --output FILE [--inputs JSON] [--bios FILE]\n" +
		"Optional: --save-input FILE loads a raw battery save; --save-output FILE exports it.\n" +
		"Use --state-output FILE and --state-input FILE for same-ROM, same-Node headless checkpoints.\n" +
		"Framebuffer output is raw BGR555 little-endian bytes (240x160 pixels).\n" +
		"Input JSON: [{\"frame\":0,\"buttons\":[\"DOWN\",\"START\"]}] (0-based frames).\n"
	);
}

async function main() {
	try {
		const options = parseArguments(process.argv.slice(2));
		if (options.help) {
			printUsage();
		} else {
			const rom = fs.readFileSync(options.rom);
			const schedule = options.inputs
				? makeInputSchedule(
					JSON.parse(fs.readFileSync(options.inputs, "utf8")),
					options.frames
				)
				: new Map();
			const checkpoint = options.stateInput
				? v8.deserialize(fs.readFileSync(options.stateInput))
				: null;
			const validatedCheckpoint = checkpoint
				? validateCheckpoint(checkpoint, hashRom(rom))
				: undefined;
			const result = runHeadlessRom({
				rom: rom,
				frames: options.frames,
				inputSchedule: schedule,
				bios: options.bios ? fs.readFileSync(options.bios) : undefined,
				saveData: options.saveInput ? fs.readFileSync(options.saveInput) : undefined,
				state: validatedCheckpoint ? validatedCheckpoint.state : undefined,
				rendererState: validatedCheckpoint
					? validatedCheckpoint.rendererState
					: undefined,
				includeCheckpoint: !!options.stateOutput
			});
			if (options.saveOutput) {
				if (!result.saveData) {
					throw new Error("ROM does not expose cartridge battery save memory");
				}
			}
			fs.writeFileSync(options.output, result.framebuffer);
			if (options.saveOutput) {
				fs.writeFileSync(options.saveOutput, result.saveData);
			}
			if (options.stateOutput) {
				const checkpoint = {
					...result.checkpoint,
					state: await normalizeCheckpointState(result.checkpoint.state)
				};
				fs.writeFileSync(options.stateOutput, v8.serialize(checkpoint));
			}
			process.stderr.write(
				"Rendered " + result.frames + " frame(s) via " + result.renderPath +
				"; CPU cycles: " + result.cycles + "\n"
			);
		}
	} catch (error) {
		process.stderr.write("Headless ROM run failed: " + error.message + "\n");
		process.exitCode = 1;
	}
}

if (require.main === module) {
	main();
}

module.exports = {
	captureRendererState,
	makeHeadlessContext,
	makeInputSchedule,
	normalizeCheckpointState,
	parseArguments,
	runHeadlessRom,
	validateCheckpoint
};
