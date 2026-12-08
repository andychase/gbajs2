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
optional save input loads cartridge `.sav` bytes before execution; the
optional save output captures the battery data produced during the run,
including the mGBA RTC footer for RTC-enabled cartridges.
The browser player and headless runner default to emibios 0.2.2; its binary and
license details are in [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).
Pass `--bios` only when you want to use a different 16 KiB BIOS. Synthetic test
cartridges without a valid GBA startup header can use `--direct-boot` to skip
the BIOS startup sequence:

```sh
node scripts/headless-runner.js \
  --rom /path/to/test.gba \
  --frames 180 \
  --direct-boot \
  --output /tmp/gbajs2-frame.bgr555
```

To check behavior with an official BIOS, provide a user-supplied 16 KiB dump:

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
headless runner's frame and button schedule, plus optional `bios`, `saveInput`,
and `directBoot` settings. Use `directBoot: true` only for synthetic test
cartridges that have no BIOS-valid startup header. Audio can be captured with `captureAudio: true`, or checked
against a golden hash with `expectedAudioSha256`. The runner writes stereo,
signed 16-bit little-endian PCM to `<id>.s16le` and reports its SHA-256, sample
count, and SOUNDBIAS sample-rate changes. PCM is taken from the emulator's
internal mixer after SOUNDBIAS offset and 10-bit output clipping, but before
browser resampling and output. Each capture is limited to 256 MiB. A hash
comparison is meaningful only when the sample timeline and
quantization match; browser audio-device recordings are a different signal path.
`expectedAudioSampleRates` can pin the ordered sequence of internal sample rates
(including the initial rate) and makes the matrix fail if a ROM's SOUNDBIAS
changes are missing or out of order. Supported GBA rates are 32,768, 65,536,
131,072, and 262,144 Hz. For example:

```json
{
  "tests": [
    {
      "id": "soundbias-modes",
      "rom": "roms/soundbias-test.gba",
      "frames": 2,
      "expectedAudioSampleRates": [32768, 65536, 131072, 262144]
    }
  ]
}
```

`referenceAudioSha256` records an independent emulator or hardware capture for
informational PCM agreement. It is reported separately from
`expectedAudioSha256`: a reference difference is diagnostic and does not fail
the matrix, since reference emulators can also fail test ROMs. Only compare
hashes made from the same frame range, sample timeline, channel layout, and
quantization. For an external reference, include the emulator version and
capture path in the manifest's `reference` description.

The headless-runner tests also pin a four-frame synthetic channel-1 tone at the
core-to-PCM boundary. Its PCM hash is a deterministic regression baseline, not
an mGBA or hardware reference, and it does not cover browser resampling or
device output.

