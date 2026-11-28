gbajs2 -- Community Fork
======

gbajs2 is a Game Boy Advance emulator written in Javascript from scratch using HTML5 technologies like Canvas and Web Audio. 
It is freely licensed and works in any modern browser without plugins.

Use it online! <https://andychase.me/gbajs2>

See the [issues page](https://github.com/andychase/gbajs2/issues) for feature suggestions and ways you can help contribute!

## Feature List

* Playable compatibility, see [compatibility](https://github.com/andychase/gbajs2/wiki/Compatibility-List)
* Acceptable performance on modern browsers
* Pure javascript, allowing easy API access
* Realtime clock gamepad support (Pokemon Ruby)
* Standard-layout gamepad input for the D-pad, left stick, face buttons,
  shoulder buttons, Start, and Select
* WarioWare: Twisted gyro emulation from the right stick (or D-pad) and
  optional controller rumble for supported browsers; Yoshi's Universal
  Gravitation and Koro Koro Puzzle tilt support from the left stick; Drill Dozer
  and Goodboy Galaxy rumble support
* Boktai light sensor emulation with a per-game virtual sunlight control
* Save games
* Nine per-ROM save-state slots with portable state-file export and import
* A separate visual debugger for CPU, memory, graphics, logs, and snapshots
* Optional local loading of a full 16 KiB GBA BIOS for BIOS services

Connect a standard-layout gamepad and press a button once so the browser can
detect it. The D-pad and left stick control movement. The right face button
maps to GBA A, the bottom face button to GBA B, and the shoulder and center
buttons to L/R and Select/Start. Keyboard controls remain available.

Use the on-screen mapping table to change either the keyboard key or gamepad
control for each GBA button. Gamepad mappings can use buttons or stick
directions and are saved in the browser when local storage is available. If the
browser reports an unknown controller layout, map each control you want to use;
unmapped controls stay inactive to avoid sending the wrong game input.
For WarioWare: Twisted, move the right stick horizontally to rotate; the D-pad
also works when the stick is centered. Controller rumble depends on browser and
gamepad support, so the games remain playable without it. Tilt games use the
left stick's horizontal and vertical axes.
When a Boktai game is loaded, the game panel shows a virtual sunlight slider;
the setting is saved per product code and defaults to no light.

### Battery saves

The browser stores new cartridge saves by the full ROM content fingerprint, so
different revisions with the same game code keep separate saves. Existing
code-only saves are copied to the first matching ROM and kept as a backup; the
save manager labels these older shared entries. Pending game writes are also
saved when you pause, reset, or leave the page. To import an external
`.sav`, choose **导入存档** before selecting a ROM or use the in-game **导入存档**
button for the loaded game. In-game import confirms before replacing that game's
save and pauses the emulator while the file is applied. **导出存档** downloads a
raw `.sav` named with the cartridge code and a short ROM fingerprint. SRAM and
Flash exports use the cartridge's full save size; EEPROM exports use its
detected 512-byte or 8 KiB size.
Flash support distinguishes the Atmel page-program chip identified by
`FLASH_V` from the byte-program `FLASH512_V` and banked `FLASH1M_V` chips.
Open **本机电池存档** to view saved games, export a stored `.sav`, or remove a
save. Deleting the save for the currently loaded game also clears its live
battery data after confirmation; later game writes can create a new save.
The same panel can import a multi-save `.export` package made by IodineGBA or
export the loaded game in that format. Choose which packaged save to apply,
then confirm that it belongs to the current game before replacing its battery
data.

### Save states

After loading a game, open **状态存档 · 9 个槽位** in the game panel to save or restore
one of nine browser-local slots. State files can be exported for backup and
imported only into the matching ROM. These snapshots are separate from battery
saves such as `.sav` files.

### Visual debugger

Load a game and choose **调试器** in the game panel. The debugger opens in a
separate window and connects to the running emulator.

## Development

Run the emulator locally over HTTP so browser workers are available:

```sh
npm start
```

Then open <http://127.0.0.1:8080/>. This server uses only Node.js built-ins and
does not require `npm install`.

Run the emulator regression suites with Node.js:

```sh
npm test
```

### ROM accuracy checks

The headless runner executes a local ROM with the software renderer and writes
the final 240×160 frame as raw BGR555 little-endian pixels. It uses the bundled
HLE BIOS unless `--bios` is supplied. ROM files stay outside the repository:

```sh
node scripts/headless-runner.js --rom /path/to/test.gba --frames 180 --output /tmp/frame.bgr555
```

Add `--save-output /tmp/game.sav` to export the cartridge save produced by that
run, or `--save-input /tmp/game.sav` to begin with an existing battery save.
The runner uses the software renderer and does not read from or write to
browser storage.

To run several licensed test ROMs against pinned mGBA frame hashes, use the
manifest-based runner described in [the ROM accuracy guide](docs/accuracy-testing.md):
`npm run accuracy -- --manifest /path/to/manifest.json`. It checks each ROM
checksum, saves a raw frame capture, and reports pass, mismatch, or capture-only
results.

An optional JSON input schedule uses zero-based frame numbers, for example
`[{"frame":0,"buttons":["DOWN","START"]}]`. See
[the ROM accuracy guide](docs/accuracy-testing.md) for repeatable comparisons
and BIOS caveats.

See [the IodineGBA architecture review](docs/iodinegba-review.md) for the
specific ideas worth adopting and the worker design trade-offs.
The visual debugger's **性能采样** panel measures CPU-frame cost, renderer
time, transferred data, and skipped frames; see [the sampling guide](docs/performance-sampling.md).
For a quick repeatable check of the software renderer's backdrop pixel-write
path, run `npm run benchmark:renderer`; its report verifies output parity and
does not stand in for a full-game benchmark.
For repeatable full-emulator samples with a local ROM, run
`npm run benchmark:emulator -- --rom /path/to/game.gba --frames 180`; see the
[performance guide](docs/performance-sampling.md) for warm-up, checkpoint, and
report details.

## License
Original work by Endrift. Repo: (Archived / No longer maintained) https://github.com/endrift/gbajs

Copyright © 2012 – 2013, Jeffrey Pfau
Copyright © 2020, Andrew Chase

All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

* Redistributions of source code must retain the above copyright notice, this
  list of conditions and the following disclaimer.

* Redistributions in binary form must reproduce the above copyright notice,
  this list of conditions and the following disclaimer in the documentation
  and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE
LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR
CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF
SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS
INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN
CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)
ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE
POSSIBILITY OF SUCH DAMAGE.
