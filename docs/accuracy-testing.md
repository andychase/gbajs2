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
runner captures each case as a raw frame and checks an optional ROM checksum
before execution. `expectedFramebufferSha256` is the canonical passing image
and determines pass/fail. `referenceFramebufferSha256` records another
emulator's output for informational agreement; a difference from that output
does not fail the test, because a reference emulator can also fail a test ROM.

```json
{
  "tests": [
    {
      "id": "ppu-shades-hle",
      "rom": "roms/shades.gba",
      "frames": 180,
      "romSha256": "<64-character ROM SHA-256>",
      "expectedFramebufferSha256": "<64-character canonical pass-frame SHA-256>",
      "referenceFramebufferSha256": "<64-character raw mGBA frame SHA-256>",
      "reference": "mGBA 0.10.5, HLE BIOS"
    }
  ]
}
```

Run `npm run accuracy -- --manifest /path/to/manifest.json`. The runner writes
`report.json` and one 76,800-byte `.bgr555` capture per test into
`accuracy-output` beside the manifest, or into a directory supplied with
`--output-dir`. Tests without a reference hash are reported as `captured`, not
as passes. The report includes per-test reference agreement and aggregate
match/difference counts. A canonical pass-hash mismatch or runtime error makes
the command exit nonzero. Manifest entries can also provide `inputs` using the
headless runner's frame and button schedule, plus optional `bios` and
`saveInput` paths.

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

