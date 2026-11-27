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
* Save games
* Optional local loading of a full 16 KiB GBA BIOS for BIOS services

Connect a standard-layout gamepad and press a button once so the browser can
detect it. The D-pad and left stick control movement. The right face button
maps to GBA A, the bottom face button to GBA B, and the shoulder and center
buttons to L/R and Select/Start. Keyboard controls remain available.

Use the on-screen mapping table to change either the keyboard key or gamepad
control for each GBA button. Gamepad mappings can use buttons or stick
directions and are saved in the browser when local storage is available.

### Battery saves

The browser stores cartridge saves locally by game code. To import an external
`.sav`, choose **Upload Savegame** before selecting the ROM; the save is applied
when that ROM finishes loading. **Download Savegame** exports a raw `.sav` file
named with the cartridge code. SRAM and Flash exports use the cartridge's full
save size; EEPROM exports use its detected 512-byte or 8 KiB size.

## Development

Run the compatibility regression suite with Node.js:

```sh
node --test test/compatibility-regressions.test.cjs
```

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
