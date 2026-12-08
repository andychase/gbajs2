class GameBoyAdvanceAudioProcessor extends AudioWorkletProcessor {
	constructor() {
		super();
		this.capacity = 32768;
		this.mask = this.capacity - 1;
		this.left = new Float32Array(this.capacity);
		this.right = new Float32Array(this.capacity);
		this.readIndex = 0;
		this.available = 0;
		this.position = 0;
		this.ratio = 32768 / sampleRate;
		this.enabled = true;
		this.generation = 0;
		this.waitingForData = false;
		this.port.onmessage = (event) => this.handleMessage(event.data);
	}
	handleMessage(message) {
		if (!message) {
			return;
		}
		if (message.type === "reset") {
			this.generation = message.generation;
			this.available = 0;
			this.readIndex = 0;
			this.position = 0;
			this.waitingForData = false;
			this.enabled = message.enabled !== false;
			this.setRatio(message.ratio);
			return;
		}
		if (message.generation !== this.generation) {
			return;
		}
		if (message.type === "enabled") {
			this.enabled = message.enabled !== false;
			this.available = 0;
			this.readIndex = 0;
			this.position = 0;
			this.waitingForData = false;
			this.setRatio(message.ratio);
			return;
		}
		if (message.type === "ratio") {
			this.setRatio(message.ratio);
			return;
		}
		if (message.type !== "samples") {
			return;
		}
		this.waitingForData = false;
		this.setRatio(message.ratio);
		if (!this.enabled) {
			return;
		}
		this.appendSamples(message.left, message.right);
	}
	setRatio(ratio) {
		if (Number.isFinite(ratio) && ratio > 0) {
			this.ratio = ratio;
		}
	}
	appendSamples(left, right) {
		if (!left || !right) {
			return;
		}
		var count = Math.min(left.length, right.length);
		var overflow = Math.max(0, this.available + count - this.capacity);
		if (overflow) {
			this.readIndex = (this.readIndex + overflow) & this.mask;
			this.available -= overflow;
			this.position = Math.max(0, this.position - overflow);
		}
		var writeIndex = (this.readIndex + this.available) & this.mask;
		for (var i = 0; i < count; ++i) {
			var index = (writeIndex + i) & this.mask;
			this.left[index] = left[i];
			this.right[index] = right[i];
		}
		this.available += count;
	}
	requestData() {
		if (this.waitingForData || !this.enabled) {
			return;
		}
		this.waitingForData = true;
		this.port.postMessage({
			type: "need-data",
			generation: this.generation,
			// Ask for a larger batch than the low-water mark so port traffic does
			// not fire on every 128-frame audio callback.
			minSamples: Math.ceil(128 * this.ratio * 8)
		});
	}
	process(inputs, outputs) {
		var output = outputs[0];
		if (!output || output.length < 1) {
			return true;
		}
		var left = output[0];
		var right = output[1];
		var monoOutput = !right;
		if (monoOutput) {
			right = left;
		}
		if (!this.enabled) {
			left.fill(0);
			if (!monoOutput) {
				right.fill(0);
			}
			return true;
		}

		var frameCount = left.length;
		var i = 0;
		var position = this.position;
		for (; i < frameCount; ++i) {
			var sampleIndex = position | 0;
			if (sampleIndex >= this.available) {
				break;
			}
			var currentIndex = (this.readIndex + sampleIndex) & this.mask;
			var nextIndex =
				sampleIndex + 1 >= this.available
					? currentIndex
					: (currentIndex + 1) & this.mask;
			var fraction = position - sampleIndex;
			var leftSample = this.left[currentIndex];
			var rightSample = this.right[currentIndex];
			var leftSampleOut =
				leftSample + (this.left[nextIndex] - leftSample) * fraction;
			var rightSampleOut =
				rightSample + (this.right[nextIndex] - rightSample) * fraction;
			left[i] = monoOutput
				? (leftSampleOut + rightSampleOut) * 0.5
				: leftSampleOut;
			if (!monoOutput) {
				right[i] = rightSampleOut;
			}
			position += this.ratio;
		}
		for (; i < frameCount; ++i) {
			left[i] = 0;
			if (!monoOutput) {
				right[i] = 0;
			}
		}

		var consumed = Math.min(this.available, position | 0);
		this.readIndex = (this.readIndex + consumed) & this.mask;
		this.available -= consumed;
		this.position = position - consumed;
		if (this.available < Math.ceil(128 * this.ratio * 3)) {
			this.requestData();
		}
		return true;
	}
}

registerProcessor("gba-audio-processor", GameBoyAdvanceAudioProcessor);
