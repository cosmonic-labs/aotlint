// Syntax rules. `expect:` lists every diagnostic a line must produce;
// unmarked lines must be clean.

export function objects(record: Record<string, number>, untyped: any): number { // expect: aotlint/no-any aotlint/require-explicit-export-types
  delete record.x; // expect: aotlint/no-delete
  for (const key in record) { // expect: aotlint/no-for-in
    void key; // expect: aotlint/no-void-operator
  }
  var legacy = 1; // expect: aotlint/no-var
  if ("x" in record) legacy++; // expect: aotlint/no-in-operator
  untyped.run(); // expect: aotlint/no-unsafe-access
  return legacy;
}

export class Widget {
  render(): void {}
}

export function prototypes(widget: Widget): void {
  Widget.prototype.render = (): void => {}; // expect: aotlint/no-prototype-assignment
  Array.prototype.at = (): undefined => undefined; // expect: aotlint/no-prototype-assignment aotlint/no-extend-native
  const proto: object = (widget as object as { __proto__: object }).__proto__; // expect: aotlint/no-proto aotlint/no-double-assertion
  void proto; // expect: aotlint/no-void-operator
}

export function* numbers(): Generator<number> { yield 1; } // expect: aotlint/no-generators
export async function* stream(): AsyncGenerator<number> { yield 1; } // expect: aotlint/no-generators
export const big: bigint = 10n; // expect: aotlint/no-bigint

