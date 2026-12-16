/**
 * Minimal PNG reader for browser tests: 8-bit RGB or RGBA, not interlaced
 * (what Chromium and Firefox screenshots are). Used to check a colour inside
 * a closed shadow root, which test drivers cannot query.
 */
import { inflateSync } from 'node:zlib';

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export function pngPixel(png: Buffer, x: number, y: number): Rgb {
  if (png.readUInt32BE(0) !== 0x89504e47) throw new Error('Not a PNG.');
  let pos = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat: Buffer[] = [];
  while (pos < png.length) {
    const len = png.readUInt32BE(pos);
    const type = png.toString('latin1', pos + 4, pos + 8);
    const data = png.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      const depth = data[8];
      const colour = data[9];
      if (depth !== 8 || (colour !== 2 && colour !== 6) || data[12] !== 0)
        throw new Error('Unsupported PNG.');
      channels = colour === 6 ? 4 : 3;
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  if (x >= width || y >= height) throw new Error('Pixel outside the image.');
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  let prev = new Uint8Array(stride);
  for (let row = 0; row <= y; row++) {
    const filter = raw[row * (stride + 1)]!;
    const line = raw.subarray(row * (stride + 1) + 1, (row + 1) * (stride + 1));
    const out = new Uint8Array(stride);
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? out[i - channels]! : 0;
      const b = prev[i]!;
      const c = i >= channels ? prev[i - channels]! : 0;
      let p: number;
      switch (filter) {
        case 0:
          p = 0;
          break;
        case 1:
          p = a;
          break;
        case 2:
          p = b;
          break;
        case 3:
          p = (a + b) >> 1;
          break;
        default: {
          const pa = Math.abs(b - c);
          const pb = Math.abs(a - c);
          const pc = Math.abs(a + b - 2 * c);
          p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        }
      }
      out[i] = (line[i]! + p) & 0xff;
    }
    prev = out;
  }
  const i = x * channels;
  return { r: prev[i]!, g: prev[i + 1]!, b: prev[i + 2]! };
}
