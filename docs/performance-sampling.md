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

The Worker renderer is selected by default. To compare the same workload with
the software renderer, reload the page with `?renderer=software` (for example,
`http://localhost:8080/?renderer=software`), then load the same ROM and state
slot. The choice is applied before the emulator core is created. Omit the query
parameter to return to the Worker renderer.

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
- `gamepadPollMs` and `gamepadPollCalls`: time and call count for the input
  layer's Gamepad API polling. The call is nested inside `emulationFrameMs`;
  use it to estimate polling overhead, not as an additional cost to add to the
  frame total. The wrapper adds a small measurement cost and does not measure
  browser-internal device polling.
- `emulationFrameCpuMs`: Node process CPU time consumed during that headless
  `advanceFrame()` call. Compare it with `emulationFrameMs`: a much larger
  wall-clock value points to host scheduling pauses or other waits, rather
  than extra emulator CPU work. This field is headless-only and is not directly
  comparable to browser worker timings.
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

## Browser combat sample (2026-11-28)

Captured `Castlevania: Circle of the Moon` in Chrome on the current M3 desktop,
using the Worker renderer. The scene included a wolf encounter and blue
projectile effects, with brief attack inputs during the capture. The 48.6-second
sample covered 2,898 frame advances at 59.63 FPS. Main-thread emulation time was
7.4 ms p50 and 11.8 ms p95 (15.2 ms maximum); Worker drawing was 4.5 ms p50 and
6.2 ms p95 (17.4 ms maximum), while frame submission was 0.2 ms p95. All 2,898
posted frames were received, with no skipped frames or render delay. The
Worker round trip was 6.5 ms p95 (27.1 ms maximum). Heap samples were 47.2 MB
p50 and 60.5 MB p95 (61.0 MB maximum); the sampler reported no long tasks or GC
events.

This run does not show a sustained Worker rendering bottleneck, so it does not
justify prioritizing a renderer rewrite. It describes this desktop/browser
combination only; repeat the capture on the intended older device before
generalizing its performance.

## Browser PPU renderer comparison (2026-12-03)

Loaded the same `jsmolka/ppu/stripes.gba` pass scene in the local Codex
Chromium-based browser and sampled each renderer for just over 20 seconds.
The software path advanced 1,211 frames at 59.71 FPS; its `advanceFrame()`
time was 1.2 ms p50 / 3.1 ms p95, and software rendering was 0.9 ms p50 /
2.1 ms p95 (4.2 ms maximum). The Worker path advanced 1,210 frames at
59.70 FPS; all 1,210 posted frames were received, with no skipped frames or
render delay. Main-thread emulation was 0.4 ms p50 / 1.0 ms p95, Worker drawing
was 0.4 ms p50 / 1.1 ms p95, and round trip was 0.6 ms p50 / 1.3 ms p95.
Gamepad polling was 0.1 ms p95 in both runs. The sampler reported no long tasks
or garbage-collection events, and the browser console had no warnings or
errors.

Both paths kept real-time speed in this short capture. The PPU test is a small,
repeatable pass-screen ROM rather than a commercial game or a demanding effect
scene, and the browser and hardware versions were not captured. These results
check the browser Worker and fallback paths; they do not replace a longer game
sample or measurements on the older devices the project intends to support.

## Headless accuracy-ROM baseline (2026-11-29)

On Node.js 22.18.0 / Darwin arm64, `jsmolka-memory` ran with 60 warm-up frames
and five measured runs of 180 frames each. All 900 measured frames used 280,900
CPU cycles; each run produced the expected framebuffer hash
`59ce42abae9825c2d2579c5cd838e47d88be917e37ea36ff162d46fc5d0991e3`. Median
frame time was 0.744 ms (p95 0.875 ms). The emulation step outside the software
renderer was 0.387 ms p50 / 0.463 ms p95, and software rendering was 0.345 ms
p50 / 0.398 ms p95. The ROM is a synthetic accuracy test with a stable pass
screen, so this is a reproducible smoke baseline rather than a commercial-game
performance claim or a browser measurement.

