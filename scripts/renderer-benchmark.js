#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { performance } = require("node:perf_hooks");

const rendererSource = fs.readFileSync(
	path.join(__dirname, "../js/video/software.js"),
	"utf8"
);
const context = vm.createContext({});
vm.runInContext(
	rendererSource +
		"\nglobalThis.createBenchmarkRenderer = function () { return new GameBoyAdvanceSoftwareRenderer(); };",
	context,
	{ filename: "js/video/software.js" }
);

function parseArguments(argv) {
	const options = { iterations: 50000, repeats: 9 };
	for (let index = 0; index < argv.length; ++index) {
		const name = argv[index];
		if (name === "--help" || name === "-h") {
			return { help: true };
		}
		if (name !== "--iterations" && name !== "--repeats") {
			throw new Error("Unknown option: " + name);
		}
		const value = argv[++index];
		if (!value || value.startsWith("--")) {
			throw new Error("Missing value for " + name);
		}
		const count = Number(value);
		if (!Number.isSafeInteger(count)) {
			throw new Error(name + " must be an integer");
		}
		if (name === "--iterations") {
			if (count < 10000 || count > 1000000) {
				throw new RangeError("--iterations must be from 10,000 to 1,000,000");
			}
			options.iterations = count;
		} else {
			if (count < 5 || count > 31) {
				throw new RangeError("--repeats must be from 5 to 31");
			}
			options.repeats = count;
		}
	}
	return options;
}

function createRenderer(usePackedPixels) {
	const renderer = context.createBenchmarkRenderer();
	renderer.clear({ SIZE_VRAM: 0x18000, SIZE_OAM: 0x400 });
	const data = new Uint8ClampedArray(240 * 160 * 4);
	renderer.setBacking({ data: data });
	if (!usePackedPixels) {
		// Force the byte-wise fallback to compare the same compositor workload.
		renderer.pixelData32 = null;
	}
	return { renderer: renderer, data: data };
}

function measure(sample, iterations) {
	const renderer = sample.renderer;
	const cpuStart = process.cpuUsage();
	const start = performance.now();
	for (let line = 0; line < iterations; ++line) {
		renderer.vcount = line % renderer.VERTICAL_PIXELS;
		renderer.finishScanline(renderer.scanline);
	}
	const elapsedMs = performance.now() - start;
	const elapsedCpu = process.cpuUsage(cpuStart);
	return {
		wallMs: elapsedMs,
		cpuMs: (elapsedCpu.user + elapsedCpu.system) / 1000
	};
}

function percentile(values, p) {
	const sorted = values.slice().sort(function (a, b) { return a - b; });
	return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)];
}

function runBenchmark(options) {
	const warmupIterations = Math.max(10000, options.iterations);
	const packedSample = createRenderer(true);
	const bytewiseSample = createRenderer(false);
	measure(packedSample, warmupIterations);
	measure(bytewiseSample, warmupIterations);
	const packedMs = [];
	const bytewiseMs = [];
	const packedCpuMs = [];
	const bytewiseCpuMs = [];
	const pairedCpuSpeedups = [];
	for (let repeat = 0; repeat < options.repeats; ++repeat) {
		let packed;
		let bytewise;
		if (repeat & 1) {
			bytewise = measure(bytewiseSample, options.iterations);
			packed = measure(packedSample, options.iterations);
		} else {
			packed = measure(packedSample, options.iterations);
			bytewise = measure(bytewiseSample, options.iterations);
		}
		packedMs.push(packed.wallMs / options.iterations);
		bytewiseMs.push(bytewise.wallMs / options.iterations);
		packedCpuMs.push(packed.cpuMs / options.iterations);
		bytewiseCpuMs.push(bytewise.cpuMs / options.iterations);
		pairedCpuSpeedups.push(
			(bytewise.cpuMs / packed.cpuMs - 1) * 100
		);
	}
	const outputsMatch = Buffer.from(packedSample.data).equals(
		Buffer.from(bytewiseSample.data)
	);
	const packedMedian = percentile(packedMs, 0.5);
	const bytewiseMedian = percentile(bytewiseMs, 0.5);
	const packedCpuMedian = percentile(packedCpuMs, 0.5);
	const bytewiseCpuMedian = percentile(bytewiseCpuMs, 0.5);
	return {
		benchmark: "software-renderer-finishScanline-backdrop",
		iterations: options.iterations,
		repeats: options.repeats,
		pixelsWritten: options.iterations * 240,
		packedPixelPath: {
			medianMsPerScanline: packedMedian,
			p95MsPerScanline: percentile(packedMs, 0.95),
			medianCpuMsPerScanline: packedCpuMedian,
			p95CpuMsPerScanline: percentile(packedCpuMs, 0.95)
		},
		bytewisePath: {
			medianMsPerScanline: bytewiseMedian,
			p95MsPerScanline: percentile(bytewiseMs, 0.95),
			medianCpuMsPerScanline: bytewiseCpuMedian,
			p95CpuMsPerScanline: percentile(bytewiseCpuMs, 0.95)
		},
		medianSpeedupPercent: (bytewiseMedian / packedMedian - 1) * 100,
		medianCpuSpeedupPercent:
			(bytewiseCpuMedian / packedCpuMedian - 1) * 100,
		pairedCpuSpeedupPercent: {
			median: percentile(pairedCpuSpeedups, 0.5),
			p05: percentile(pairedCpuSpeedups, 0.05),
			p95: percentile(pairedCpuSpeedups, 0.95)
		},
		outputsMatch: outputsMatch
	};
}

function printUsage() {
	process.stdout.write(
		"Usage: node scripts/renderer-benchmark.js [--iterations 10000..1000000] [--repeats 5..31]\n" +
		"Measures the software renderer's backdrop scanline path against its byte-wise fallback, with wall, process-CPU, and paired timing.\n"
	);
}

if (require.main === module) {
	try {
		const options = parseArguments(process.argv.slice(2));
		if (options.help) {
			printUsage();
		} else {
			const report = runBenchmark(options);
			process.stdout.write(JSON.stringify(report, null, 2) + "\n");
			if (!report.outputsMatch) {
				process.exitCode = 1;
			}
		}
	} catch (error) {
		process.stderr.write("Renderer benchmark failed: " + error.message + "\n");
		process.exitCode = 1;
	}
}

module.exports = { parseArguments, runBenchmark };
