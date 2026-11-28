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
	const core = {
		rom: {},
		advanceFrame() {
			clock += 1;
		},
		video: { renderPath: renderer }
	};
	const originalAdvance = core.advanceFrame;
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
	assert.equal(worker.postMessage, originalPost);
	assert.equal(worker.onmessage, originalOnMessage);
	assert.equal(intervalCallback, null);
});