On 2026-12-03, the same Node.js 22.18.0 / Darwin arm64 setup completed another
five-repeat sample. All 900 measured frames used 280,900 CPU cycles and produced
the same framebuffer hash. Frame time measured 0.719 ms p50 / 0.780 ms p95;
software rendering measured 0.335 ms p50 / 0.360 ms p95, and emulation outside
rendering measured 0.374 ms p50 / 0.416 ms p95. This is an independent repeat,
not an A/B comparison or evidence of a code speedup.

A third repeat on 2026-12-03 produced the same framebuffer hash and cycle count
across all five runs. Frame time measured 0.740 ms p50 / 0.787 ms p95; software
rendering measured 0.344 ms p50 / 0.365 ms p95, and emulation outside rendering
measured 0.386 ms p50 / 0.422 ms p95. The variation from the earlier samples
is run-to-run noise, not a code comparison.

A fourth repeat on 2026-12-03 again produced the same framebuffer hash and cycle
count across five runs. Frame time measured 0.765 ms p50 / 0.872 ms p95;
software rendering measured 0.352 ms p50 / 0.397 ms p95, and emulation outside
rendering measured 0.395 ms p50 / 0.459 ms p95. This remains consistent with
the earlier baseline within ordinary run-to-run variation.

## Headless PPU-stripes workload (2026-12-03)

The same 60-frame warm-up and five repeats were run against the
`jsmolka/ppu/stripes.gba` test ROM for 180 measured frames each. Use:

```sh
npm run benchmark:emulator -- --rom accuracy/roms/jsmolka/ppu/stripes.gba \
  --frames 180 --warmup-frames 60 --repeats 5
```

All 900 frames used 280,900 CPU cycles and produced the pinned framebuffer hash
`4600c4f2749300b40f34dea969165d4d08d652543620076fb5cae249426f238d` on Node.js
22.18.0 / Darwin arm64. Frame time was 0.700 ms p50 / 0.754 ms p95; software
rendering was 0.311 ms p50 / 0.332 ms p95, and emulation outside rendering was
0.380 ms p50 / 0.415 ms p95. The repeated hash and cycle counts check that the
timing sample stays on the same test pass. This is still a synthetic pass-screen
workload, not a commercial game or an older-device measurement.

## Controller profile lookup microbenchmark (2026-12-03)

On Node.js 22.18.0 / Darwin arm64, an alternating A/B comparison ran
`getGamepadInput()` 100,000 times per sample on an unknown-layout controller
with a saved profile for all ten GBA buttons. The previous path resolved the
controller profile inside each binding's enable and lookup checks; the current
path resolves it once per input poll. Five paired runs measured 639–644 ms
before and 498–503 ms after, a 21.4–22.3% reduction in this input-only sample.
Both paths produced the same accumulated input mask (`41,700,000`). This is a
microbenchmark of the mapped custom-controller path, not a whole-emulator speed
claim; standard-layout devices take shorter checks in both versions.

## Repeatable renderer microbenchmark

Run `npm run benchmark:renderer` to compare the packed-pixel backdrop path with
the byte-wise fallback over repeated scanlines. The report includes wall time,
process CPU time, paired CPU speedups from alternating runs, and an RGBA output
parity check. Use it to check changes to that specific path; it does not measure
game workloads, the full PPU compositor, browser canvas upload, or worker
scheduling. For whole-emulator comparisons, use the opt-in sampler above with
the same ROM, scene, BIOS, and browser settings.

Two runs on Node.js 22.18.0 / Darwin arm64 used 50,000 iterations and 21
alternating repeats each. Packed-pixel process CPU medians were 27.6% and 29.5%
faster than the byte-wise fallback; the medians of paired speedups were 28.5%
and 29.4%, with p05–p95 ranges of 16.1%–36.4% and 20.5%–42.3%. Both runs
produced identical RGBA output. Wall-time rankings varied substantially between
separate runs, so use the paired process CPU results for this CPU-bound path.
This remains a local backdrop-path measurement, not a whole-game performance
claim.

