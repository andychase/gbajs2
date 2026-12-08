# Third-party notices

## emibios 0.2.2

The browser player bundles emibios, an accuracy-focused Game Boy Advance BIOS
replacement by coolbho3k. The original binary is kept at
[`resources/emibios.bin`](resources/emibios.bin) and embedded for browser
loading in [`resources/emibiosbin.js`](resources/emibiosbin.js).

- Upstream project and corresponding source: <https://github.com/coolbho3k/emibios/tree/0.2.2>
- Release binary: <https://github.com/coolbho3k/emibios/releases/download/0.2.2/gba_bios.bin>
- License: LGPL-3.0-or-later; see [`resources/emibios.LICENSE`](resources/emibios.LICENSE)
- Upstream SHA-256: `95e6c8a6c236ed8e2629bdb60bc75791434c4f08ca69ad2305e30ca3f3c29d1b`

The upstream source builds the BIOS with Zig 0.17. The browser bundle is an
unchanged copy of the release binary encoded as Base64; the in-project loader
does not modify BIOS contents.
