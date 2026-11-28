# GBA performance sampling

Use this sampler to separate main-thread emulation work from renderer work. It
is opt-in and restores the wrapped functions when the sample stops.

The visual debugger now exposes this sampler in its **性能采样** panel. Load a
game, open **调试器**, start the capture, let the same scene run for 30–60
seconds, and stop to view a summary or download the full JSON report. Closing
the debugger also stops a running capture and restores the wrapped functions.
The DevTools steps below remain useful when automating repeated comparisons.

## Run a sample

1. Serve the project from its root and open it in Chrome or Chromium.
2. Load a ROM and reach a repeatable scene. Save a game state before a long
   battle or effect sequence so each run starts from the same point.
3. Open **调试器** and use the **性能采样** panel to start and stop the capture.
   The panel shows the summary and can download the complete JSON report.
4. Repeat at native CPU speed and with DevTools CPU throttling set to 4×. A
   throttled browser is a comparison proxy; test on the actual older device as
   well when one is available.

For automated comparisons, the sampler also exposes `window.gbaPerf`. Load it
from DevTools Console if the debugger panel is not being used:

   ```js
   window.__gbaPerfScript = document.createElement("script");
   window.__gbaPerfScript.src = "/scripts/perf-sampler.js";
   document.head.appendChild(window.__gbaPerfScript);
   ```

Then start the capture with `window.gbaPerf.start()`. Run the same scene for
30–60 seconds, then stop it with:

   ```js
   console.log(JSON.stringify(window.gbaPerf.stop(), null, 2));
   ```

## Report fields

- `emulationFrameMs`: time spent in one `advanceFrame()` call on the main
  thread. It includes CPU execution, PPU scheduling, audio work, and renderer
  submission, so do not add it to the worker time.
- `renderSubmissionMs`: main-thread work to assemble and post a frame to the
  worker, including dirty-memory payload preparation.
- `workerRenderMs`: time spent drawing the frame inside the render worker.
- `workerRoundTripMs`: elapsed time from posting the frame until the main thread
  receives the worker response. It includes scheduling and message transfer,
  so use `workerRenderMs` to isolate renderer CPU time.
- `transferredBytesPerFrame` and `scanlineQueues`: approximate memory traffic
  and state-change batching for worker frames.
- `skippedFrames`, `maxRenderDelay`, and `measuredAdvanceFps`: indicators of
  missed render work and playback throughput during the sample.
- `heapBytes`: one-second samples of Chrome's `performance.memory` when that
  non-standard API is available. It is a heap estimate, not allocation rate.
- `rawSamples`: bounded samples for comparing distributions between runs.

For the software fallback, `softwareRenderMs` sums the time measured around its
visible scanline calls. Per-scanline timing adds a small amount of profiler
overhead, so treat that field as diagnostic rather than a hardware-independent
benchmark.

## Repeatable renderer microbenchmark

Run `npm run benchmark:renderer` to compare the packed-pixel backdrop path with
the byte-wise fallback over repeated scanlines. The report includes median and
p95 time per scanline and verifies the resulting RGBA bytes match. Use this to
check changes to that specific output path; it does not measure CPU, game
workloads, the full PPU compositor, browser canvas upload, or worker scheduling.
For whole-emulator comparisons, use the opt-in sampler above with the same ROM,
scene, BIOS, and browser settings.