A 2026-11-29 run on Node.js 22.18.0 / Darwin arm64 used 50,000 iterations and
nine alternating repeats. Packed-pixel process CPU time was 37.0% faster at
the median; paired CPU speedups ranged from 32.6% to 48.2%. The generated
RGBA outputs matched. This shorter run supports the same path-specific result,
but is not a substitute for the longer 21-repeat runs or a full-game capture.

A second 2026-11-29 run used 50,000 iterations and 21 alternating repeats.
The packed path's median process CPU time was 0.000406 ms per scanline versus
0.000556 ms for the byte-wise path, a 37.1% median reduction. The median of
paired speedups was 36.2%, with a p05–p95 range of 31.9%–39.8%; RGBA outputs
matched. This confirms the earlier path-specific result with more repeats,
but still does not measure a full game or browser rendering.

A shorter 2026-12-03 repeat using the default nine alternating runs measured a
38.1% median paired CPU speedup for the packed path (p05–p95: 35.4%–39.8%).
The two paths produced identical output. This confirms the local path-specific
gain; it is not a whole-game performance claim.

## Audio scheduler without a host output

When Web Audio is unavailable, there is no output buffer to consume synthesized
samples. The scheduler now advances those sample slots in a batch while keeping
the next sample cycle and ring position aligned; channel events and timer-driven
FIFO requests continue to run normally. Muting uses the same no-consumer path;
the ScriptProcessor fallback also resumes at the current sample position so it
does not replay ring data from the muted interval. A synthetic comparison
against the committed baseline on Node.js 22.18.0 / Darwin arm64 used 300
warm-up frames, 2,500 measured frames, and seven repeats with no active
channels and no host output buffers. Median scheduler time fell from 0.527 ms to
0.00039 ms per frame, and both versions ended with the same sample cycle and
ring position.
This narrow fallback-path result does not measure active game audio or total
emulator speed; the regression suite covers channel-event catch-up and the
sample-clock alignment.

## Audio mixer micro-optimization trial (rejected)

Computing the shared master-volume scale once and replacing `Math.min` / `Math.max`
with comparison branches looked faster in a no-waveform sample, so it was
retested with a 48 kHz ScriptProcessor stub and Golden Sun's non-zero audio
output. Two alternating 40-frame pairs (10 warm-up frames, 30 measured) on
Node.js 22.18.0 / Darwin arm64 showed the branch-clamp version 0.8% and 4.4%
slower by process CPU time. A shared-scale version that retained `Math.min` /
`Math.max` was 3.3% and 0.5% slower. Both produced identical framebuffer,
cycle, sample-count, and audio-waveform hashes. The trial was reverted; the
earlier silent-buffer result was not representative of active game audio.

## Audio mixer PSG-route fast path

The mixer now skips the PSG block when neither stereo side routes any PSG
channel. Direct Sound is still mixed independently. An alternating A/B test
used Golden Sun with a 48 kHz ScriptProcessor stub, 10 warm-up frames, 30
measured frames per run, and six pairs. Median process CPU time fell from
644.82 ms to 629.00 ms (2.45%); all six paired runs improved by 0.59–3.67%.
Framebuffer, CPU-cycle, sample-count, and audio-waveform hashes matched. This
is a narrow mix-stage result on a title whose route masks also disable PSG for
many frames; it is not a whole-emulator speedup claim.

An additional per-channel route-bit guard was tested with the same ROM and a
48 kHz output stub. The run produced 43,509 samples, 18,628 of them non-zero.
Across six alternating pairs, the candidate's aggregate median was 3.4% lower,
but only three pairs improved and the paired median was 0.7% slower; paired
results ranged from 7.0% faster to 3.5% slower. Output hashes matched. Because
the apparent gain was not repeatable, the per-channel guards were discarded;
only the consistently faster no-PSG-route fast path remains.

## Silent output mixer shortcut trial (rejected)

