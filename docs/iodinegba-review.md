# IodineGBA implementation notes

This is an architecture and product review of the upstream
[IodineGBA repository](https://github.com/taisel/IodineGBA). It records design
ideas for gbajs2; it does not copy IodineGBA source code.

## What is useful

### Keep emulator core and browser UI as separate layers

IodineGBA separates its emulator modules from browser glue for input, graphics,
ROM loading, audio, and saves. Its save glue attaches import/export callbacks
instead of making the core know about browser storage. This is a good boundary
for gbajs2 to preserve as input, save slots, and debugger features grow:
browser-facing code should adapt the existing core, not spread DOM and storage
logic into CPU or cartridge code.

References: [IodineGBA entry point](https://github.com/taisel/IodineGBA/blob/master/index.html),
[save glue](https://github.com/taisel/IodineGBA/blob/master/user_scripts/SavesGlueCode.js).

### Make expensive execution paths optional and keep a fallback

IodineGBA exposes CPU and graphics off-thread settings and checks for
`SharedArrayBuffer` and `Atomics` before enabling that path. Its graphics glue
uses shared buffers and atomics to coordinate frames. The idea worth keeping is
capability detection and a fallback. The shared-memory implementation itself
should only be considered after benchmarks: browsers require cross-origin
isolation for `SharedArrayBuffer`, which also affects how the site can load
cross-origin resources.

References: [IodineGBA worker graphics](https://github.com/taisel/IodineGBA/blob/master/user_scripts/WorkerGfxGlueCode.js),
[feature checks and settings](https://github.com/taisel/IodineGBA/blob/master/user_scripts/GUIGlueCode.js),
[MDN cross-origin isolation requirements](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Cross-Origin-Embedder-Policy).

gbajs2 already follows the safer first step: it runs rendering in a worker,
transfers the frame buffer back for reuse, sends sparse VRAM changes, and falls
back to software rendering if the worker fails. Keep this path and benchmark it
against software rendering before changing its memory-sharing model.

### Separate game controls from emulator actions

IodineGBA has distinct configurable keyboard bindings for GBA buttons and
emulator actions such as volume, speed, fullscreen, pause, and restart. Its
settings also expose speed and scaling controls. gbajs2 can adopt that
separation for keyboard shortcuts and future controller shortcuts while keeping
the current GBA gamepad mapping independent.

Reference: [IodineGBA keyboard bindings](https://github.com/taisel/IodineGBA/blob/master/user_scripts/JoyPadGlueCode.js).

### Make save files easy to inspect and move

IodineGBA's save glue connects storage through separate import/export
callbacks, and its page offers save import plus a packaged export containing
multiple saved entries. Those are useful portability patterns. gbajs2 now
routes battery-save reads and writes through a browser storage adapter, lists
saved games with their sizes, exports or removes each game's raw `.sav`, and
keeps this manager separate from save-state slots. Legacy core storage remains
available for existing embeds. A current game's battery data is cleared in
memory only after the user confirms deletion. It also parses IodineGBA `.export`
packages with strict length, console, duplicate-ID, and Base64 checks. The user
chooses a `SAVE_` entry and explicitly confirms applying it to the currently
loaded game because the two emulators use different game-name keys: IodineGBA
derives its key from raw cartridge-header bytes, while gbajs2 stores browser
saves by full ROM content fingerprint. A legacy code-only save is copied to
the first matching ROM identity and retained as a backup. IodineGBA can include
non-ASCII header bytes in those IDs, so the package
reader preserves single-byte IDs and sanitizes them only for display. gbajs2 can
also export the loaded game's save with Iodine's ROM-header-derived ID and the
paired `SAVE_TYPE_` metadata entry that Iodine expects. Type records are
excluded from the importer's selectable save list.

References: [IodineGBA save UI](https://github.com/taisel/IodineGBA/blob/master/index.html),
[save import/export glue](https://github.com/taisel/IodineGBA/blob/master/user_scripts/SavesGlueCode.js),
[core save callbacks](https://github.com/taisel/IodineGBA/blob/master/IodineGBA/core/Emulator.js),
[cartridge save name](https://github.com/taisel/IodineGBA/blob/master/IodineGBA/core/Cartridge.js).

### Match Flash behavior to the chip named by the ROM

IodineGBA distinguishes `FLASH_V` (Atmel) from `FLASH512_V` (64 KiB
Panasonic-style Flash) and `FLASH1M_V` (128 KiB banked Flash). Its Atmel path
reports the Atmel chip ID and treats the `0xA0` command as a 128-byte page
program, erasing the addressed page before accepting its bytes. gbajs2 now
uses that marker-to-chip mapping and page-write behavior. CPU-bus and MMU tests
cover the chip ID, page boundaries, data writes, and the existing byte-program
Flash path. Flash byte programs retain mGBA's 650-cycle operation window;
sector erases expose DQ7 busy polling for the active 4 KiB sector and bank,
using mGBA's 30,000-cycle erase estimate. Erase addresses are aligned to their
sector. A later, more specific `FLASH512_V` or `FLASH1M_V` marker takes
precedence over a generic `FLASH_V` marker. These timing choices still need
comparison with hardware-backed test ROMs.

References: [IodineGBA cartridge marker detection](https://github.com/taisel/IodineGBA/blob/master/IodineGBA/core/Cartridge.js),
[IodineGBA Flash command handling](https://github.com/taisel/IodineGBA/blob/master/IodineGBA/core/cartridge/FLASH.js),
[mGBA Flash operations and polling](https://github.com/mgba-emu/mgba/blob/master/src/gba/savedata.c).

### Keep opcode dispatch cached and service devices by deadlines

IodineGBA's CPU keeps ARM/Thumb pipeline state and dispatches decoded
instructions through lookup tables; its run loop separates ARM, Thumb, IRQ,
DMA, and halt states, while timer/audio code advances to the next overflow.
gbajs2 already has the same useful shape with per-page decoded-instruction
caches and a next-event deadline. Its CPU hot loop skips `updateTimers()` until
the next scheduled deadline is reached. Keep that deadline check and the
existing cached compiler; the upstream switch-based decoder is an older
implementation and does not justify replacing gbajs2's current code cache.

References: [IodineGBA ARM dispatch](https://github.com/taisel/IodineGBA/blob/master/IodineGBA/core/CPU/ARM.js),
[IodineGBA run loop](https://github.com/taisel/IodineGBA/blob/master/IodineGBA/core/RunLoop.js),
[IodineGBA timer scheduling](https://github.com/taisel/IodineGBA/blob/master/IodineGBA/core/Timer.js).

### Use width-specific memory views on little-endian hosts

IodineGBA's memory module keeps byte, halfword, and word views over the same
RAM buffer, and only installs the wider typed-array views when the host is
little-endian. That is a good fit for the GBA's little-endian bus and avoids
re-decoding byte order on each aligned RAM access. gbajs2 now uses the same
principle in its generic memory view: byte loads/stores use byte arrays, and
aligned 16/32-bit accesses use typed arrays on little-endian hosts. Unaligned
halfword reads and hosts with a different byte order retain the `DataView`
path, which keeps the existing behavior explicit.

A repeatable Castlevania benchmark on the same M3/Node setup showed an 18%
lower emulation-frame p50 and 29% lower p95 after this change; framebuffer
hashes and final CPU cycles matched across all three runs on both versions.
The measured scene was the ROM's initial sequence, not a combat checkpoint, so
the result demonstrates a measurable memory-path gain but does not establish
the same gain in every game scene or browser.

Reference: [IodineGBA memory views](https://github.com/taisel/IodineGBA/blob/master/IodineGBA/core/Memory.js).

### Keep disconnected JoyBus registers useful

IodineGBA initializes JoyBus send and receive words to the idle-high value and
models the control and status registers even without an attached host. gbajs2
now follows that useful fallback: JOY_RECV reads acknowledge the receive flag,
JOY_TRANS writes set the transmit flag, JOYCNT uses write-one-to-clear status
bits, and JOYSTAT keeps its hardware flags separate from the general-purpose
bits. `sio.sendJoyBusCommand()` now handles the JoyBus reset, poll, receive, and
transmit commands, including response bytes, register flags, and enabled SIO
interrupts. This gives a future host adapter a command-level core entry point;
the browser still has no GameCube/Dolphin network transport.

References: [IodineGBA serial register model](https://github.com/taisel/IodineGBA/blob/master/IodineGBA/core/Serial.js),
[mGBA JoyBus MMIO behavior](https://sources.debian.org/src/mgba/0.8.4%2Bdfsg-2/src/gba/io.c),
[GBA JoyBus register notes](https://mgba-emu.github.io/gbatek/#4000140h--joycnt--joy-bus-control-register-rw).

### Enable cartridge GPIO only when the cartridge has that hardware

The ROM window at offsets `0xC4`–`0xC8` is a GPIO register window on cartridges
with RTC or sensor hardware. Ordinary cartridges ignore writes there and keep
their ROM bytes visible. gbajs2 now enables the window for the known RTC,
Boktai, WarioWare Twisted, Drill Dozer, and Goodboy Galaxy product codes, or
when it finds the `SIIRTC_V` library marker. This avoids turning ordinary ROM
writes into GPIO state changes while preserving RTC detection for standard
ROMs. mGBA uses cartridge hardware overrides for these device families and
keeps the GPIO protocol in its cartridge hardware layer: [mGBA overrides](https://github.com/mgba-emu/mgba/blob/master/src/gba/overrides.c),
[mGBA GPIO implementation](https://github.com/mgba-emu/mgba/blob/master/src/gba/cart/gpio.c).

## What not to infer or copy wholesale

- The inspected upstream page provides editable keyboard bindings and touch
  controls, but its input glue does not use the browser Gamepad API. Keep
  gbajs2's own polled Gamepad API support and device-safe remapping.
- Do not switch rendering to `SharedArrayBuffer` just because IodineGBA uses
  it. Measure frame time and memory traffic first, and retain a path for
  browsers or deployments without cross-origin isolation.
- Borrow architectural ideas rather than code. IodineGBA is MIT-licensed; any
  future source reuse must preserve its copyright and license notice.

## Remaining follow-up

1. Run the browser sampler on the same saved scene in the worker and software
   paths, then repeat in the browsers and on the lower-powered devices the
   project intends to support. The headless benchmark already measures the
   software path; it does not replace this browser check.
2. Expand the accuracy matrix with legally obtained games that exercise RTC,
   audio, sensors, and long-term battery saves. Keep test-ROM agreement,
   emulator agreement, and hardware checks labeled separately.
3. Consider configurable emulator shortcuts after the gamepad, save, and
   debugger workflows have been exercised with real users.
4. Evaluate shared-memory rendering only if browser measurements show that
   worker message transfer is a meaningful bottleneck. Preserve capability
   detection and the software fallback either way.
