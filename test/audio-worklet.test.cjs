const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(
	path.join(__dirname, "..", "js", "audio-worklet.js"),
	"utf8"
);

function createProcessor(sampleRate) {
	let Processor;
	class AudioWorkletProcessorStub {
		constructor() {
			this.port = {
				messages: [],
				postMessage(message) {
					this.messages.push(message);
				}
			};
		}
	}
	const context = vm.createContext({
		AudioWorkletProcessor: AudioWorkletProcessorStub,
		sampleRate,
		registerProcessor(name, constructor) {
			assert.equal(name, "gba-audio-processor");
			Processor = constructor;
		}
	});
	vm.runInContext(source, context, { filename: "js/audio-worklet.js" });
	return new Processor();
}

function sendSamples(processor, generation, left, right, ratio) {
	processor.handleMessage({
		type: "samples",
		generation,
		left: Float32Array.from(left),
		right: Float32Array.from(right),
		ratio
	});
}

function render(processor, frameCount, channelCount) {
	const left = new Float32Array(frameCount);
	const right = channelCount === 1 ? left : new Float32Array(frameCount);
	processor.process([], [[left, ...(channelCount === 1 ? [] : [right])]]);
	return { left: Array.from(left), right: Array.from(right) };
}

test("audio worklet linearly resamples stereo samples across fractional positions", () => {
	const processor = createProcessor(48000);
	processor.handleMessage({
		type: "reset",
		generation: 4,
		enabled: true,
		ratio: 0.5
	});
	sendSamples(processor, 4, [0, 1, 2], [10, 12, 14], 0.5);

	assert.deepEqual(render(processor, 4, 2), {
		left: [0, 0.5, 1, 1.5],
		right: [10, 11, 12, 13]
	});
	assert.equal(processor.available, 1);
	assert.equal(processor.readIndex, 2);
	assert.equal(processor.port.messages[0].type, "need-data");
});

test("audio worklet zero-fills underruns and requests data only once", () => {
	const processor = createProcessor(48000);
	processor.handleMessage({
		type: "reset",
		generation: 1,
		enabled: true,
		ratio: 1
	});
	sendSamples(processor, 1, [0.25, -0.5], [0.5, -1], 1);

	assert.deepEqual(render(processor, 4, 2), {
		left: [0.25, -0.5, 0, 0],
		right: [0.5, -1, 0, 0]
	});
	assert.equal(processor.port.messages.length, 1);
	assert.deepEqual(render(processor, 4, 2), {
		left: [0, 0, 0, 0],
		right: [0, 0, 0, 0]
	});
	assert.equal(processor.port.messages.length, 1);

	sendSamples(processor, 1, [0.75], [-0.25], 1);
	assert.deepEqual(render(processor, 1, 2), {
		left: [0.75],
		right: [-0.25]
	});
});

test("audio worklet resets discard stale generations and honor mute", () => {
	const processor = createProcessor(44100);
	processor.handleMessage({
		type: "reset",
		generation: 2,
		enabled: true,
		ratio: 1
	});
	sendSamples(processor, 2, [1], [1], 1);
	processor.handleMessage({
		type: "reset",
		generation: 3,
		enabled: false,
		ratio: 2
	});
	sendSamples(processor, 2, [9], [9], 1);
	sendSamples(processor, 3, [8], [8], 2);
	assert.deepEqual(render(processor, 3, 2), {
		left: [0, 0, 0],
		right: [0, 0, 0]
	});
	assert.equal(processor.available, 0);
	assert.equal(processor.port.messages.length, 0);
});

test("audio worklet overflow drops the oldest queued samples in order", () => {
	const processor = createProcessor(32768);
	const initial = Float32Array.from({ length: 32768 }, (_, index) => index);
	processor.appendSamples(initial, initial);
	processor.appendSamples(Float32Array.of(32768, 32769), Float32Array.of(32768, 32769));

	assert.equal(processor.available, processor.capacity);
	assert.equal(processor.left[processor.readIndex], 2);
	assert.equal(processor.position, 0);
	assert.equal(processor.left[(processor.readIndex + processor.available - 1) & processor.mask], 32769);
});

test("audio worklet supports mono output by reusing its single channel", () => {
	const processor = createProcessor(48000);
	processor.handleMessage({
		type: "reset",
		generation: 1,
		enabled: true,
		ratio: 1
	});
	sendSamples(processor, 1, [0.125, -0.25], [0.5, -0.5], 1);

	assert.deepEqual(render(processor, 2, 1), {
		left: [0.3125, -0.375],
		right: [0.3125, -0.375]
	});
});