Tested a per-sample early return that wrote zero directly when PSG routing and
both Direct Sound channels were disabled. Eight alternating pairs of ten
million `sample()` calls showed the candidate median 4.7% slower in the silent
case and 1.9% slower with active PSG. Output buffers and ring positions were
identical. The extra checks cost more than the normal mixer path, so no source
change was kept.

## IRQ scheduler assertion-call trial (rejected)

Changed `pollNextEvent()` to call the invariant assertion only when its check
fails, then compared four alternating 40-frame Golden Sun runs (10 warm-up,
30 measured) on Node.js 22.18.0 / Darwin arm64 with a 48 kHz ScriptProcessor
stub. Pair deltas varied from 5.0% faster to 6.9% slower; aggregate median
process CPU time was 679.2 ms before and 684.4 ms after (0.8% slower). Every run
had the same framebuffer hash and CPU cycle total. The candidate was discarded
as noise-level or negative.

## CPU IRQ-reference capture trial (rejected)

Captured the stable IRQ object in the CPU step closure to avoid reading
`this.irq` on every instruction, then compared six alternating Golden Sun runs
(40 frames each, 10 warm-up and 30 measured) with the same headless audio stub.
The median process CPU time moved from 697.8 ms to 700.6 ms (0.4% slower), with
paired results ranging from 5.8% faster to 1.1% slower. Frame hashes and CPU
cycles matched in all runs. The candidate was discarded because the small
property-load saving did not produce a repeatable improvement.

## BIOS opcode-record fast path

The instruction fetch path records opcodes only while the address is in BIOS,
or while an HLE startup/IRQ handoff/return marker is pending. Its common ROM
path now avoids checking the BIOS-opcode callback before checking the address
range. Compared only this method against its committed version, six alternating
Golden Sun A/B pairs used 60 warm-up frames and 180 measured frames each. The
median sum of measured-frame process CPU time fell from 1,417.88 ms to
1,388.61 ms (2.1%); five of six paired runs improved, and the median paired
change was 2.4% faster. All runs had identical frame hashes and CPU-cycle
totals. This measures full headless frame CPU work with one method changed; it
does not isolate instruction dispatch or predict browser-worker performance.

An additional early return checked the three HLE startup/IRQ marker flags
before the normal-ROM branch. Across six more 180-frame pairs, the aggregate
median was 0.4% lower but the paired median was 0.5% slower; only two pairs
favored the candidate by more than measurement noise. Frame hashes and CPU
cycles matched, so this extra flag check was discarded.

## Mode-0 text background inline-write trial (rejected)

A Node V8 profile of the Castlevania opening sequence sampled `CPU.step` at
11.1% of total ticks, software `pushPixel` at 6.7%, and `finishScanline` at
3.6%. A candidate inlined the plain-pixel priority and palette writes inside
the mode-0 text background loop, bypassing `pushPixel` when windows and color
effects did not apply. A differential scanline test matched the generic path
for 4bpp, 8bpp, priority, and target-mask cases, but a same-process benchmark
did not show a speed gain.

On Node.js 22.18.0 / Darwin arm64 with the same Castlevania ROM, each side used
60 warm-up frames, 120 measured frames, and five repeats. Process CPU time was
11.489 ms p50 / 19.293 ms p95 before and 11.781 ms p50 / 19.329 ms p95 with
the candidate. The p50 moved 2.5% slower and p95 was effectively unchanged.
All runs produced the same framebuffer hash and CPU cycle total. The inline
path and its differential test were removed; do not count this candidate as a
performance improvement. Wall-clock frame times were dominated by host
scheduling pauses and were not used to judge the result.

## IRQ deadline-array caching trial (rejected)

Cached the timer and DMA arrays locally in `pollNextEvent()` and compared six
alternating Golden Sun runs with a 48 kHz output stub, 10 warm-up frames, and
30 measured frames. The median process CPU time moved from 1,014.17 ms to
1,066.48 ms, with five of six pairs slower. Framebuffer hashes and CPU cycles
matched, so the local-reference variant was discarded.

