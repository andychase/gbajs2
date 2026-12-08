const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const samplerSource = fs.readFileSync(
	path.join(__dirname, "..", "scripts", "perf-sampler.js"),
	"utf8"
);

test("performance sampler measures both frame-buffer transfers and restores wrapped methods", () => {
	let clock = 0;
	let intervalCallback = null;
	const transferBuffer = new ArrayBuffer(16);
	const frameBuffer = new ArrayBuffer(240 * 160 * 4);
	const returnedFrameBuffer = new ArrayBuffer(240 * 160 * 4);
	const worker = {
		messages: [],
		postMessage(message) {
			this.messages.push(message);
		},
		onmessage(event) {
			return event.data.type;
		}
	};
	const renderer = {
		worker,
		workerFailed: false,
		delay: 0,
		skipFrame: false,
		setProfilingEnabled(enabled) {
			worker.postMessage({ type: "profile", enabled });
		},
		startDraw() {},
		finishDraw() {
			worker.postMessage(
				{ type: "finish", frame: 7, scanlines: [1, 2] },
				[transferBuffer]
			);
		}
	};
	const keypad = {
		polls: 0,
		pollGamepads() {
			++this.polls;
			clock += 0.25;
		}
	};
	const core = {
		rom: {},
		advanceFrame() {
			this.keypad.pollGamepads();
			clock += 1;
		},
		keypad,
		video: { renderPath: renderer }
	};
	const originalAdvance = core.advanceFrame;
	const originalGamepadPoll = keypad.pollGamepads;
	const originalPost = worker.postMessage;
	const originalOnMessage = worker.onmessage;
	const fakeWindow = {
		performance: {
			now() { return clock; },
			memory: { usedJSHeapSize: 1024 }
		},
		setInterval(callback) {
			intervalCallback = callback;
			return 19;
		},
		clearInterval(id) {
			assert.equal(id, 19);
			intervalCallback = null;
		}
	};
	const context = vm.createContext({ window: fakeWindow, gba: core });
	vm.runInContext(samplerSource, context);

	const started = fakeWindow.gbaPerf.start();
	assert.equal(started.started, true);
	assert.equal(started.renderPath, "worker");
	core.advanceFrame();
	keypad.pollGamepads();
	renderer.startDraw();
	renderer.finishDraw();
	worker.onmessage({
		data: { type: "finish", frame: 7, renderMs: 2.5, backing: frameBuffer }
	});
	worker.postMessage(
		{ type: "backing", backing: returnedFrameBuffer },
		[returnedFrameBuffer]
	);
	assert.equal(fakeWindow.gbaPerf.isRunning(), true);
	const report = fakeWindow.gbaPerf.stop();

	assert.equal(report.advanceCalls, 1);
	assert.equal(report.gamepadPollCalls, 2);
	assert.equal(report.samples.gamepadPollMs.count, 2);
	assert.equal(report.samples.gamepadPollMs.p50Ms, 0.25);
	assert.equal(report.framesPosted, 1);
	assert.equal(report.framesReceived, 1);
	assert.equal(report.frameBuffersReturned, 1);
	assert.equal(report.samples.workerRenderMs.p95Ms, 2.5);
	assert.equal(report.samples.transferredBytes.p50Ms, 16);
	assert.equal(report.samples.workerToMainBytes.p50Ms, 240 * 160 * 4);
	assert.equal(report.samples.returnedBackingBytes.p50Ms, 240 * 160 * 4);
	assert.equal(report.workerToMainBytesPerFrame, 240 * 160 * 4);
	assert.equal(report.returnedBackingBytesPerFrame, 240 * 160 * 4);
	assert.equal(report.transferBytesPerFrame, 16 + 2 * 240 * 160 * 4);
	assert.equal(report.samples.scanlineQueues.p50Ms, 2);
	assert.equal(fakeWindow.gbaPerf.isRunning(), false);
	assert.equal(core.advanceFrame, originalAdvance);
	assert.equal(keypad.pollGamepads, originalGamepadPoll);
	assert.equal(worker.postMessage, originalPost);
	assert.equal(worker.onmessage, originalOnMessage);
	assert.equal(intervalCallback, null);
});

function createSamplerHarness(setProfilingEnabled) {
	let intervalCallback = null;
	const worker = {
		postMessage() {},
		onmessage() {}
	};
	const renderPath = {
		worker,
		workerFailed: false,
		delay: 0,
		skipFrame: false,
		setProfilingEnabled,
		startDraw() {},
		finishDraw() {}
	};
	const core = {
		rom: {},
		advanceFrame() {},
		keypad: { pollGamepads() {} },
		video: { renderPath }
	};
	const originalAdvance = core.advanceFrame;
	const originalPost = worker.postMessage;
	const fakeWindow = {
		performance: { now() { return 10; } },
		setInterval(callback) {
			intervalCallback = callback;
			return 19;
		},
		clearInterval(id) {
			assert.equal(id, 19);
			intervalCallback = null;
		}
	};
	const context = vm.createContext({ window: fakeWindow, gba: core });
	vm.runInContext(samplerSource, context);
	return {
		core,
		fakeWindow,
		originalAdvance,
		originalPost,
		get intervalCallback() { return intervalCallback; }
	};
}

test("performance sampler rolls back wrappers and timers when startup fails", () => {
	const profilingStates = [];
	const harness = createSamplerHarness((enabled) => {
		profilingStates.push(enabled);
		if (enabled) {
			throw new Error("profiling unavailable");
		}
	});

	assert.throws(() => harness.fakeWindow.gbaPerf.start(), /profiling unavailable/);
	assert.deepEqual(profilingStates, [true, false]);
	assert.equal(harness.fakeWindow.gbaPerf.isRunning(), false);
	assert.equal(harness.core.advanceFrame, harness.originalAdvance);
	assert.equal(harness.core.video.renderPath.worker.postMessage, harness.originalPost);
	assert.equal(harness.intervalCallback, null);
});

test("performance sampler continues cleanup when renderer shutdown fails", () => {
	const harness = createSamplerHarness((enabled) => {
		if (!enabled) {
			throw new Error("profiling shutdown failed");
		}
	});

	harness.fakeWindow.gbaPerf.start();
	const report = harness.fakeWindow.gbaPerf.stop();

	assert.equal(harness.fakeWindow.gbaPerf.isRunning(), false);
	assert.deepEqual(Array.from(report.cleanupErrors), [
		"disable renderer profiling: profiling shutdown failed"
	]);
	assert.equal(harness.core.advanceFrame, harness.originalAdvance);
	assert.equal(harness.core.video.renderPath.worker.postMessage, harness.originalPost);
	assert.equal(harness.intervalCallback, null);
});
