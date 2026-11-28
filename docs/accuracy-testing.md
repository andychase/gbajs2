# GBA ROM accuracy checks

Unit tests exercise specific CPU, memory, timing, renderer, save, and input
behaviors. The headless runner adds an end-to-end check that loads an actual
ROM in the emulator core, advances a fixed number of frames, and captures the
software renderer's final framebuffer.

## Capture a frame

```sh
node scripts/headless-runner.js \
  --rom /path/to/test.gba \
  --frames 180 \
  --output /tmp/gbajs2-frame.bgr555 \
  --save-input /path/to/game.sav \
  --save-output /tmp/gbajs2-save.sav
```

The output is exactly 76,800 bytes: 240×160 little-endian BGR555 pixels. The
optional save input loads raw cartridge `.sav` bytes before execution; the
optional save output captures the raw battery data produced during the run.
The default BIOS is the small HLE BIOS bundled with gbajs2. To check behavior
with an official BIOS, provide a user-supplied 16 KiB dump:

```sh
node scripts/headless-runner.js \
  --rom /path/to/test.gba \
  --bios /path/to/gba_bios.bin \
  --frames 180 \
  --output /tmp/gbajs2-frame.bgr555
```

The runner verifies the official BIOS size through the core's normal BIOS
loader. Keep BIOS and ROM files outside this repository; the test suites have
their own licenses and should be obtained from their maintainers.

To make a menu-driven test repeatable, pass a JSON schedule with zero-based
frame numbers. Each entry replaces the currently held button set. Inputs are
fed through a virtual standard-layout Gamepad API and the emulator's normal
polling path, so tests can verify both `KEYINPUT` reads and default controller
mapping:

```json
[
  { "frame": 0, "buttons": ["DOWN", "START"] },
  { "frame": 45, "buttons": [] }
]
```

```sh
node scripts/headless-runner.js \
  --rom /path/to/menu-test.gba \
  --frames 180 \
  --inputs /path/to/inputs.json \
  --output /tmp/gbajs2-frame.bgr555
```

For a long menu or battle setup, capture an internal headless checkpoint and
resume it without replaying the boot sequence:

```sh
node scripts/headless-runner.js \
  --rom /path/to/test.gba \
  --frames 6200 \
  --inputs /path/to/inputs.json \
  --output /tmp/gbajs2-setup.bgr555 \
  --state-output /tmp/gbajs2-setup.checkpoint

node scripts/headless-runner.js \
  --rom /path/to/test.gba \
  --frames 180 \
  --inputs /path/to/next-inputs.json \
  --state-input /tmp/gbajs2-setup.checkpoint \
  --output /tmp/gbajs2-next.bgr555
```

The resumed frame count and input schedule start at the checkpoint. Checkpoints
are internal test artifacts, tied to the exact ROM contents and Node.js version;
they are not browser save-state files.

## Compare results

Run the same ROM, BIOS mode, frame count, and input schedule in each emulator.
Compare the output files byte-for-byte or compare their SHA-256 hashes:

```sh
shasum -a 256 /tmp/gbajs2-frame.bgr555 /tmp/reference-frame.bgr555
```

For repeatable runs, create a JSON manifest alongside the ROMs. The matrix
runner captures each case as a raw frame, checks an optional ROM checksum
before execution, and compares an optional expected frame hash recorded from a
named mGBA build and BIOS mode:

```json
{
  "tests": [
    {
      "id": "ppu-shades-hle",
      "rom": "roms/shades.gba",
      "frames": 180,
      "romSha256": "<64-character ROM SHA-256>",
      "expectedFramebufferSha256": "<64-character mGBA frame SHA-256>",
      "reference": "mGBA 0.10.5, HLE BIOS"
    }
  ]
}
```

Run `npm run accuracy -- --manifest /path/to/manifest.json`. The runner writes
`report.json` and one 76,800-byte `.bgr555` capture per test into
`accuracy-output` beside the manifest, or into a directory supplied with
`--output-dir`. Tests without a reference hash are reported as `captured`, not
as passes. A hash mismatch or runtime error makes the command exit nonzero.
Manifest entries can also provide `inputs` using the headless runner's frame
and button schedule, plus optional `bios` and `saveInput` paths.

The public [GBA accuracy test framework](https://github.com/cadfan/gba-accuracy-tests)
provides test-ROM manifests, per-emulator runners, reference hashes, and image
diffs. The official [mGBA test suite](https://github.com/mgba-emu/suite) and
[jsmolka's GBA tests](https://github.com/jsmolka/gba-tests) add targeted CPU,
memory, timing, DMA, BIOS, save, and video coverage. These outputs are useful
cross-checks; consensus hashes remain empirical agreement rather than hardware
truth. Test ROMs and BIOS images should remain outside this repository.

## Validated baseline

On 2026-11-28, gbajs2 passed all 13 ROMs from `jsmolka/gba-tests` at 600
frames each using the software renderer and bundled HLE BIOS. The source ROM
set was pinned to commit
`a7113b67e63f83a9b321696ddd7042ccfad6c881`; canonical pass frames came from
`cadfan/gba-accuracy-tests` commit
`768f13816b2c138a84e0a661759b2713efde1efc` (`verified.json`). The test groups
were ARM, Thumb, BIOS, memory, NES, unsafe access, Flash 64/128 KiB, SRAM,
no-save, and three PPU cases. All 13 frame hashes matched the externally
verified pass hashes.

This is a reproducible smoke baseline for those test ROMs, not a claim that
every frame matches mGBA or real hardware. The reference data records known
mGBA failures for some CPU and Flash subtests. The ROMs and captures used for
this run stayed outside the repository.

## Scope

This runner deliberately exercises the software-renderer path. It checks the
full core-to-framebuffer path, but does not validate browser workers, audio,
RTC wall-clock behavior, analog tilt, rumble, or real controller devices.
Commercial-game compatibility still needs a separate legal ROM matrix and
playthrough checks for save chips, audio, timing, and cartridge peripherals.

## HALT and STOP coverage

HALT continues advancing device deadlines until an enabled interrupt wakes
the CPU. STOP now suspends frame stepping and audio output; the run loop still
polls host input so a configured keypad interrupt can wake the emulator. The
wake requires the selected key condition in `KEYCNT` and the keypad bit in
`IE`; `IME` controls IRQ dispatch, not whether STOP can wake. STOP state is
included in emulator save states. This does not add host devices for Game Pak
or general-purpose serial wake signals.

RCNT general-purpose mode now models its four pin directions, pulled-high
disconnected inputs, host-driven input levels, and SI falling-edge IRQ. Those
pin levels survive save states. A real cable or peer device still needs a host
transport to drive them.

These behaviors follow the [GBATEK keypad and RCNT register notes](https://mgba-emu.github.io/gbatek/#4000130h--keyinput--key-status-r) and its [HALTCNT low-power notes](https://mgba-emu.github.io/gbatek/#4000301h--haltcnt--byte--undocumented--low-power-mode-control-w).