## CPU event-check spelling trial (rejected)

Changed the post-instruction deadline condition from `!(nextEvent > cycles)`
to the equivalent `cycles >= nextEvent` for valid scheduler values, then ran
six alternating Golden Sun pairs with the same warm-up and measured-frame
counts. Candidate runs had a 0.8% lower aggregate median, but paired changes
ranged from 9.9% faster to 3.3% slower and only four of six pairs improved.
Outputs and cycles matched. The tiny median shift was within run variation,
and the original form also preserves its behavior if a deadline becomes NaN,
so the candidate was not kept.

## Audio deadline local-cache trial (rejected)

Cached `nextEvent` and `nextSample` in local variables inside
`GameBoyAdvanceAudio.updateTimers()` and used those snapshots for its deadline
checks. Twelve alternating Golden Sun pairs used 10 warm-up frames and 30
measured frames. Eight pairs favored the candidate, but the median paired
change was only 0.3% faster; across all runs, the candidate median was 0.5%
slower. Framebuffer hashes and CPU cycles matched. The measured difference was
too small and inconsistent to keep the extra locals.

## Audio integer-deadline rounding fast path

`updateTimers()` rounds `nextEvent` upward after processing due audio events.
Most deadlines are already integers, so the scheduler now calls `Math.ceil()`
only when the value has a fractional part. Six alternating Golden Sun A/B pairs
used 10 warm-up frames and 30 measured frames. The median sum of measured-frame
CPU time fell from 691.05 ms to 661.66 ms (4.25%); five of six pairs improved,
with a median paired improvement of 5.47%. Framebuffer hashes and CPU cycles
matched in every run. This is a short headless benchmark and should be treated
as a workload-specific result, not a browser-wide performance guarantee.

Replacing the `% 1` integer check with `Number.isInteger()` was also measured
in six alternating pairs. The candidate median rose from 715.95 ms to 743.75
ms, and only two pairs improved. Outputs and CPU cycles still matched, but the
candidate was rejected as slower.

## IRQ timer-loop micro-optimizations (rejected)

Two variants were measured in six alternating Golden Sun pairs each, with 10
warm-up frames and 30 measured frames. Moving timer interval coercion inside
the due-event branch produced a 0.24% slower median paired result; replacing
`Math.max(cycles, cpu.cycles)` with a conditional assignment produced a 0.92%
slower median paired result. Neither candidate won consistently. Framebuffer
hashes and CPU cycles matched in every run, so both variants were discarded.

## CPU instruction-width local trial (rejected)

Captured the current instruction width once after the halt/BIOS-resume checks
and reused it for instruction prefetch and the PC increment before execution.
This keeps mode changes made by the current instruction visible to the next
step. Four alternating Golden Sun pairs showed a 0.9% lower aggregate median
for the candidate, but paired changes ranged from 5.4% faster to 5.1% slower
and only two of four pairs improved. Framebuffer hashes and CPU cycles matched;
the small median shift did not justify retaining the extra local state.

## CPU prefetch metadata local trial (rejected)

Cached `instruction.writesPC` for the prefetch decision while keeping the
post-execution read dynamic, because a BIOS call can change that flag during
execution. Six alternating Golden Sun pairs showed a 0.17% slower median paired
result; only three pairs improved. Framebuffer hashes and cycle totals matched,
so the extra local was removed.

## Frame-loop CPU/IRQ local-reference trial (rejected)

Cached the `cpu` and `irq` references used by `GameBoyAdvance.step()` across the
frame's instruction loop. Six alternating Golden Sun pairs gave a lower
aggregate candidate median (700.12 ms versus 713.65 ms), but only two pairs
favored the candidate and the median paired result was 0.55% slower. Frame
hashes and CPU cycles matched, so the local references were not retained.

## Inline the default frame-boundary check

