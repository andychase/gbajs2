function _base64ToArrayBuffer(base64) {
    // https://stackoverflow.com/questions/21797299/convert-base64-string-to-arraybuffer
    var binary_string = window.atob(base64);
    var len = binary_string.length;
    var bytes = new Uint8Array(len);
    for (var i = 0; i < len; i++) {
        bytes[i] = binary_string.charCodeAt(i);
    }
    return bytes.buffer;
}
let biosBin = _base64ToArrayBuffer("BgAA6v7//+oFAADq/v//6v7//+oAAKDhDAAA6v7//+oC86DjAABd4wHToAMg0E0CAEAt6QIAXuUEAFDjCQAACwUAUOMHAAALAEC96A7wsOEPUC3pAQOg4wDgj+IE8BDlD1C96ATwXuIQQC3pBNBN4rAQzeEBQ6DjAkyE4rAA1OGyAM3hsBDd4QEAgOGwAMThAUOg4x8AoOMA8CnhAACg4wEDxOXTAKDjAPAp4bgAVOGwEN3hABAR4AAQIRC4EEQR8///CgFDoOMCTITisgDd4bAAxOEE0I3iEIC96A==\n")

// SoundDriverGetJumpList points its helper table at a callable BX LR entry.
// Keep the HLE stub immediately after the compact boot and IRQ image.
var biosBinWithNoop = new Uint8Array(biosBin.byteLength + 4);
biosBinWithNoop.set(new Uint8Array(biosBin));
new DataView(biosBinWithNoop.buffer).setUint32(
	biosBin.byteLength,
	0xe12fff1e,
	true
);
biosBin = biosBinWithNoop.buffer;
