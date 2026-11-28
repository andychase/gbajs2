const assert = require("node:assert/strict");
const test = require("node:test");

const {
	parseArguments,
	runBenchmark
} = require("../scripts/renderer-benchmark.js");

test("renderer benchmark reports paired CPU timings and preserves pixel output", () => {
	const options = parseArguments([
		"--iterations", "10000",
		"--repeats", "5"
	]);
	const report = runBenchmark(options);

	assert.equal(report.outputsMatch, true);
	assert.ok(report.packedPixelPath.medianCpuMsPerScanline > 0);
	assert.ok(report.bytewisePath.medianCpuMsPerScanline > 0);
	assert.ok(Number.isFinite(report.medianCpuSpeedupPercent));
	assert.ok(Number.isFinite(report.pairedCpuSpeedupPercent.median));
	assert.ok(
		report.pairedCpuSpeedupPercent.p05 <=
			report.pairedCpuSpeedupPercent.median
	);
	assert.ok(
		report.pairedCpuSpeedupPercent.median <=
			report.pairedCpuSpeedupPercent.p95
	);
});