`GameBoyAdvance.step()` used to call the default `waitFrame()` callback after
every emulated instruction. The default callback only reads and clears
`seenFrame`; the loop now performs that check inline when `doStep` is still the
default callback, while custom callbacks keep the original path. Six
alternating 30-frame pairs (10 warm-up frames) on Golden Sun improved the
median paired CPU time by 2.66% (four wins); six more pairs on Castlevania
improved it by 1.20% (four wins). The aggregate medians were 2.95% and 1.35%
lower respectively. Framebuffer hashes and final CPU-cycle totals matched in
all 12 pairs. These are short startup-sequence runs, so they do not replace a
combat/effect-scene measurement.

## CPU-loop IRQ null-check trial (rejected, 2026-11-29)

Removed the repeated `irq &&` guard from the two per-instruction frame-loop
conditions, since a constructed `GameBoyAdvance` always has an IRQ controller.
Eight alternating 10-warm-up/30-measured-frame Castlevania pairs gave a 2.61%
median paired CPU improvement (six wins), with matching framebuffer hashes
and CPU cycles. The same eight-pair Golden Sun run was 0.70% slower by median
paired CPU time (three wins); outputs still matched. Since the gain did not
transfer across games and these were short startup samples, the guard was kept.

## VCOUNT byte-read fast path (rejected, 2026-11-29)

A direct low-byte return for aligned VCOUNT reads improved an isolated
10-million-read microbenchmark: eight alternating pairs measured 927.52 ms
baseline versus 884.12 ms candidate (4.68% lower aggregate median; 7.56% median
paired improvement). That result did not transfer to the emulator workload. A
mixed IO microbenchmark was 3.36% slower by median paired CPU time, and six
alternating 30-frame Castlevania ROM pairs (10 warm-up frames) measured
352.25 ms baseline versus 370.04 ms candidate, about 5.1% slower overall; only
two pairs favored the candidate and the median paired result was 1.52% slower.
Every pair kept identical framebuffer hashes and final CPU cycles. The fast
path was removed. Regression coverage still checks both VCOUNT byte lanes.

## BIOS opcode instrumentation branch order (rejected, 2026-11-29)

Moved the instruction-address checks ahead of the BIOS method checks so normal
cartridge fetches would skip the BIOS-fetch callback lookup. Two candidate runs
used Castlevania, 60 warm-up frames, 120 measured frames, and five repeats.
The baseline process-CPU frame p50/p95 was 11.489/19.293 ms. The candidate
runs measured 10.718/17.759 ms and 11.931/19.930 ms, so the result changed
direction between repeats. Every run kept the same framebuffer hash and final
CPU cycle count. The change was removed because these samples did not show a
repeatable speed improvement.

## Repeatable ROM benchmark

For a repeatable software-renderer workload, run the same legal ROM through
`npm run benchmark:emulator -- --rom /path/to/game.gba --frames 180`. The
runner warms up each fresh emulator instance for 60 frames, measures 180 frames,
and repeats the run five times. It reports p50 and p95 frame time, emulator
step time, software scanline rendering time, frame-loop overhead, cycles per
frame, and whether every repeat produced the same final frame and cycle count.
The report includes the ROM hash and Node.js version so results can be compared
safely. Emulator step time includes CPU execution and device scheduling; it also
includes the measured scanline rendering work.
The report's `romSetupMs` measures `setRom()` once per repeat, separately from
per-frame emulation time.

Use `--state-input /path/to/checkpoint` to begin from a repeatable gameplay
scene, or tune `--warmup-frames`, `--frames`, and `--repeats`. An optional JSON
input schedule uses frame numbers relative to the start of each run, including
warm-up frames. The benchmark uses the headless software-renderer path; it does
not measure browser workers, audio output, host gamepad polling, or presentation
latency. `emulationStepOutsideSoftwareRendererMs` subtracts measured scanline
time from the emulator step and is a diagnostic estimate, not an isolated CPU
instruction timer.

## Combined working-tree comparison (2026-11-28)

Before and after a broader change batch, the same `Castlevania: Circle of the
Moon` ROM was run on Node.js 22.18.0 / arm64 with 60 warm-up frames, 180
measured frames, and three repeats. The run started from the ROM's initial
sequence, without a saved battle state. The batch included memory access,
renderer, and ROM-loading changes, so this comparison does not isolate the
typed-array memory path.