export class Secret {
  #value = 1; // expect: aotlint/no-private-fields aotlint/require-constructor-for-field-initializers
  #peek(): number { return this.#value; } // expect: aotlint/no-private-fields
  read(): number { return this.#peek(); } // expect: aotlint/no-private-fields
}

export function globals(): object {
  return globalThis; // expect: aotlint/no-global-this
}

export async function lazy(): Promise<object> {
  return import("./strict.js"); // expect: aotlint/no-dynamic-import
}

export class Base {
  constructor() {
    if (new.target === Base) throw new Error("abstract"); // expect: aotlint/no-new-target
  }
}

export function legacyArgs(): number {
  return arguments.length; // expect: aotlint/no-arguments
}

export function unbound(this: Widget): Widget {
  return this; // expect: aotlint/no-standalone-this
}

export function casts(value: number | string): number {
  return <number>value; // expect: aotlint/no-angle-bracket-cast
}

export function suppressed(): number {
  // @ts-ignore -- expect: aotlint/no-ts-suppressions
  return 1;
}

export function throwsString(): never {
  throw "boom"; // expect: aotlint/no-throw-non-error
}


export interface Handlers {
  onDone: () => void; // expect: aotlint/no-function-type-members
  render(): string; // expect: aotlint/no-function-type-members
}
export function run(callback: () => number): number { // allowed: callbacks as parameters
  return callback();
}

export class Initialized {
  count: number = 0; // expect: aotlint/require-constructor-for-field-initializers
}
export class Constructed {
  count: number = 0; // allowed: the class declares a constructor
  constructor() {}
}

// ---- Clean idiomatic code ----
export interface Point {
  x: number;
  y: number;
}

export class Counter {
  private count = 0; // expect: aotlint/require-constructor-for-field-initializers
  get value(): number {
    return this.count;
  }
  increment(): void {
    this.count++;
  }
}

export function sum(values: readonly number[]): number {
  let total = 0;
  for (const v of values) total += v;
  return total;
}

export async function twice(p: Promise<number>): Promise<number> {
  return (await p) * 2;
}

export function lookup(table: Map<string, number>, key: string): number {
  return table.get(key) ?? 0;
}

export const ORIGIN: Point = Object.freeze({ x: 0, y: 0 });
export const PATTERN: RegExp = /^[a-z]+$/;
export const LIMIT: number = 64 * 1024;
export const handler = (): number => 1;

// ---- Module scope ----
export const registry: Map<string, number> = new Map(); // allowed: pure constructor
export const started: number = Date.now(); // expect: aotlint/no-top-level-side-effects
let counter: number = 0; // allowed: literal initializer
export const assigned: number = (counter = 1); // expect: aotlint/no-top-level-side-effects
export const frozen: { n: number } = Object.freeze({ n: counter }); // allowed: Object.freeze of a pure value
registry.set("a", 1); // expect: aotlint/no-top-level-side-effects
await Promise.resolve(); // expect: aotlint/no-top-level-side-effects aotlint/no-top-level-await

// ---- Type-level and expression restrictions ----
export interface Bag {
  [key: string]: number; // expect: aotlint/no-index-signatures
}
export type Both = { a: number } & { b: number }; // expect: aotlint/no-intersection-types
export type IsString<T> = T extends string ? true : false; // expect: aotlint/no-conditional-types
export type Flags<T> = { [K in keyof T]: boolean }; // expect: aotlint/no-mapped-types
export type Opaque = unknown; // expect: aotlint/no-unknown

export class Lazy {
  value!: number; // expect: aotlint/no-definite-assignment
}

export function shapes(record: Record<string, number>): number {
  const named = function (): number { return 1; }; // expect: aotlint/no-function-expressions
  const Anonymous = class {}; // expect: aotlint/no-class-expressions
  let a = 0;
  let b = 0;
  [a, b] = [b, a]; // expect: aotlint/no-destructuring-assignment
  const c = (a++, b); // expect: aotlint/no-comma-operator
  for (let i = 0, j = 1; i < j; i++, j--) {} // allowed: comma in a for header
  if ("x" in record) a++; // expect: aotlint/no-in-operator
  void Anonymous; // expect: aotlint/no-void-operator
  return named() + a + b + c;
}

export interface Point2D {
  x: number;
  y: number;
}

export class Vector {
  constructor(x: number, y: number) {
    this.x = x;
    this.y = y;
  }
  x: number;
  y: number;
  length(): number {
    return Math.sqrt(this.x * this.x + this.y * this.y);
  }
}

export const add = (a: number, b: number): number => a + b;

// ---- Edge cases: writes through casts, object literals, this and arguments ----
export class Gadget {
  label = "g"; // expect: aotlint/require-constructor-for-field-initializers
  describe(): string {
    return this.label; // allowed: this in a class method
  }
  readonly bound = (): string => this.label; // allowed: this in a class field arrow; expect: aotlint/require-constructor-for-field-initializers
  accessor current: string = this.label; // allowed: this in an accessor field; expect: aotlint/require-constructor-for-field-initializers
}

export function prototypeEdits(base: object): void {
  (Gadget.prototype as Gadget).describe = (): string => "b"; // expect: aotlint/no-prototype-assignment
  (Array.prototype as number[]).fill = (): number[] => []; // expect: aotlint/no-prototype-assignment aotlint/no-extend-native
  Gadget.prototype = Object.create(base) as Gadget; // expect: aotlint/no-prototype-assignment
  Object.assign(Gadget.prototype, { extra: 1 }); // expect: aotlint/no-prototype-assignment
  const withProto = { __proto__: base, kind: "a" }; // expect: aotlint/no-proto
  const local = { prototype: { fill: 1 } };
  local.prototype.fill = 2; // allowed: a field named prototype on a plain object
  void withProto; // expect: aotlint/no-void-operator
}

export const helpers = {
  scale(n: number): number {
    return this.factor * n; // expect: aotlint/no-standalone-this
  },
  factor: 2,
  get double(): number { // allowed: an object-literal getter is not a function expression
    return 2;
  },
};

export function argumentsAsProperty(options: { arguments: number }): number {
  return options.arguments; // allowed: a property named arguments
}

export function angleDouble(value: string): number {
  return <number><unknown>value; // expect: aotlint/no-double-assertion aotlint/no-angle-bracket-cast aotlint/no-unknown
}

// ---- Namespaces and erasable syntax ----
export namespace Shapes { // expect: aotlint/no-namespaces
  export interface Point { x: number }
}
export namespace Units { // expect: aotlint/no-namespaces aotlint/no-non-erasable-syntax
  export const scale: number = 2;
}
declare enum Ambient { A } // allowed: declare enum is erasable
