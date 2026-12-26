/**
 * Fingerprint guard (page world, document start). Partial by design:
 *
 * - Canvas readouts (`toDataURL`, `toBlob`, `getImageData`) get a faint
 *   noise that changes on every page load, so a canvas hash does not follow
 *   you from site to site. What you see on screen is unchanged.
 * - The WebGL renderer and vendor read as common values.
 * - CPU cores and device memory read as common values (4 and 8).
 *
 * It does not change fonts, screen size, time zone, audio or many other
 * signals; no extension can hide them all.
 */
import { replaceGetter, replaceMethod } from './native.ts';

(() => {
  const seed = crypto.getRandomValues(new Uint32Array(1))[0]! | 1;
  /** The same pixel gets the same noise for the whole page (repeat readouts agree). */
  const noiseAt = (i: number): number => {
    let x = (seed ^ Math.imul(i, 0x9e3779b1)) >>> 0;
    x ^= x >>> 16;
    x = Math.imul(x, 0x85ebca6b) >>> 0;
    x ^= x >>> 13;
    return x;
  };
  /** Canvases larger than this (pixels) are not changed: fingerprinting uses small ones. */
  const MAX_PIXELS = 4_000_000;
  const perturb = (data: Uint8ClampedArray): void => {
    if (data.length / 4 > MAX_PIXELS) return;
    for (let p = 0; p < data.length; p += 4) {
      const n = noiseAt(p >> 2);
      if ((n & 31) !== 0 || data[p + 3] === 0) continue; // about 3 % of visible pixels
      const ch = p + ((n >>> 5) % 3);
      data[ch] = data[ch]! ^ 1;
    }
  };

  type Context2d = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  type Read = (...args: unknown[]) => unknown;
  // Kept unbound on purpose: always called with .call on a context. Taken now, so that a page
  // that replaces them later does not see or change the guard's own work.
  /* eslint-disable @typescript-eslint/unbound-method */
  const ctx2d = window.CanvasRenderingContext2D?.prototype;
  const getImageData = ctx2d?.getImageData;
  const Offscreen = window.OffscreenCanvas;
  const offscreen2d = window.OffscreenCanvasRenderingContext2D?.prototype;
  const offscreenContext = Offscreen?.prototype.getContext;
  const offscreenDraw = offscreen2d?.drawImage;
  const offscreenRead = offscreen2d?.getImageData;
  /* eslint-enable @typescript-eslint/unbound-method */

  /**
   * Chromium warns when a page reads a canvas again that is not made for many
   * reads, and lists the warning under NoAd, because the call goes through this
   * guard. From the second read, the guard copies the area to its own canvas,
   * made for many reads, and reads that one: the pixels are the same.
   */
  const readBefore = new WeakSet<object>();
  let scratch: OffscreenCanvasRenderingContext2D | null = null;
  const readCopy = (ctx: Context2d, args: unknown[]): ImageData | null => {
    if (!offscreenContext || !offscreenDraw || !offscreenRead) return null;
    // Anything unusual (a format, an area over the edge, wrong values) is the browser's to answer.
    if (args.length !== 4 || !args.every((n) => Number.isInteger(n))) return null;
    const [x, y, w, h] = args as [number, number, number, number];
    const { canvas } = ctx;
    if (x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > canvas.width || y + h > canvas.height) return null;
    const made = (
      ctx as { getContextAttributes?: () => CanvasRenderingContext2DSettings & { colorType?: string } }
    ).getContextAttributes?.();
    if (!made || made.willReadFrequently || (made.colorSpace ?? 'srgb') !== 'srgb') return null;
    if ((made.colorType ?? 'unorm8') !== 'unorm8') return null;
    try {
      scratch ??= offscreenContext.call(new Offscreen(w, h), '2d', {
        willReadFrequently: true,
      }) as OffscreenCanvasRenderingContext2D | null;
      if (!scratch) return null;
      if (scratch.canvas.width !== w) scratch.canvas.width = w;
      if (scratch.canvas.height !== h) scratch.canvas.height = h;
      scratch.globalCompositeOperation = 'copy'; // a new size resets it
      offscreenDraw.call(scratch, canvas, x, y, w, h, 0, 0, w, h);
      return offscreenRead.call(scratch, 0, 0, w, h);
    } catch {
      // A canvas with another site's image: the copy may not be read either, now or later.
      scratch = null;
      return null;
    }
  };
  const guardedRead = (original: Read) =>
    function (this: unknown, ...args: unknown[]) {
      const again = readBefore.has(this as object);
      const img = ((again && readCopy(this as Context2d, args)) || original.apply(this, args)) as ImageData;
      readBefore.add(this as object);
      perturb(img.data);
      return img;
    };
  replaceMethod(ctx2d, 'getImageData', guardedRead);
  replaceMethod(offscreen2d, 'getImageData', guardedRead);

  /** A copy of the canvas with the noise drawn in; the canvas itself is left alone. */
  const noisyCopy = (canvas: HTMLCanvasElement): HTMLCanvasElement => {
    const { width, height } = canvas;
    if (!getImageData || width === 0 || height === 0 || width * height > MAX_PIXELS) return canvas;
    const copy = document.createElement('canvas');
    copy.width = width;
    copy.height = height;
    const ctx = copy.getContext('2d');
    if (!ctx) return canvas;
    ctx.drawImage(canvas, 0, 0);
    const img = getImageData.call(ctx, 0, 0, width, height);
    perturb(img.data);
    ctx.putImageData(img, 0, 0);
    return copy;
  };
  const canvas = window.HTMLCanvasElement?.prototype;
  for (const key of ['toDataURL', 'toBlob']) {
    replaceMethod(
      canvas,
      key,
      (original) =>
        function (this: unknown, ...args: unknown[]) {
          return original.apply(noisyCopy(this as HTMLCanvasElement), args);
        },
    );
  }

  const UNMASKED_VENDOR = 0x9245;
  const UNMASKED_RENDERER = 0x9246;
  for (const gl of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
    replaceMethod(
      gl?.prototype,
      'getParameter',
      (original) =>
        function (this: unknown, ...args: unknown[]) {
          if (args[0] === UNMASKED_VENDOR) return 'Google Inc.';
          if (args[0] === UNMASKED_RENDERER) return 'ANGLE (Generic GPU)';
          return original.apply(this, args);
        },
    );
  }

  const nav = window.Navigator?.prototype;
  replaceGetter(nav, 'hardwareConcurrency', () => 4);
  replaceGetter(nav, 'deviceMemory', () => 8);
})();
