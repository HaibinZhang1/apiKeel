// 低版本 Chromium/Edge (Edge 79+) 及非 HTTPS 内网环境的基础 API 垫片

type AnyRecord = Record<string, unknown>;

declare global {
  interface Window {
    __apikeelReportBootError?: (error: unknown) => void;
  }
}

const defineNonEnumerable = (target: object, key: string, value: unknown): void => {
  try {
    Object.defineProperty(target, key, {
      value,
      writable: true,
      configurable: true,
      enumerable: false,
    });
  } catch {
    // 忽略只读宿主对象定义失败
  }
};

// 1. reportError (Edge < 95)
if (typeof globalThis.reportError !== 'function') {
  defineNonEnumerable(globalThis, 'reportError', (error: unknown) => {
    console.error(error);
  });
}

// 2. Object.hasOwn (Edge < 93)
if (typeof Object.hasOwn !== 'function') {
  defineNonEnumerable(Object, 'hasOwn', (obj: object, prop: PropertyKey): boolean => {
    if (obj === null || obj === undefined) {
      throw new TypeError('Cannot convert undefined or null to object');
    }
    return Object.prototype.hasOwnProperty.call(Object(obj), prop);
  });
}

// 3. Array.prototype.at / String.prototype.at (Edge < 92)
if (typeof Array.prototype.at !== 'function') {
  defineNonEnumerable(Array.prototype, 'at', function <T>(this: T[], index: number): T | undefined {
    const len = this.length;
    const relativeIndex = Math.trunc(Number(index)) || 0;
    const k = relativeIndex >= 0 ? relativeIndex : len + relativeIndex;
    if (k < 0 || k >= len) return undefined;
    return this[k];
  });
}

if (typeof String.prototype.at !== 'function') {
  defineNonEnumerable(String.prototype, 'at', function (this: string, index: number): string | undefined {
    const str = String(this);
    const len = str.length;
    const relativeIndex = Math.trunc(Number(index)) || 0;
    const k = relativeIndex >= 0 ? relativeIndex : len + relativeIndex;
    if (k < 0 || k >= len) return undefined;
    return str.charAt(k);
  });
}

const arrayProto = Array.prototype as unknown as AnyRecord;

// 4. Array.prototype.findLast / findLastIndex (Edge < 97)
if (typeof arrayProto.findLast !== 'function') {
  defineNonEnumerable(
    Array.prototype,
    'findLast',
    function <T>(this: T[], predicate: (value: T, index: number, array: T[]) => unknown, thisArg?: unknown): T | undefined {
      for (let i = this.length - 1; i >= 0; i--) {
        if (predicate.call(thisArg, this[i], i, this)) {
          return this[i];
        }
      }
      return undefined;
    }
  );
}

if (typeof arrayProto.findLastIndex !== 'function') {
  defineNonEnumerable(
    Array.prototype,
    'findLastIndex',
    function <T>(this: T[], predicate: (value: T, index: number, array: T[]) => unknown, thisArg?: unknown): number {
      for (let i = this.length - 1; i >= 0; i--) {
        if (predicate.call(thisArg, this[i], i, this)) {
          return i;
        }
      }
      return -1;
    }
  );
}

// 5. Array.prototype.toReversed / toSorted / toSpliced (Edge < 110)
if (typeof arrayProto.toReversed !== 'function') {
  defineNonEnumerable(Array.prototype, 'toReversed', function <T>(this: T[]): T[] {
    return Array.from(this).reverse();
  });
}

if (typeof arrayProto.toSorted !== 'function') {
  defineNonEnumerable(Array.prototype, 'toSorted', function <T>(this: T[], compareFn?: (a: T, b: T) => number): T[] {
    return Array.from(this).sort(compareFn);
  });
}

if (typeof arrayProto.toSpliced !== 'function') {
  defineNonEnumerable(
    Array.prototype,
    'toSpliced',
    function <T>(this: T[], start: number, deleteCount?: number, ...items: T[]): T[] {
      const copy = Array.from(this);
      if (arguments.length === 1) {
        copy.splice(start);
      } else {
        copy.splice(start, deleteCount ?? 0, ...items);
      }
      return copy;
    }
  );
}

