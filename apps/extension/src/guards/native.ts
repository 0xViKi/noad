/**
 * Helpers shared by the page guards. Guards run in the page's own JavaScript
 * world (`world: 'MAIN'`) before the page's scripts, so they replace page
 * APIs; replaced functions still print as native code.
 */
/* eslint-disable @typescript-eslint/unbound-method -- page functions are kept unbound on purpose and called with .call */
const toStringOf = new WeakMap<object, string>();
const nativeToString = Function.prototype.toString;

function patchToString(): void {
  if (toStringOf.has(Function.prototype.toString)) return;
  const replacement = {
    toString(this: unknown): string {
      if (typeof this === 'function' && toStringOf.has(this)) return toStringOf.get(this)!;
      return nativeToString.call(this as () => void);
    },
  }.toString;
  toStringOf.set(replacement, nativeToString.call(nativeToString));
  Object.defineProperty(Function.prototype, 'toString', {
    configurable: true,
    writable: true,
    value: replacement,
  });
}

/** Replaces `obj[key]` with `make(original)`, keeping the original's name and printed form. */
export function replaceMethod<T extends object>(
  obj: T | undefined,
  key: string,
  make: (original: (...args: unknown[]) => unknown) => (this: unknown, ...args: unknown[]) => unknown,
): void {
  if (!obj) return;
  const original = (obj as Record<string, unknown>)[key];
  if (typeof original !== 'function') return;
  patchToString();
  const wrapped = make(original as (...args: unknown[]) => unknown);
  try {
    Object.defineProperty(wrapped, 'name', { value: (original as { name: string }).name });
    Object.defineProperty(wrapped, 'length', { value: (original as { length: number }).length });
  } catch {
    // name and length stay the wrapper's
  }
  toStringOf.set(wrapped, nativeToString.call(original as () => void));
  const desc = Object.getOwnPropertyDescriptor(obj, key);
  try {
    Object.defineProperty(obj, key, {
      configurable: true,
      enumerable: desc?.enumerable ?? false,
      writable: true,
      value: wrapped,
    });
  } catch {
    // a frozen object: leave it
  }
}

/** Replaces the getter of `obj[key]` (an accessor on a prototype or a constructor). */
export function replaceGetter<T extends object>(obj: T | undefined, key: string, get: () => unknown): void {
  if (!obj) return;
  const desc = Object.getOwnPropertyDescriptor(obj, key);
  if (!desc?.get || !desc.configurable) return;
  patchToString();
  const getter = {
    get [key]() {
      return get();
    },
  };
  const fn = Object.getOwnPropertyDescriptor(getter, key)!.get!;
  toStringOf.set(fn, nativeToString.call(desc.get));
  Object.defineProperty(obj, key, { ...desc, get: fn });
}