| Measurement | Before | After | Change |
| --- | ---: | ---: | ---: |
| Emulation frame p50 | 26.11 ms | 21.35 ms | -18% |
| Emulation frame p95 | 57.85 ms | 41.20 ms | -29% |
| Software rendering p50 | 6.13 ms | 4.67 ms | -24% |
| Software rendering p95 | 17.59 ms | 14.07 ms | -20% |
| Step outside software rendering p50 | 19.47 ms | 15.96 ms | -18% |
| Step outside software rendering p95 | 41.21 ms | 27.37 ms | -34% |

Each version produced the same framebuffer hash and final CPU cycle count on
all three repeats. Maximum-frame outliers remained high in both runs (403.52 ms
before, 324.35 ms after); treat the p50/p95 movement as evidence for this ROM
and runtime, not a browser-wide or combat-scene guarantee. Repeat with a saved
battle/effect checkpoint before making a broader performance claim.
A separate six-pair comparison that changed only the `MemoryView` accessors
showed no repeatable whole-frame gain; its median was about 0.9% slower with
typed arrays. The table above should not be cited as proof that this memory
change alone produced the improvement.

## ROM load signature scan (2026-11-28)

`setRom()` previously decoded every ROM byte into an ever-growing JavaScript
string while looking for a save-type marker. It now groups the six complete
ASCII markers by first byte and uses typed-array `indexOf`, preserving the
first-complete-marker rule and the Flash-size override. A same-process scan-only
comparison on seven supplied ROMs found the grouped search 1.9–196 times faster
than six independent searches; each scan returned the same marker and ending
offset. The large gains occur when a marker appears early, because later ROM
regions no longer need to be searched for every marker.

On Castlevania, the old byte-by-byte implementation measured 1,864.8 ms median
and 2,790.8 ms maximum for five `setRom()` calls. The grouped version measured
33.5 ms median and 53.3 ms maximum for three calls. Those runs had different
desktop load, so the total `setRom()` comparison is indicative rather than a
controlled percentage claim. The grouped version loaded seven supplied ROMs
in 22–69 ms median over three repeats each; every repeat produced a consistent
framebuffer hash and final CPU cycle count. This startup-only change does not
claim to improve in-game frame time.

When no host audio output buffers exist, the audio timer now advances due
silent sample slots in a batch while still processing channel events at their
scheduled deadlines. Regression coverage checks both ring-clock catch-up and
wave-channel catch-up. This path applies to headless runs and browsers without
an audio context; no whole-game frame-time gain is claimed from the current
noisy local measurements.

## Castlevania combat/effects browser sample (2026-11-29)

The local browser debugger sampled the supplied `DRACULA AGB1` ROM for 47.18
seconds (2,723 frame advances). It began on an active combat/effects screen but
the game later moved through its demo and title sequence, so this is not a
fixed-scene sample. It measured 57.72 advances per second with no skipped
frames and no worker render delay. Emulation-frame p50/p95/max were
7.7/12.1/16.3 ms; worker-render p50/p95/max were 5.6/9.3/23.0 ms; worker
round-trip p50/p95/max were 6.1/10.1/39.7 ms.

A second 69.22-second run began in a combat/effects screen and advanced into
the Audience Room without input. It measured 59.49 advances per second, with
no skipped frames or render delay. Emulation-frame p50/p95/max were
7.6/11.6/16.1 ms; worker-render p50/p95/max were 5.0/7.9/15.1 ms; worker
round-trip p50/p95/max were 5.4/8.5/15.4 ms. The two runs show that worker
render p95 can rise above the opening-sequence sample's 6.2 ms, but neither
showed backlog or dropped frames, and the second run's p95 stayed below the
16.7 ms 60-FPS frame interval. Keep the renderer path unchanged until a
repeatable battle checkpoint confirms a persistent rendering bottleneck.