The unsafe-access result needs one reference-data caveat. Its canonical HLE
pass hash is `59ce42abae9825c2d2579c5cd838e47d88be917e37ea36ff162d46fc5d0991e3`
(the test's “All tests passed” screen). The upstream `verified.json` records
that as the pass image, while the raw `references.json` used by its comparison
runner omits that hash and lists mGBA's known test-002 failure image instead.
Consequently that runner reports this passing gbajs2 output as a mismatch.
The in-repo accuracy runner was rerun against the canonical pass hashes on
2026-11-29: 13 passed, 0 mismatched, 0 errors. Do not interpret the raw
reference runner's unsafe row as an emulator regression or as evidence of mGBA
parity; refresh its reference data before using its aggregate status.

On 2026-11-29, two additional CPU instruction suites also matched their
externally verified HLE reference frames. [FuzzARM](https://github.com/DenSinH/FuzzARM)
(source commit `a675329cd57da48e3e406216ba2d79dd7e09ee20`) passed ARM and
Thumb against mGBA gold references and mixed ARM/Thumb against a
NanoBoyAdvance gold reference: 3/3. [ARMWrestler](https://github.com/destoer/armwrestler-gba-fixed)
(source commit `802e55ad61b421f4bbbc6f74f96aa4e5df4d630f`) passed its ARM and
Thumb ALU, load/store, and block-transfer groups against CableClub gold
references: 6/6.
The FuzzARM tests completed at 2,009 frames; the ARMWrestler groups completed
between 144 and 244 frames. ROM files and captures stayed outside this
repository. These results add instruction coverage, but remain emulator
agreement rather than hardware verification.

The 13-ROM matrix above is a reproducible smoke baseline, not a claim that
every frame matches mGBA or real hardware. The reference data records known
mGBA failures for some CPU and Flash subtests. The ROMs and captures used for
these runs stayed outside the repository.

On 2026-11-29, the current working tree was checked again against the same
13 canonical pass hashes: 13 passed, with no mismatches or runtime errors. A
separate five-ROM comparison against raw mGBA 0.10 HLE captures matched SRAM
but differed on ARM, Thumb, Flash 64 KiB, and Flash 128 KiB. Those four current
outputs matched the corresponding independently verified pass hashes in the
canonical matrix. Keep the raw mGBA captures and canonical pass frames labeled
separately; raw agreement alone is not a pass criterion when a reference
emulator produces a known failing test image.

## Scope

This runner deliberately exercises the software-renderer path. It checks the
full core-to-framebuffer path, but does not validate browser workers, audio,
RTC wall-clock behavior, analog tilt, rumble, or real controller devices.
Commercial-game compatibility still needs a separate legal ROM matrix and
playthrough checks for save chips, audio, timing, and cartridge peripherals.

gbajs2 can exchange GBA multiplayer-mode, normal 8/32-bit SIO, and UART data
between tabs with the same browser origin. Multiplayer mode accepts two to four
instances; normal serial mode is a point-to-point pair whose internal-clock
instance drives the transfer. Normal SIO exposes a matching external-clock
peer's ready signal through the SI status bit; the slave's baud selection is
ignored while it uses the master's external clock. UART mode is also a
point-to-point pair and requires matching baud, data-bit, and parity settings.
UART CTS pauses the sender when the receiver cannot accept another byte. All
paths validate full ROM fingerprints and player IDs, but remain experimental
and have unit-level transport coverage only; they have not been validated with
physical hardware.
Cross-device networking and the Wireless Adapter are unsupported. mGBA lists
link cable support as partial and has a dedicated lockstep implementation, so
broader link coverage remains a compatibility gap
([mGBA feature status](https://mgba.io/faq.html),
[lockstep driver](https://github.com/mgba-emu/mgba/blob/master/src/gba/sio/lockstep.c)).
UART mode now models its SIOCNT flags, 7/8-bit data, four-byte transmit and
receive FIFOs, CTS gating, baud-based transmit deadlines, receive errors, IRQ
conditions, and save-state data, following the UART register definitions in
the [AGB Programming Manual](https://mutantstargoat.com/~nuclear/tmp/gba_prog_manual.pdf).
`setUARTOutputHandler`, `setUARTCTS`, and `receiveUARTByte` provide byte-level
hooks used by the local-tab transport and available to a future hardware
adapter. UART register behavior and the local transport have focused unit
coverage; they have not been validated against hardware. mGBA's SIO transfer
timing helper has no UART case. Cartridge DRQ remains unsupported;
mGBA's DMA source also labels DRQ as unimplemented
([mGBA SIO](https://github.com/mgba-emu/mgba/blob/master/src/gba/sio.c),
[mGBA DMA](https://github.com/mgba-emu/mgba/blob/master/src/gba/dma.c)).

## HALT and STOP coverage

HALT continues advancing device deadlines until an enabled interrupt wakes
the CPU. STOP now suspends frame stepping and audio output; the run loop still
polls host input so a configured keypad interrupt can wake the emulator. The
wake requires the selected key condition in `KEYCNT` and the keypad bit in
`IE`; `IME` controls IRQ dispatch, not whether STOP can wake. STOP state is
included in emulator save states. BIOS `SWI 0x03` and `HALTCNT` STOP writes
enter that state path. BIOS `SWI 0x27` (CustomHalt) now writes the low byte of
`r2` through HALTCNT, so its `00h` HALT and `80h` STOP values reuse those same
paths. This does not add host devices for Game Pak or general-purpose serial
wake signals.

RCNT general-purpose mode now models its four pin directions, pulled-high
disconnected inputs, host-driven input levels, and SI falling-edge IRQ. Those
pin levels survive save states. A real cable or peer device still needs a host
transport to drive them.

DMA3 special timing now follows the GBA video-capture scanline trigger: it
repeats from VCOUNT 2 through 161 and clears the enable bit after the final
transfer. Transfers use the existing DMA bus-width and wait-state model; a
physical camera or other external capture source is not emulated. This follows
the [GBATEK video-capture description](https://mgba-emu.github.io/gbatek/#video-capture-mode-dma3-only)
and mGBA's [display-start DMA trigger](https://github.com/mgba-emu/mgba/blob/master/src/gba/video.c).

Virtual tilt input maps the left stick to typical Yoshi-type cartridge values:
X spans `0x2AF`–`0x477` around `0x392`, and Y spans `0x2C3`–`0x480` around
`0x3A0`. Real sensor readings vary by cartridge and orientation; verify with a
physical-device trace before treating these calibration endpoints as universal.
The ranges are based on [GBATEK's tilt sensor measurements](https://fabiensanglard.net/another_world_polygons_GBA/gbatech.html#gba-cart-tilt-sensor).

These behaviors follow the [GBATEK keypad and RCNT register notes](https://mgba-emu.github.io/gbatek/#4000130h--keyinput--key-status-r) and its [HALTCNT low-power notes](https://mgba-emu.github.io/gbatek/#4000301h--haltcnt--byte--undocumented--low-power-mode-control-w).
CustomHalt is described in [GBATEK's BIOS halt functions](https://mgba-emu.github.io/gbatek/#bios-halt-functions).

## Cartridge save and peripheral state in save states

Save states retain SRAM, Flash, and EEPROM bytes, along with EEPROM geometry
and in-progress serial transfer state. Flash bank selection, command progress,
and the remaining sector-erase polling window are restored against the saved
CPU cycle count. Restoring a state marks the battery data for persistence so
the browser's `.sav` data follows the restored game state. Older state files
without a cartridge-save snapshot remain loadable and leave the current battery
data unchanged.

Save states also retain GPIO register latches and active RTC serial transfers,
including the latched clock bytes. They also retain WarioWare gyro sampling,
Boktai light-sensor pulse progress and configured light level, and the sampled
values and arm state for tilt cartridges. A restored state recreates a lazily
initialized GPIO device for the loaded ROM. Physical rumble actuator state is
not replayed during restore; subsequent game writes drive it normally.

This follows mGBA's GBA state path, which includes RTC/GPIO state and calls its
savedata serializer alongside CPU, memory, and timing state: [mGBA GBA state
serializer](https://github.com/mgba-emu/mgba/blob/master/src/gba/serialize.c),
[savedata state handling](https://github.com/mgba-emu/mgba/blob/master/src/gba/savedata.c),
[serialized state layout](https://github.com/mgba-emu/mgba/blob/master/include/mgba/internal/gba/serialize.h).
The headless accuracy runner still does not measure wall-clock RTC behavior or
real controller hardware.
