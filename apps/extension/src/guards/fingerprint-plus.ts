/**
 * Stronger fingerprint guard (page world, document start), on top of the
 * basic one. Partial by design:
 *
 * - Audio: rendered audio samples (`getChannelData`, `copyFromChannel`,
 *   analyser readouts) get an inaudible noise that changes on every page
 *   load, so an audio hash does not follow you from site to site.
 * - Screen: the screen size reads as the browser window's size, and colour
 *   depth as 24.
 * - Fonts: the Local Font Access API (`queryLocalFonts`) is refused. Fonts
 *   measured from text width are not hidden.
 *
 * The time zone is not changed: sites would show wrong times, and a faked
 * zone is easy to detect.
 */
import { replaceGetter, replaceMethod } from './native.ts';

(() => {
  const seed = crypto.getRandomValues(new Uint32Array(1))[0]! | 1;
  const noise = (i: number): number => {
    let x = (seed ^ Math.imul(i, 0x9e3779b1)) >>> 0;
    x ^= x >>> 15;
    x = Math.imul(x, 0x2c1b3c6d) >>> 0;
    x ^= x >>> 12;
    return (x / 0xffffffff - 0.5) * 2e-7;
  };
  const done = new WeakSet<Float32Array>();
  const perturb = (data: Float32Array): Float32Array => {
    if (done.has(data)) return data;
    done.add(data);
    for (let i = 0; i < data.length; i += 1) if (data[i] !== 0) data[i] = data[i]! + noise(i);
    return data;
  };

  const buffer = window.AudioBuffer?.prototype;
  replaceMethod(
    buffer,
    'getChannelData',
    (original) =>
      function (this: unknown, ...args: unknown[]) {
        return perturb(original.apply(this, args) as Float32Array);
      },
  );
  replaceMethod(
    buffer,
    'copyFromChannel',
    (original) =>
      function (this: unknown, ...args: unknown[]) {
        const r = original.apply(this, args);
        const dest = args[0];
        if (dest instanceof Float32Array) {
          done.delete(dest);
          perturb(dest);
        }
        return r;
      },
  );
  const analyser = window.AnalyserNode?.prototype;
  for (const key of ['getFloatFrequencyData', 'getFloatTimeDomainData']) {
    replaceMethod(
      analyser,
      key,
      (original) =>
        function (this: unknown, ...args: unknown[]) {
          const r = original.apply(this, args);
          const dest = args[0];
          if (dest instanceof Float32Array) {
            done.delete(dest);
            perturb(dest);
          }
          return r;
        },
    );
  }

  const screenProto = window.Screen?.prototype;
  const w = () => window.outerWidth || window.innerWidth;
  const h = () => window.outerHeight || window.innerHeight;
  replaceGetter(screenProto, 'width', w);
  replaceGetter(screenProto, 'availWidth', w);
  replaceGetter(screenProto, 'height', h);
  replaceGetter(screenProto, 'availHeight', h);
  replaceGetter(screenProto, 'colorDepth', () => 24);
  replaceGetter(screenProto, 'pixelDepth', () => 24);

  replaceMethod(
    window as unknown as object,
    'queryLocalFonts',
    () =>
      function () {
        return Promise.reject(new DOMException('Refused by NoAd fingerprint guard', 'NotAllowedError'));
      },
  );
})();
