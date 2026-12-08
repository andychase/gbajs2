const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(
	path.join(__dirname, "..", "js", "audio.js"),
	"utf8"
);

function makeAudio(options = {}) {
	const events = [];
	const scriptNode = {
		connect() {
			events.push("script-connect");
		},
		disconnect() {
			events.push("script-disconnect");
		}
	};
	let workletNode;
	let createScriptProcessorCalls = 0;
	class MockAudioContext {
		constructor() {
			if (options.rejectContext) {
				throw new Error("audio context unavailable");
			}
			this.sampleRate = 48000;
			this.state = options.contextState || "suspended";
			this.destination = {};
			this.audioWorklet = {
				addModule() {
					return options.rejectModule
						? Promise.reject(new Error("module load failed"))
						: Promise.resolve();
				}
			};
		}
		createScriptProcessor() {
			++createScriptProcessorCalls;
			if (options.rejectScriptProcessor) {
				throw new Error("legacy audio unavailable");
			}
			return scriptNode;
		}
		resume() {
			events.push("context-resume");
			return options.rejectResume
				? Promise.reject(new Error("audio resume was denied"))
				: Promise.resolve();
		}
	}
	class MockAudioWorkletNode {
		constructor() {
			workletNode = this;
			this.listeners = {};
			this.port = {
				close() {
					events.push("worklet-close");
				},
				postMessage() {}
			};
		}
		addEventListener(name, callback) {
			this.listeners[name] = callback;
		}
		connect() {
			events.push("worklet-connect");
			if (options.rejectWorkletConnect) {
				throw new Error("worklet connection failed");
			}
		}
		disconnect() {
			events.push("worklet-disconnect");
		}
	}
	const window = {
		AudioContext: MockAudioContext,
		AudioWorkletNode: MockAudioWorkletNode
	};
	const context = vm.createContext({
		window,
		AudioContext: MockAudioContext,
		document: { currentScript: null }
	});
	vm.runInContext(source, context, { filename: "js/audio.js" });
	const Audio = vm.runInContext("GameBoyAdvanceAudio", context);
	const audio = new Audio();
	return {
		audio,
		events,
		scriptNode,
		get workletNode() { return workletNode; },
		get createScriptProcessorCalls() { return createScriptProcessorCalls; }
	};
}

test("audio falls back to ScriptProcessor when the Worklet module fails", async () => {
	const harness = makeAudio({ rejectModule: true });
	await harness.audio.audioWorkletPromise;

	assert.equal(harness.audio.workletNode, null);
	assert.equal(harness.audio.audioNode, harness.scriptNode);
	assert.equal(harness.createScriptProcessorCalls, 1);
});

test("audio falls back when a Worklet cannot connect to the output graph", async () => {
	const harness = makeAudio({ rejectWorkletConnect: true });
	await harness.audio.audioWorkletPromise;
	harness.audio.enabled = true;
	harness.audio.connectAudioOutput();

	assert.equal(harness.audio.workletNode, null);
	assert.equal(harness.audio.audioNode, harness.scriptNode);
	assert.equal(harness.audio.audioConnected, true);
	assert.deepEqual(harness.events, [
		"worklet-connect",
		"worklet-close",
		"script-connect"
	]);
});

test("audio falls back after a processor error and disconnects the failed node", async () => {
	const harness = makeAudio();
	await harness.audio.audioWorkletPromise;
	harness.audio.enabled = true;
	harness.audio.connectAudioOutput();
	const failedNode = harness.workletNode;
	failedNode.listeners.processorerror();

	assert.equal(harness.audio.workletNode, null);
	assert.equal(harness.audio.audioNode, harness.scriptNode);
	assert.equal(harness.audio.audioConnected, true);
	assert.deepEqual(harness.events, [
		"worklet-connect",
		"worklet-disconnect",
		"worklet-close",
		"script-connect"
	]);

	failedNode.listeners.processorerror();
	assert.equal(harness.createScriptProcessorCalls, 1);
});

test("legacy audio setup failures do not reject emulator initialization", async () => {
	const harness = makeAudio({
		rejectModule: true,
		rejectScriptProcessor: true
	});
	await assert.doesNotReject(harness.audio.audioWorkletPromise);
	assert.equal(harness.audio.audioNode, null);
	assert.equal(harness.createScriptProcessorCalls, 1);
});

test("an unavailable AudioContext leaves emulation running without audio", () => {
	const harness = makeAudio({ rejectContext: true });
	harness.audio.core = { irq: { FREQUENCY: 16777216 } };

	assert.equal(harness.audio.context, null);
	assert.doesNotThrow(() => harness.audio.clear());
	assert.doesNotThrow(() => harness.audio.setEnabled(true));
	assert.equal(harness.audio.masterEnable, true);
	assert.equal(harness.audio.buffers, undefined);
});

test("audio state snapshots preserve Direct Sound DMA routing", () => {
	const source = makeAudio({ rejectContext: true }).audio;
	source.cpuFrequency = 16777216;
	source.dmaA = 2;
	source.dmaB = 1;
	const snapshot = source.freeze();

	const restored = makeAudio({ rejectContext: true }).audio;
	restored.cpuFrequency = 16777216;
	restored.defrost(snapshot);
	assert.equal(restored.dmaA, 2);
	assert.equal(restored.dmaB, 1);

	const legacySnapshot = { ...snapshot };
	delete legacySnapshot.dmaA;
	delete legacySnapshot.dmaB;
	restored.defrost(legacySnapshot);
	assert.equal(restored.dmaA, 1);
	assert.equal(restored.dmaB, 2);
});

test("audio enable safely resumes suspended contexts and ignores browser denial", async () => {
	const harness = makeAudio({ rejectResume: true });
	assert.doesNotThrow(() => harness.audio.setEnabled(true));
	await Promise.resolve();
	assert.equal(harness.events.includes("context-resume"), true);
	assert.equal(harness.audio.masterEnable, true);
});
