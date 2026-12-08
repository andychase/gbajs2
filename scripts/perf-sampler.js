(function (root) {
	var maxSamples = 6000;
	var activeRun = null;

	function now() {
		return root.performance.now();
	}

	function addSample(samples, name, value) {
		if (Number.isFinite(value) && samples[name].length < maxSamples) {
			samples[name].push(value);
		}
	}

	function summarize(values) {
		if (!values.length) {
			return { count: 0, p50Ms: null, p90Ms: null, p95Ms: null, maxMs: null };
		}
		var sorted = values.slice().sort(function (a, b) { return a - b; });
		var percentile = function (p) {
			return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)];
		};
		return {
			count: values.length,
			p50Ms: percentile(0.50),
			p90Ms: percentile(0.90),
			p95Ms: percentile(0.95),
			maxMs: sorted[sorted.length - 1]
		};
	}

	function byteLength(value) {
		if (value && Number.isFinite(value.byteLength)) {
			return value.byteLength;
		}
		if (value && value.data && Number.isFinite(value.data.byteLength)) {
			return value.data.byteLength;
		}
		return 0;
	}

	function transferListBytes(transferList) {
		if (!Array.isArray(transferList)) {
			return 0;
		}
		var bytes = 0;
		for (var i = 0; i < transferList.length; ++i) {
			bytes += byteLength(transferList[i]);
		}
		return bytes;
	}

	function average(values) {
		if (!values.length) {
			return null;
		}
		return values.reduce(function (sum, value) {
			return sum + value;
		}, 0) / values.length;
	}

	function currentCore() {
		if (typeof gba !== "undefined") {
			return gba;
		}
		return root.gba || null;
	}

	function start() {
		if (activeRun) {
			throw new Error("A GBA performance sample is already running");
		}
		var core = currentCore();
		if (!core || !core.video || !core.advanceFrame || !core.rom) {
			throw new Error("Load a GBA ROM before starting the performance sample");
		}

		var renderPath = core.video.renderPath;
		var worker = renderPath && renderPath.worker && !renderPath.workerFailed
			? renderPath.worker
			: null;
		var samples = {
			emulationFrameMs: [],
			gamepadPollMs: [],
			renderSubmissionMs: [],
			workerRenderMs: [],
			workerRoundTripMs: [],
			softwareRenderMs: [],
			transferredBytes: [],
			workerToMainBytes: [],
			returnedBackingBytes: [],
			scanlineQueues: [],
			heapBytes: [],
			longTaskMs: [],
			gcDurationMs: []
		};
		var counters = {
			advanceCalls: 0,
			gamepadPollCalls: 0,
			framesPosted: 0,
			framesReceived: 0,
			frameBuffersReturned: 0,
			skippedFrames: 0,
			softwareScanlines: 0,
			maxRenderDelay: 0,
			longTasks: 0,
			gcEvents: 0
		};
		var restores = [];
		var workerStartedAt = new Map();
		var softwareFrameMs = 0;
		var startedAt = now();
		var performanceObserver = null;
		var heapTimer = null;
		var profilingAttempted = false;

		function patch(target, key, makeWrapper) {
			if (!target || typeof target[key] !== "function") {
				return;
			}
			var original = target[key];
			var descriptor = Object.getOwnPropertyDescriptor(target, key);
			var wrapped = makeWrapper(original);
			target[key] = wrapped;
			restores.push(function () {
				if (target[key] !== wrapped) {
					return;
				}
				if (descriptor) {
					Object.defineProperty(target, key, descriptor);
				} else {
					delete target[key];
				}
			});
		}

		try {
			patch(core, "advanceFrame", function (original) {
				return function () {
					var before = now();
					try {
						return original.apply(this, arguments);
					} finally {
						addSample(samples, "emulationFrameMs", now() - before);
						++counters.advanceCalls;
					}
				};
			});

			patch(core.keypad, "pollGamepads", function (original) {
				return function () {
					var before = now();
					try {
						return original.apply(this, arguments);
					} finally {
						addSample(samples, "gamepadPollMs", now() - before);
						++counters.gamepadPollCalls;
					}
				};
			});

			patch(renderPath, "startDraw", function (original) {
				return function () {
					if (!worker) {
						softwareFrameMs = 0;
					}
					var result = original.apply(this, arguments);
					if (this.skipFrame) {
						++counters.skippedFrames;
					}
					counters.maxRenderDelay = Math.max(
						counters.maxRenderDelay,
						Number(this.delay) || 0
					);
					return result;
				};
			});

			if (worker) {
				patch(renderPath, "finishDraw", function (original) {
					return function () {
						var before = now();
						try {
							return original.apply(this, arguments);
						} finally {
							addSample(samples, "renderSubmissionMs", now() - before);
						}
					};
				});
				patch(worker, "postMessage", function (original) {
					return function (message, transferList) {
						if (message && message.type === "finish") {
							workerStartedAt.set(message.frame, now());
							++counters.framesPosted;
							addSample(
								samples,
								"transferredBytes",
								transferListBytes(transferList)
							);
							addSample(
								samples,
								"scanlineQueues",
								message.scanlines ? message.scanlines.length : 0
							);
						} else if (message && message.type === "backing") {
							++counters.frameBuffersReturned;
							addSample(
								samples,
								"returnedBackingBytes",
								transferListBytes(transferList)
							);
						}
						return original.apply(this, arguments);
					};
				});
				patch(worker, "onmessage", function (original) {
					return function (event) {
						var data = event && event.data;
						if (data && data.type === "finish") {
							++counters.framesReceived;
							addSample(
								samples,
								"workerToMainBytes",
								byteLength(data.backing)
							);
							addSample(samples, "workerRenderMs", data.renderMs);
							if (workerStartedAt.has(data.frame)) {
								addSample(
									samples,
									"workerRoundTripMs",
									now() - workerStartedAt.get(data.frame)
								);
								workerStartedAt.delete(data.frame);
							}
						}
						return original.call(this, event);
					};
				});
				if (typeof renderPath.setProfilingEnabled === "function") {
					profilingAttempted = true;
					renderPath.setProfilingEnabled(true);
				}
			} else if (renderPath && renderPath.drawScanline) {
				patch(renderPath, "drawScanline", function (original) {
					return function () {
						var before = now();
						try {
							return original.apply(this, arguments);
						} finally {
							softwareFrameMs += now() - before;
							++counters.softwareScanlines;
						}
					};
				});
				patch(renderPath, "finishDraw", function (original) {
					return function () {
						addSample(samples, "softwareRenderMs", softwareFrameMs);
						return original.apply(this, arguments);
					};
				});
			}

			function sampleHeap() {
				var memory = root.performance && root.performance.memory;
				if (memory && Number.isFinite(memory.usedJSHeapSize)) {
					addSample(samples, "heapBytes", memory.usedJSHeapSize);
				}
			}
			sampleHeap();
			heapTimer = root.setInterval(sampleHeap, 1000);
			if (typeof root.PerformanceObserver === "function") {
				try {
					var supportedTypes = root.PerformanceObserver.supportedEntryTypes || [];
					var observedTypes = [];
					if (supportedTypes.indexOf("longtask") >= 0) {
						observedTypes.push("longtask");
					}
					if (supportedTypes.indexOf("gc") >= 0) {
						observedTypes.push("gc");
					}
					if (observedTypes.length) {
						performanceObserver = new root.PerformanceObserver(function (list) {
							var entries = list.getEntries();
							for (var i = 0; i < entries.length; ++i) {
								var entry = entries[i];
								if (entry.entryType === "longtask") {
									++counters.longTasks;
									addSample(samples, "longTaskMs", entry.duration);
								} else if (entry.entryType === "gc") {
									++counters.gcEvents;
									addSample(samples, "gcDurationMs", entry.duration);
								}
							}
						});
						performanceObserver.observe({ entryTypes: observedTypes });
					}
				} catch (error) {
					if (performanceObserver) {
						try {
							performanceObserver.disconnect();
						} catch (disconnectError) {
							// Observer setup is optional; a failed disconnect must not block sampling.
						}
					}
					performanceObserver = null;
				}
			}

			activeRun = {
				core: core,
				renderPath: renderPath,
				worker: worker,
				samples: samples,
				counters: counters,
				restores: restores,
				workerStartedAt: workerStartedAt,
				startedAt: startedAt,
				heapTimer: heapTimer,
				performanceObserver: performanceObserver
			};
			return { started: true, renderPath: worker ? "worker" : "software" };
		} catch (error) {
			var cleanupErrors = [];
			function cleanup(label, callback) {
				try {
					callback();
				} catch (cleanupError) {
					cleanupErrors.push(label + ": " + (cleanupError.message || cleanupError));
				}
			}
			if (profilingAttempted && renderPath &&
				typeof renderPath.setProfilingEnabled === "function") {
				cleanup("disable renderer profiling", function () {
					renderPath.setProfilingEnabled(false);
				});
			}
			if (heapTimer !== null) {
				cleanup("clear heap timer", function () { root.clearInterval(heapTimer); });
			}
			if (performanceObserver) {
				cleanup("disconnect performance observer", function () {
					performanceObserver.disconnect();
				});
			}
			for (var restoreIndex = restores.length - 1; restoreIndex >= 0; --restoreIndex) {
				(function (restore) {
					cleanup("restore instrumented method", restore);
				})(restores[restoreIndex]);
			}
			if (cleanupErrors.length) {
				error.cleanupErrors = cleanupErrors;
			}
			throw error;
		}
	}

	function stop() {
		if (!activeRun) {
			throw new Error("No GBA performance sample is running");
		}
		var run = activeRun;
		activeRun = null;
		var cleanupErrors = [];
		function cleanup(label, callback) {
			try {
				callback();
			} catch (error) {
				cleanupErrors.push(label + ": " + (error.message || error));
			}
		}
		var endedAt = run.startedAt;
		cleanup("read sample end time", function () { endedAt = now(); });
		if (run.renderPath && typeof run.renderPath.setProfilingEnabled === "function") {
			cleanup("disable renderer profiling", function () {
				run.renderPath.setProfilingEnabled(false);
			});
		}
		if (run.heapTimer !== null) {
			cleanup("clear heap timer", function () { root.clearInterval(run.heapTimer); });
		}
		if (run.performanceObserver) {
			cleanup("disconnect performance observer", function () {
				run.performanceObserver.disconnect();
			});
		}
		for (var i = run.restores.length - 1; i >= 0; --i) {
			(function (restore) {
				cleanup("restore instrumented method", restore);
			})(run.restores[i]);
		}
		var elapsedMs = endedAt - run.startedAt;
		var mainToWorkerBytesPerFrame = average(run.samples.transferredBytes);
		var workerToMainBytesPerFrame = average(run.samples.workerToMainBytes);
		var returnedBackingBytesPerFrame = average(run.samples.returnedBackingBytes);
		var transferBytesPerFrame =
			(mainToWorkerBytesPerFrame || 0) +
			(workerToMainBytesPerFrame || 0) +
			(returnedBackingBytesPerFrame || 0);
		var heapSamples = run.samples.heapBytes;
		var report = {
			renderPath: run.worker ? "worker" : "software",
			finalRenderPathChanged: run.core.video.renderPath !== run.renderPath,
			elapsedMs: elapsedMs,
			measuredAdvanceFps: elapsedMs > 0
				? (run.counters.advanceCalls * 1000) / elapsedMs
				: 0,
			advanceCalls: run.counters.advanceCalls,
			gamepadPollCalls: run.counters.gamepadPollCalls,
			framesPosted: run.counters.framesPosted,
			framesReceived: run.counters.framesReceived,
			frameBuffersReturned: run.counters.frameBuffersReturned,
			skippedFrames: run.counters.skippedFrames,
			softwareScanlines: run.counters.softwareScanlines,
			maxRenderDelay: run.counters.maxRenderDelay,
			workerFramesStillPending: run.workerStartedAt.size,
			cleanupErrors: cleanupErrors,
			transferredBytesPerFrame: mainToWorkerBytesPerFrame,
			workerToMainBytesPerFrame: workerToMainBytesPerFrame,
			returnedBackingBytesPerFrame: returnedBackingBytesPerFrame,
			transferBytesPerFrame: transferBytesPerFrame,
			heapUsage: {
				available: heapSamples.length > 0,
				startBytes: heapSamples.length ? heapSamples[0] : null,
				endBytes: heapSamples.length
					? heapSamples[heapSamples.length - 1]
					: null,
				peakBytes: heapSamples.length ? Math.max.apply(Math, heapSamples) : null,
				deltaBytes: heapSamples.length > 1
					? heapSamples[heapSamples.length - 1] - heapSamples[0]
					: null
			},
			samples: {
				emulationFrameMs: summarize(run.samples.emulationFrameMs),
				gamepadPollMs: summarize(run.samples.gamepadPollMs),
				renderSubmissionMs: summarize(run.samples.renderSubmissionMs),
				workerRenderMs: summarize(run.samples.workerRenderMs),
				workerRoundTripMs: summarize(run.samples.workerRoundTripMs),
				softwareRenderMs: summarize(run.samples.softwareRenderMs),
				transferredBytes: summarize(run.samples.transferredBytes),
				workerToMainBytes: summarize(run.samples.workerToMainBytes),
				returnedBackingBytes: summarize(run.samples.returnedBackingBytes),
				scanlineQueues: summarize(run.samples.scanlineQueues),
				heapBytes: summarize(run.samples.heapBytes),
				longTaskMs: summarize(run.samples.longTaskMs),
				gcDurationMs: summarize(run.samples.gcDurationMs)
			},
			rawSamples: run.samples
		};
		return report;
	}

	root.gbaPerf = {
		start: start,
		stop: stop,
		isRunning: function () { return !!activeRun; }
	};

	function reportForPanel(report) {
		return {
			renderPath: report.renderPath,
			measuredAdvanceFps: report.measuredAdvanceFps,
			advanceCalls: report.advanceCalls,
			framesPosted: report.framesPosted,
			framesReceived: report.framesReceived,
			frameBuffersReturned: report.frameBuffersReturned,
			skippedFrames: report.skippedFrames,
			maxRenderDelay: report.maxRenderDelay,
			workerFramesStillPending: report.workerFramesStillPending,
			cleanupErrors: report.cleanupErrors,
			transferBytesPerFrame: {
				mainToWorkerScanlineData: report.transferredBytesPerFrame,
				workerToMainFrameBuffer: report.workerToMainBytesPerFrame,
				mainReturnedFrameBuffer: report.returnedBackingBytesPerFrame,
				totalMeasured: report.transferBytesPerFrame
			},
			frameTimeMs: {
				emulation: report.samples.emulationFrameMs,
				workerRender: report.samples.workerRenderMs,
				workerRoundTrip: report.samples.workerRoundTripMs,
				mainThreadSubmission: report.samples.renderSubmissionMs,
				softwareRenderer: report.samples.softwareRenderMs
			},
			input: {
				gamepadPollCalls: report.gamepadPollCalls,
				gamepadPollTimeMs: report.samples.gamepadPollMs
			},
			memory: report.heapUsage,
			mainThreadLongTasks: {
				count: report.longTasks,
				durationMs: report.samples.longTaskMs
			},
			garbageCollection: {
				count: report.gcEvents,
				durationMs: report.samples.gcDurationMs
			}
		};
	}

	function installControls() {
		var document = root.document;
		if (!document || !document.body || document.getElementById("gba-perf-panel")) {
			return;
		}
		var panel = document.createElement("section");
		panel.id = "gba-perf-panel";
		panel.setAttribute("aria-label", "性能采样");
		panel.style.cssText =
			"position:fixed;right:12px;bottom:12px;z-index:10000;" +
			"width:min(360px,90vw);max-height:70vh;overflow:auto;" +
			"padding:12px;border:1px solid #9aa4b2;border-radius:8px;" +
			"background:#111e;color:#fff;font:12px/1.45 system-ui,sans-serif;" +
			"box-shadow:0 4px 24px #0008";
		var heading = document.createElement("strong");
		heading.textContent = "性能采样（仅此页）";
		panel.appendChild(heading);
		var controls = document.createElement("div");
		controls.style.cssText = "display:flex;gap:8px;margin:8px 0";
		var startButton = document.createElement("button");
		startButton.type = "button";
		startButton.textContent = "开始采样";
		var stopButton = document.createElement("button");
		stopButton.type = "button";
		stopButton.textContent = "结束并汇总";
		stopButton.disabled = true;
		controls.appendChild(startButton);
		controls.appendChild(stopButton);
		panel.appendChild(controls);
		var status = document.createElement("p");
		status.textContent = "先载入游戏，再开始采样。建议覆盖复杂场景至少 20 秒。";
		panel.appendChild(status);
		var output = document.createElement("pre");
		output.setAttribute("aria-live", "polite");
		output.style.cssText = "white-space:pre-wrap;overflow-wrap:anywhere;margin:0";
		panel.appendChild(output);
		document.body.appendChild(panel);

		startButton.addEventListener("click", function () {
			try {
				var result = start();
				startButton.disabled = true;
				stopButton.disabled = false;
				output.textContent = "";
				status.textContent = "采样中：" + result.renderPath + " 渲染路径";
			} catch (error) {
				var message = error && error.message ? error.message : String(error);
				if (error && error.cleanupErrors && error.cleanupErrors.length) {
					message += "；回滚清理警告：" + error.cleanupErrors.join("；");
				}
				status.textContent = message;
			} finally {
				var sampling = root.gbaPerf.isRunning();
				startButton.disabled = sampling;
				stopButton.disabled = !sampling;
			}
		});
		stopButton.addEventListener("click", function () {
			try {
				var report = stop();
				root.gbaPerf.lastReport = report;
				startButton.disabled = false;
				stopButton.disabled = true;
				status.textContent = report.cleanupErrors.length
					? "采样已结束，但部分清理失败：" + report.cleanupErrors.join("；")
					: "采样完成：" + report.advanceCalls + " 帧，" +
						(report.elapsedMs / 1000).toFixed(1) + " 秒";
					output.textContent = JSON.stringify(reportForPanel(report), null, 2);
				} catch (error) {
					var message = error && error.message ? error.message : String(error);
					status.textContent = root.gbaPerf.isRunning()
						? "无法结束采样：" + message
						: "采样已结束，但报告处理失败：" + message;
			} finally {
				var sampling = root.gbaPerf.isRunning();
				startButton.disabled = sampling;
				stopButton.disabled = !sampling;
			}
		});
	}

	var search = root.location && root.location.search;
	if (search && /(?:^|[?&])perf=1(?:&|$)/.test(search)) {
		if (root.document && root.document.readyState === "loading") {
			root.document.addEventListener("DOMContentLoaded", installControls);
		} else {
			installControls();
		}
	}
})(window);
