// Edge cases: the same constructs written in less common ways. `expect:` lists every diagnostic a
// line must produce; unmarked lines must be clean.

// ---- Prototype writes in every form ----
export function prototypeWrites(fns: Array<() => string>, getAt: () => number): void {
  Object.defineProperty(Array.prototype, "extra", { value: getAt }); // expect: aotlint/no-extend-native aotlint/no-prototype-assignment aotlint/no-property-descriptors
  Array.prototype.length++; // expect: aotlint/no-extend-native aotlint/no-prototype-assignment
  [Array.prototype.at] = [getAt]; // expect: aotlint/no-extend-native aotlint/no-prototype-assignment aotlint/no-destructuring-assignment
  for (String.prototype.trim of fns) {} // expect: aotlint/no-extend-native aotlint/no-prototype-assignment
  globalThis.Array.prototype.includes = (): boolean => true; // expect: aotlint/no-extend-native aotlint/no-prototype-assignment aotlint/no-global-this
}

// ---- Ambient declarations emit nothing ----
declare namespace Ambient {
  namespace Inner {
    const x: number;
  }
  enum Kind { A }
}
declare module "virtual" {
  enum Mode { B }
}

// ---- Function-typed members through aliases and unions ----
type Callback = () => void;
export interface Handlers {
  maybe: (() => void) | undefined; // expect: aotlint/no-function-type-members
  aliased: Callback; // expect: aotlint/no-function-type-members
  make: new () => object; // expect: aotlint/no-function-type-members
  count: number;
}

// ---- Resolving with a promise, also through an alias or a named executor ----
export function resolutions(p: Promise<number>): Array<Promise<number>> {
  const aliased = new Promise<number>((resolve) => { // expect: aotlint/no-promise-constructor
    const settle = resolve;
    settle(p); // expect: aotlint/no-thenable-resolve
  });
  const named = (resolve: (value: number | PromiseLike<number>) => void): void => {
    resolve(p); // expect: aotlint/no-thenable-resolve
  };
  return [aliased, new Promise<number>(named)]; // expect: aotlint/no-promise-constructor
}

// ---- delete: optional chains, literal-typed keys, declared fields beside an index signature ----
export interface Mixed {
  a: number;
  [key: string]: number | undefined; // expect: aotlint/no-index-signatures
}
export function deletes(o: { a?: number; b: number } | undefined, r: Mixed): void {
  delete o?.a; // expect: aotlint/no-delete
  const key = "a";
  if (o) delete o[key]; // expect: aotlint/no-delete
  delete r.a; // expect: aotlint/no-delete aotlint/no-delete-required-property
}

// ---- bigint conversions ----
export function bigints(big: bigint | number, small: bigint): string {
  return big.toString() + small["toString"](); // expect: aotlint/no-bigint-tostring
}

// ---- Inferred unions of records ----
export function pick(flag: boolean) { // expect: aotlint/require-variant-object-unions aotlint/require-explicit-export-types
  return flag ? { kind: "a" as const, x: 1 } : { kind: "b" as const, y: "s" };
}
export type Lists = string[] | number[]; // allowed: arrays are not records

// ---- Lone surrogates ----
export const lone: string = "\uD800"; // expect: aotlint/no-string-from-char-code
export const viaCodePoint: string = String.fromCodePoint(0xd800); // expect: aotlint/no-string-from-char-code aotlint/no-top-level-side-effects
export const pair: string = "😀"; // allowed: a complete surrogate pair

// ---- Type-only uses of banned globals ----
export type MapConstructorType = typeof Map; // allowed: type only
export type ProxyConstructorType = typeof Proxy; // allowed: type only

// ---- Members written with brackets or through globalThis ----
export function bracketed(o: object, base: object): void {
  Object["defineProperty"](o, "x", { value: 1 }); // expect: aotlint/no-property-descriptors
  Object["setPrototypeOf"](o, base); // expect: aotlint/no-prototype-apis
  Object.create(base, { x: { value: 1 } }); // expect: aotlint/no-property-descriptors
  const proto = (o as Record<string, object>)[`__proto__`]; // expect: aotlint/no-proto
  const { __proto__: p } = o as { __proto__: object }; // expect: aotlint/no-proto
  void [proto, p]; // expect: aotlint/no-void-operator
}
export function viaGlobalThis(code: string): void {
  globalThis.eval(code); // expect: aotlint/no-eval aotlint/no-global-this
  new globalThis.RegExp(code); // expect: aotlint/no-dynamic-regexp aotlint/no-global-this
  const R = RegExp; // expect: aotlint/no-dynamic-regexp
  new R(code);
  const P = Promise;
  new P<number>((res) => res(1)); // expect: aotlint/no-promise-constructor
}

// ---- Double assertion with something in between ----
export function doubled(x: string): number {
  return (x as unknown)! as number; // expect: aotlint/no-double-assertion aotlint/no-unknown
}

// ---- JSON with brackets or spread ----
export function json(o: object, args: [object]): string {
  return JSON["stringify"](o, null, 2) + JSON.stringify(...args); // expect: aotlint/no-json-reviver-or-indent
}

// ---- for...of over constrained generics and branded strings ----
export function iterate<T extends number[]>(xs: T, s: string & { brand: 1 }): number { // expect: aotlint/no-intersection-types
  let n = 0;
  for (const x of xs) n += x;
  for (const _c of s) n++;
  return n;
}

// ---- Class fields: static initializers, this in a computed key ----
export class Constants {
  static readonly ZERO: number = 0; // allowed: static initializers do not run from a constructor
}
export function outer(this: { k: string }): object {
  class Inner {
    [this.k]: number = 1; // expect: aotlint/no-standalone-this aotlint/require-constructor-for-field-initializers
  }
  return Inner;
}

// ---- Destructuring in for...of targets ----
export function swaps(pairs: Array<[number, number]>): number {
  let a = 0;
  let b = 0;
  for ([a, b] of pairs) {} // expect: aotlint/no-destructuring-assignment
  return a + b;
}
