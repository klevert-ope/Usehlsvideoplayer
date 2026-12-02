import type { PlayerOptions } from "./types.js";

function isConfigRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function copyConfig(
  value: unknown,
  seen = new WeakMap<object, object>(),
): unknown {
  if (!Array.isArray(value) && !isConfigRecord(value)) return value;
  const existing = seen.get(value);
  if (existing) return existing;
  const copy = Array.isArray(value)
    ? new Array<unknown>(value.length)
    : Object.create(Object.getPrototypeOf(value));
  seen.set(value, copy);
  for (const [key, entry] of Object.entries(value)) {
    Object.defineProperty(copy, key, {
      value: copyConfig(entry, seen),
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  return copy;
}

export function sameHlsConfig(
  a: unknown,
  b: unknown,
  seen = new WeakMap<object, object>(),
): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
  } else if (!isConfigRecord(a) || !isConfigRecord(b)) return false;
  if (typeof b !== "object" || b === null) return false;
  const previous = seen.get(a);
  if (previous) return previous === b;
  seen.set(a, b);
  const keys = Object.entries(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      ([key, value]) =>
        Object.prototype.hasOwnProperty.call(b, key) &&
        sameHlsConfig(value, (b as Record<string, unknown>)[key], seen),
    )
  );
}

/** Capture session settings while preserving hls.js values and callbacks. */
export function snapshotPlayerOptions(options: PlayerOptions): PlayerOptions {
  const { hlsConfig, recovery, quality, request } = options;
  return {
    ...options,
    hlsConfig: copyConfig(hlsConfig) as PlayerOptions["hlsConfig"],
    recovery: recovery && { ...recovery },
    quality: quality && { ...quality },
    request: request && {
      ...request,
      allowedOrigins: [...request.allowedOrigins],
      refreshStatusCodes: request.refreshStatusCodes && [
        ...request.refreshStatusCodes,
      ],
    },
  };
}