Direct Sound FIFO regressions cover partial-word writes, overrun, and reset
behavior. Reset drops queued words while allowing the active playback word to
finish, following the hardware-backed behavior documented in
[mGBA's FIFO implementation](https://github.com/mgba-emu/mgba/commit/5c58186f03fb053038ee804b44051f21623ec62c).

For a broader audio-path exercise, the [Cajun Panda GBA Audio Test ROM](https://github.com/cajunpanda/gba-audio-test)
cycles through stereo routing, frequency sweeps, PSG channels, SOUNDBIAS modes,
DirectSound FIFO/DMA, and silence. Its MIT-licensed source can be built outside
this repository with `arm-none-eabi-gcc`, `make`, and Python 3:

```sh
git clone https://github.com/cajunpanda/gba-audio-test /tmp/gba-audio-test
make -C /tmp/gba-audio-test
mkdir -p /tmp/gbajs2-audio-test
cat > /tmp/gbajs2-audio-test/manifest.json <<'JSON'
{
  "tests": [
    {
      "id": "cajunpanda-audio-suite",
      "rom": "/tmp/gba-audio-test/gba-audio-test.gba",
      "frames": 5000,
      "captureAudio": true
    }
  ]
}
JSON
npm run accuracy -- --manifest /tmp/gbajs2-audio-test/manifest.json \
  --output-dir /tmp/gbajs2-audio-test/capture
```

This long capture is diagnostic evidence, not a golden-hash pass: compare the
same ROM and frame count in another emulator or inspect the reported PCM and
sample-rate transitions. The test ROM source notes that its embedded Nintendo
boot logo is not covered by its MIT license, so keep the built ROM outside this
repository.

The public [GBA accuracy test framework](https://github.com/cadfan/gba-accuracy-tests)
provides test-ROM manifests, per-emulator runners, reference hashes, and image
diffs. The official [mGBA test suite](https://github.com/mgba-emu/suite) and
[jsmolka's GBA tests](https://github.com/jsmolka/gba-tests) add targeted CPU,
memory, timing, DMA, BIOS, save, and video coverage. These outputs are useful
cross-checks; consensus hashes remain empirical agreement rather than hardware
truth. Test ROMs and BIOS images should remain outside this repository.

## Validated baseline

The checked-in [jsmolka manifest](../accuracy/jsmolka.json) pins 13 ROMs from
`jsmolka/gba-tests` commit `a7113b67e63f83a9b321696ddd7042ccfad6c881`, with
canonical pass frames and reviewed mGBA HLE reference hashes from
`cadfan/gba-accuracy-tests` commit
`768f13816b2c138a84e0a661759b2713efde1efc`. It covers ARM, Thumb, BIOS,
memory, NES, unsafe access, Flash 64/128 KiB, SRAM, no-save, and three PPU
cases. Each case runs for 600 frames; ROM SHA-256 is checked before loading.

To replay it, check out the exact framework revision used for these references
and download its licensed ROMs. From the gbajs2 repository root:

```sh
git clone https://github.com/cadfan/gba-accuracy-tests /tmp/gba-accuracy-tests
git -C /tmp/gba-accuracy-tests checkout 768f13816b2c138a84e0a661759b2713efde1efc
python3 /tmp/gba-accuracy-tests/scripts/download_roms.py --suite jsmolka
mkdir -p accuracy/roms
cp -R /tmp/gba-accuracy-tests/roms/jsmolka accuracy/roms/
```

The runner checks each downloaded ROM's SHA-256 before execution, and the ROM
directory is ignored by Git. Run:

```sh
npm run accuracy -- --manifest accuracy/jsmolka.json \
  --output-dir /tmp/gbajs2-jsmolka-output
```

On 2026-11-29, all 13 gbajs2 framebuffer hashes matched their canonical
passing screens. The reviewed mGBA HLE references match 8/13; the five
differences are known failing mGBA test screens: ARM test 522, Thumb test 230,
unsafe test 002, and the Flash 64/128 KiB cases. The upstream verifier labels
these as mGBA failures, so reference agreement is informational and does not
override the canonical passing hashes. The raw `references.json` also omits
the canonical unsafe pass hash, which is why the upstream comparison runner
can report that passing gbajs2 case as a mismatch.

On 2026-11-29, two additional CPU instruction suites also matched their
externally verified HLE reference frames. [FuzzARM](https://github.com/DenSinH/FuzzARM)
(source commit `a675329cd57da48e3e406216ba2d79dd7e09ee20`) passed ARM and
Thumb against mGBA gold references and mixed ARM/Thumb against a
NanoBoyAdvance gold reference: 3/3. [ARMWrestler](https://github.com/destoer/armwrestler-gba-fixed)
(source commit `802e55ad61b421f4bbbc6f74f96aa4e5df4d630f`) passed its ARM and
Thumb ALU, load/store, and block-transfer groups against CableClub gold
references: 6/6.
The checked-in [CPU instruction manifest](../accuracy/cpu-instructions.json)
keeps these nine cases repeatable. FuzzARM is captured at 2,009 frames;
ARMWrestler captures at 500 frames after each selected test has completed.
Its menu schedule explicitly releases DOWN between taps. To stage the ROMs,
use the pinned accuracy-framework clone from the preceding instructions:

```sh
python3 /tmp/gba-accuracy-tests/scripts/download_roms.py --suite fuzzarm
python3 /tmp/gba-accuracy-tests/scripts/download_roms.py --suite armwrestler
mkdir -p accuracy/roms/fuzzarm accuracy/roms/armwrestler
cp -R /tmp/gba-accuracy-tests/roms/fuzzarm/. accuracy/roms/fuzzarm/
cp -R /tmp/gba-accuracy-tests/roms/armwrestler/. accuracy/roms/armwrestler/
npm run accuracy -- --manifest accuracy/cpu-instructions.json \
  --output-dir /tmp/gbajs2-cpu-accuracy-output
```

ROM files and captures stay outside version control. These results add
instruction coverage, but remain emulator agreement rather than hardware
verification.

After staging the three ROM directories above, run the combined
[22-case compatibility matrix](../accuracy/compatibility-smoke.json) with:

```sh
npm run accuracy:smoke
```

The Node 22 CI job stages the same three suites from the pinned
`cadfan/gba-accuracy-tests` commit `768f13816b2c138a84e0a661759b2713efde1efc`
before running this command. Test ROMs remain outside version control, and the
matrix runner verifies each file's SHA-256 against its manifest.

The command checks CPU instruction, BIOS, memory, save-chip, and PPU cases in
one report. It does not cover commercial-game playthroughs, browser audio
devices, or physical controller and sensor hardware.

On 2026-12-03, both checked-in manifests were replayed independently: all 13
jsmolka cases matched their canonical passing screens, with the same 8/13 mGBA
HLE agreements and five documented upstream differences; all 9 FuzzARM and
ARMWrestler CPU cases matched their pinned reference frames. The combined
22-case compatibility smoke also completed with zero mismatches or runtime
errors and agreed with the reviewed mGBA HLE references in 17/22 cases. The
five differences are the documented mGBA test failures above (ARM, Thumb,
unsafe access, and Flash 64/128 KiB). This confirms the current headless core
after the recent DMA and save-state changes; it does not verify browser workers,
audio output, or hardware.

This is a reproducible software-renderer smoke baseline, not a claim that
every frame matches mGBA or real hardware. ROMs and captures used for the
2026-11-29 matrix run stayed outside the repository.

## Scope

This runner deliberately exercises the software-renderer path. It checks the
full core-to-framebuffer path and can capture the internal audio mixer, but does
not validate browser workers, WebAudio resampling/output, RTC wall-clock
behavior, analog tilt, rumble, or real controller devices. Commercial-game
compatibility still needs a separate legal ROM matrix and playthrough checks
for save chips, audio, timing, and cartridge peripherals.

### Local browser run smoke (2026-12-03)

Served the current worktree locally, loaded the included FuzzARM
`ARM_Any.gba` test ROM through the game picker, and confirmed that the main
screen reached its active-game controls at 59.7 FPS (the UI's rolling
near-60-frame average). Opening **调试器** connected successfully; the live CPU
readout showed ARM opcode `0xEAFFFFFE` at `0x080000F0` as `B 0x80000F0`. This
checks browser startup, ROM loading, rendering, and the debugger handshake for
one synthetic test ROM. It is not a commercial-game playthrough or a long-run
audio, controller, or hardware test.

The same browser session also exercised state slot 1 for that ROM: it started
empty, accepted a save, displayed the saved timestamp, then restored the slot
and reported success. This is one browser save/restore cycle, not a long-term
battery-save or storage-quota test.

A follow-up browser run checked the in-page confirmation flow at 59.8 FPS with
no console errors. Canceling an overwrite preserved the saved slot and its
timestamp; confirming deletion removed the selected slot and the status returned
to empty. The test-only slot was cleared and the temporary tab was closed.

The bundled HLE BIOS treats sound-driver and music-player SWIs `0x1A`–`0x1C`,
`0x20`–`0x24`, and `0x26` (HardReset) as quiet no-ops, matching mGBA's HLE
`NopCall` (`BX LR`) stubs. `SWI 0x2A` is implemented: it returns 36 callable
no-op entries, as mGBA's HLE BIOS does. Unknown SWIs still warn once per
opcode per reset. These no-op services remain a limitation relative to the
original BIOS and can affect games that rely on its built-in sound driver; a
user-supplied 16 KiB BIOS forwards them to the real BIOS instead. The HLE
service mappings and jump-list routine are visible in
[mGBA's HLE BIOS source](https://github.com/mgba-emu/mgba/blob/master/src/gba/hle-bios.s#L1201-L1262)
and [jump-list implementation](https://github.com/mgba-emu/mgba/blob/master/src/gba/hle-bios.s#L1485-L1518).
BIOS-specific audio still needs testing with a full BIOS.
The call names and roles are listed in the
[GBA BIOS reference](https://github.com/gbadev-org/gbadoc/blob/main/content/bios.md),
and `SoundDriverInit`'s work-area setup is documented in the independent
[hardware-checked BIOS behavior notes](https://github.com/retrointernals/gba-bios-reference/blob/main/docs/swi_1a_sounddriverinit.md).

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
JoyBus mode now processes host-driven reset, poll, receive, and transmit
commands through `sio.sendJoyBusCommand()`, including its response bytes,
status flags, and enabled SIO interrupts. The command handler has unit coverage;
there is not yet a Dolphin network bridge or hardware validation.
On 2026-11-29, the 90 cases in the available mGBA SIO register-read table were
replayed through gbajs2's I/O and SIO handlers using the table's register write
and read sequence. 88 matched. The two differences are the JoyBus transmit
words: the table expects zero after writing `0xFFFF`, while current mGBA routes
those writes to the backing I/O registers and reads their values back. gbajs2
keeps that JoyBus transmit readback behavior; this is a discrepancy between
the older test table and current mGBA source, not hardware validation. See the
[mGBA I/O handlers](https://github.com/mgba-emu/mgba/blob/master/src/gba/io.c)
and [JoyBus register handling](https://github.com/mgba-emu/mgba/blob/master/src/gba/sio.c).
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

DMA source and destination register writes now use channel-specific address
masks. A DMA read below EWRAM reuses that channel's retained bus latch instead
of fetching from BIOS space. This prevents DMA0 addresses in the cartridge range
from being treated as ordinary ROM reads after the channel's narrower address
mask takes effect. The masks and latch handling follow mGBA's
[DMA implementation](https://github.com/mgba-emu/mgba/blob/master/src/gba/dma.c).
Focused tests cover the masks, latch reuse, and DMA3 cartridge open-bus reads;
they are software regressions, not a hardware trace. An available suite-mirror
ROM did not match its published checksum, so its screen output was treated only
as a diagnostic lead and is not included in the validated baseline above.
On 2026-11-29, the local mirror hashed to
`c8f9846058af9472c321000900ceb57e14fb42ca05d77b17eb7cbe8736c85512`, while its
manifest specifies
`2748b498310e77a4ec7f0c89459fa9d61986284977fa801d18f0564c83b7ebb6`. Driving
the mirror with the manifest's SIO menu inputs produced a “Memory IO tests”
screen and framebuffer hash
`f3aaed5fc19bcd235f8485da796f1410da0b4e559b61b19b8f34c6cde807d1c4`, rather
than the independently verified SIO-read result. This confirms the mirror is
not a usable copy of that published test binary; no emulator behavior is based
on this capture.

Virtual tilt input maps the left stick to typical Yoshi-type cartridge values:
X spans `0x2AF`–`0x477` around `0x392`, and Y spans `0x2C3`–`0x480` around
`0x3A0`. Real sensor readings vary by cartridge and orientation; verify with a
physical-device trace before treating these calibration endpoints as universal.
The ranges are based on [GBATEK's tilt sensor measurements](https://fabiensanglard.net/another_world_polygons_GBA/gbatech.html#gba-cart-tilt-sensor).

Boktai's 0–100% sunlight slider interpolates between the eleven virtual levels
used by mGBA's frontend. The pulse thresholds at the 0%, 10%, …, 100% stops are
233, 228, 222, 215, 206, 191, 171, 149, 124, 94, and 50. This follows mGBA's
`GBA_LUX_LEVELS` table and its `0x16 + level` luminance reading; it aligns with
that frontend's virtual sensor, not a physical sensor trace. See mGBA's
[GPIO sensor model](https://github.com/mgba-emu/mgba/blob/master/src/gba/cart/gpio.c)
and [libretro sensor levels](https://github.com/mgba-emu/mgba/blob/master/src/platform/libretro/libretro.c).

The optional single-player BattleChip Gate, Progress Gate, and Beast Link Gate
use Multi16 transfers. The gate responds with its model ID, protocol data, and
the user-selected 16-bit chip ID. US Beast Link Gate uses `0xFF00`, while the
other Beast Link Gate variant uses `0xFFC4`. Local link peers take precedence;
the gate only answers when no peer completed the transfer. Unit tests exercise
the response sequence, model IDs while waiting for synchronization, resync
commands, state restore, and peer priority against the documented mGBA
protocol. No licensed Battle Network ROM is staged here, so the
game's title-screen detection and in-battle chip insertion still need a
commercial-game playthrough. References: [mGBA's BattleChip Gate driver](https://github.com/mgba-emu/mgba/blob/master/src/gba/extra/battlechip.c),
[mGBA's peripheral support notes](https://mgba.io/2020/01/21/mgba-0.8.0/).

These behaviors follow the [GBATEK keypad and RCNT register notes](https://mgba-emu.github.io/gbatek/#4000130h--keyinput--key-status-r) and its [HALTCNT low-power notes](https://mgba-emu.github.io/gbatek/#4000301h--haltcnt--byte--undocumented--low-power-mode-control-w).
CustomHalt is described in [GBATEK's BIOS halt functions](https://mgba-emu.github.io/gbatek/#bios-halt-functions).

## Cartridge save and peripheral state in save states

Cartridge save detection uses ROM library markers, then applies exact product
code overrides for known retail titles whose marker is missing or conflicts
with the cartridge database. The current override set follows mGBA's known
SRAM, EEPROM, Flash, and no-save assignments; F-prefixed Classic NES Series
codes default to EEPROM when no exact override is listed. These mappings improve
chip selection and exported `.sav` size, but they remain database agreement,
not a substitute for testing each game or save chip on hardware. See mGBA's
[cartridge override table](https://github.com/mgba-emu/mgba/blob/master/src/gba/overrides.c).

Cartridges without a marker or product-code override stay in auto-detect mode.
An access to the SRAM window selects SRAM, a byte write at the exact address
`0x0E005555` selects 64 KiB Flash, and writes in the EEPROM window select
EEPROM. e-Reader serial writes are handled before EEPROM detection. Existing
`.sav` files can select a type before gameplay when their size is recognized:
512 B or 8 KiB for EEPROM, 32 KiB for SRAM, 64 KiB for Flash512, and 128 KiB
for Flash1M. Unsupported sizes are retained for recovery and reported as a
restore failure rather than being applied as truncated or undersized data.
This follows mGBA's [SRAM and Flash bus handling](https://github.com/mgba-emu/mgba/blob/master/src/gba/memory.c#L683-L706),
[Flash detection](https://github.com/mgba-emu/mgba/blob/master/src/gba/memory.c#L1014-L1044),
and [e-Reader-before-EEPROM ordering](https://github.com/mgba-emu/mgba/blob/master/src/gba/memory.c#L941-L950).

Save states retain SRAM, Flash, and EEPROM bytes, along with EEPROM geometry
and in-progress serial transfer state. EEPROM writes report busy-low until
115,000 cycles after the most recent data bit, and save states restore the
remaining interval. This follows mGBA's current EEPROM settle estimate, which
its source marks as needing real-chip testing. Flash bank selection, command
progress, and the remaining sector-erase polling window are restored against
the saved CPU cycle count. Restoring a state marks the battery data for
persistence so the browser's `.sav` data follows the restored game state.
Older state files without a cartridge-save snapshot remain loadable and leave
the current battery data unchanged.

Save states also retain GPIO pin levels, direction, and the CPU's separate
output latch. A later direction change reapplies the saved output bits, matching
mGBA's GPIO register path. Active RTC serial transfers retain their latched
clock bytes. States also retain WarioWare gyro sampling,
Boktai light-sensor pulse progress and configured light level, and the sampled
values and arm state for tilt cartridges. A restored state recreates a lazily
initialized GPIO device for the loaded ROM. Physical rumble actuator state is
not replayed during restore; subsequent game writes drive it normally.

The output-latch and direction behavior follows mGBA's
[GPIO register handler](https://github.com/mgba-emu/mgba/blob/master/src/gba/cart/gpio.c).

RTC protocol regressions cover rising-edge input, falling-edge output, repeated
GPIO writes at an unchanged clock level, data-window wraparound until chip
select falls, and SIO changes that race a rising edge. A racing command bit
keeps its low-phase sample; a racing command-data bit is read as zero, matching
[mGBA's RTC GPIO implementation](https://github.com/mgba-emu/mgba/blob/master/src/gba/cart/gpio.c).

RTC battery-save import and export use mGBA's 16-byte footer (`time[7]`,
control, and little-endian 64-bit `lastLatch`) after the raw save data. The
emulator restores the saved clock offset and limits automatic RTC persistence
to once per minute. Regression coverage includes the footer layout, resumed
clock progression, 512-byte EEPROM saves, malformed-footer handling, and
unchanged save sizes for games without an RTC. The format and offset behavior
follow [mGBA's savedata definition](https://github.com/mgba-emu/mgba/blob/master/include/mgba/internal/gba/savedata.h)
and [RTC savedata handling](https://github.com/mgba-emu/mgba/blob/master/src/gba/savedata.c).

This follows mGBA's GBA state path, which includes RTC/GPIO state and calls its
savedata serializer alongside CPU, memory, and timing state: [mGBA GBA state
serializer](https://github.com/mgba-emu/mgba/blob/master/src/gba/serialize.c),
[savedata state handling](https://github.com/mgba-emu/mgba/blob/master/src/gba/savedata.c),
[serialized state layout](https://github.com/mgba-emu/mgba/blob/master/include/mgba/internal/gba/serialize.h).
The headless accuracy runner still does not measure wall-clock RTC behavior or
real controller hardware.
