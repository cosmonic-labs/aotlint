// API, type-aware and config rules. `expect:` lists every diagnostic a line must produce;
// unmarked lines must be clean.

// ---- Allowed ----
export class Counter {
  private count = 0; // expect: aotlint/require-constructor-for-field-initializers
  get value(): number {
    return this.count;
  }
  increment(): void {
    this.count++;
  }
}

export type Result = { tag: "ok"; val: number } | { tag: "err"; val: string }; // object union as variants
export type Maybe = number | { value: number }; // primitives plus one object type

export function allowed(values: readonly number[], text: string, big: bigint): string {
  let total = 0;
  for (const v of values) total += v; // for...of over an array
  for (const _c of text) total++; // ...and over a string
  const pattern: RegExp = /^[a-z]+$/; // constant RegExp
  const parsed: object = JSON.parse("{}");
  const replaced: string = JSON.stringify({ a: 1 }, (_key: string, value: number) => value);
  const allowlisted: string = JSON.stringify({ a: 1, b: 2 }, ["a"]);
  const settled: Promise<number> = new Promise<number>((resolve) => resolve(1)); // resolve with a value; expect: aotlint/no-promise-constructor
  const dictionary: Record<string, number> = { a: 1 };
  delete dictionary["a"]; // allowed by no-delete-required-property; expect: aotlint/no-delete
  const partial: { a?: number; b: number } = { a: 1, b: 2 };
  delete partial.a; // allowed by no-delete-required-property; expect: aotlint/no-delete
  const key: string = "a";
  total += dictionary[key] ?? 0; // computed access on a Record
  total += values[total] ?? 0; // computed access on an array
  void [parsed, replaced, allowlisted, settled, pattern]; // expect: aotlint/no-void-operator
  return String(big) + `${big}` + String.fromCodePoint(104) + String(total); // bigint via String()
}

// ---- Banned ----
export function api(target: object, text: string, entries: Map<string, number>): void {
  new Proxy(target, {}); // expect: aotlint/no-proxy
  Reflect.ownKeys(target); // expect: aotlint/no-reflect
  eval(text); // expect: aotlint/no-eval
  new Function("return 1"); // expect: aotlint/no-eval
  Object.defineProperty(target, "x", {}); // expect: aotlint/no-property-descriptors
  Object.setPrototypeOf(target, null); // expect: aotlint/no-prototype-apis
  Symbol("x"); // expect: aotlint/no-symbols
  new WeakMap(); // expect: aotlint/no-weak-collections
  new WeakRef(target); // expect: aotlint/no-weak-collections
  new RegExp(text); // expect: aotlint/no-dynamic-regexp
  JSON.parse(text, (_k: string, v: number) => v); // expect: aotlint/no-json-reviver-or-indent
  JSON.stringify(target, null, 2); // expect: aotlint/no-json-reviver-or-indent
  String.fromCharCode(65); // expect: aotlint/no-string-from-char-code
  for (const _entry of entries) {} // expect: aotlint/no-for-of-iterables
  void fetch(text); // expect: aotlint/no-host-apis aotlint/no-void-operator
  console.log(text); // expect: aotlint/no-host-apis
}

export class Widget {
  name = "w"; // expect: aotlint/require-constructor-for-field-initializers
  size = 1; // expect: aotlint/require-constructor-for-field-initializers
}

export function typed(fixed: { a: number; b: number }, widget: Widget, key: "name" | "size", big: bigint): string {
  delete (fixed as { a?: number }).a; // expect: aotlint/no-delete-required-property aotlint/no-delete
  const field: string | number = widget[key]; // expect: aotlint/no-computed-field-access
  return big.toString() + String(field); // expect: aotlint/no-bigint-tostring
}

export type Shape = { kind: "a"; a: number } | { kind: "b"; b: string }; // expect: aotlint/require-variant-object-unions

export function nested(): Promise<number> {
  return new Promise<number>((resolve) => { // expect: aotlint/no-promise-constructor
    resolve(Promise.resolve(1)); // expect: aotlint/no-thenable-resolve
  });
}

export enum Color { Red } // expect: aotlint/no-non-erasable-syntax
export class Point {
  constructor(public x: number) {} // expect: aotlint/no-non-erasable-syntax
}
export function untyped(n: number) { return n * 2; } // expect: aotlint/require-explicit-export-types