// 6. String.prototype.replaceAll (Edge < 85)
if (typeof String.prototype.replaceAll !== 'function') {
  defineNonEnumerable(
    String.prototype,
    'replaceAll',
    function (this: string, searchValue: string | RegExp, replaceValue: string | ((substring: string, ...args: unknown[]) => string)): string {
      const str = String(this);
      if (searchValue instanceof RegExp) {
        if (!searchValue.global) {
          throw new TypeError('String.prototype.replaceAll called with a non-global RegExp argument');
        }
        return str.replace(searchValue, replaceValue as never);
      }
      const search = String(searchValue);
      if (search === '') {
        if (typeof replaceValue === 'function') {
          let result = String(replaceValue('', 0, str));
          for (let i = 0; i < str.length; i++) {
            result += str[i] + String(replaceValue('', i + 1, str));
          }
          return result;
        }
        return str.split('').join(replaceValue).replace(/^|$/g, replaceValue);
      }
      if (typeof replaceValue === 'function') {
        let out = '';
        let pos = 0;
        let idx = str.indexOf(search, pos);
        while (idx !== -1) {
          out += str.slice(pos, idx) + String(replaceValue(search, idx, str));
          pos = idx + search.length;
          idx = str.indexOf(search, pos);
        }
        return out + str.slice(pos);
      }
      return str.split(search).join(replaceValue);
    }
  );
}

// 7. structuredClone (Edge < 98)
if (typeof globalThis.structuredClone !== 'function') {
  const cloneValue = (value: unknown, seen: WeakMap<object, unknown>): unknown => {
    if (value === null || typeof value !== 'object') {
      return value;
    }
    if (seen.has(value)) {
      return seen.get(value);
    }
    if (value instanceof Date) {
      return new Date(value.getTime());
    }
    if (value instanceof RegExp) {
      return new RegExp(value.source, value.flags);
    }
    if (value instanceof ArrayBuffer) {
      return value.slice(0);
    }
    if (ArrayBuffer.isView(value)) {
      const ctor = value.constructor as new (buffer: ArrayBuffer, byteOffset: number, length: number) => ArrayBufferView;
      const clonedBuffer = value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
      if (value instanceof DataView) {
        return new DataView(clonedBuffer);
      }
      const typedLength = 'length' in value && typeof value.length === 'number' ? value.length : clonedBuffer.byteLength;
      return new ctor(clonedBuffer, 0, typedLength);
    }
    if (Array.isArray(value)) {
      const cloned: unknown[] = [];
      seen.set(value, cloned);
      for (let i = 0; i < value.length; i++) {
        cloned[i] = cloneValue(value[i], seen);
      }
      return cloned;
    }
    if (value instanceof Map) {
      const cloned = new Map<unknown, unknown>();
      seen.set(value, cloned);
      value.forEach((v, k) => {
        cloned.set(cloneValue(k, seen), cloneValue(v, seen));
      });
      return cloned;
    }
    if (value instanceof Set) {
      const cloned = new Set<unknown>();
      seen.set(value, cloned);
      value.forEach((v) => {
        cloned.add(cloneValue(v, seen));
      });
      return cloned;
    }
    const cloned: AnyRecord = {};
    seen.set(value, cloned);
    for (const key of Object.keys(value as AnyRecord)) {
      cloned[key] = cloneValue((value as AnyRecord)[key], seen);
    }
    return cloned;
  };

  defineNonEnumerable(globalThis, 'structuredClone', <T>(value: T): T => {
    return cloneValue(value, new WeakMap()) as T;
  });
}

// 8. crypto.randomUUID (Edge < 92 或非 HTTPS 内网 HTTP 场景)
if (
  typeof globalThis.crypto !== 'undefined' &&
  typeof globalThis.crypto.randomUUID !== 'function' &&
  typeof globalThis.crypto.getRandomValues === 'function'
) {
  const randomUUIDFallback = (): `${string}-${string}-${string}-${string}-${string}` => {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'));
    return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex.slice(6, 8).join('')}-${hex.slice(8, 10).join('')}-${hex.slice(10, 16).join('')}` as `${string}-${string}-${string}-${string}-${string}`;
  };
  defineNonEnumerable(globalThis.crypto, 'randomUUID', randomUUIDFallback);
  if (typeof globalThis.crypto.randomUUID !== 'function' && typeof Crypto !== 'undefined' && Crypto.prototype) {
    defineNonEnumerable(Crypto.prototype, 'randomUUID', randomUUIDFallback);
  }
}

export const reportBootstrapError = (error: unknown): void => {
  console.error('[ApiKeel] 应用启动失败:', error);
  if (typeof window !== 'undefined' && typeof window.__apikeelReportBootError === 'function') {
    try {
      window.__apikeelReportBootError(error);
    } catch {
      // 忽略页面错误提示回调异常
    }
  }
  if (typeof globalThis.reportError === 'function') {
    try {
      globalThis.reportError(error);
    } catch {
      // 忽略宿主 reportError 异常
    }
  }
};
