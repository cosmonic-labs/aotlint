/**
 * One probe per rule: a minimal program that uses the construct the rule bans and prints a
 * deterministic result. A compiler that rejects the probe requires the rule; one that accepts it
 * but prints something different from Node has a semantic difference worth a rule too.
 *
 * `body` runs inside `function probe(): string`; `top` is module-level code placed before it.
 * "control" uses nothing banned, so it separates "construct rejected" from "setup broken".
 */
export const probes = {
  control: { body: `const xs: number[] = [1, 2, 3]; let t = 0; for (const x of xs) t += x; return ("" + (t));` },

  "no-delete": { body: `const o: { a?: number; b: number } = { a: 1, b: 2 }; delete o.a; return ("" + (o.a === undefined));` },
  "no-for-in": { body: `const o: { a: number; b: number } = { a: 1, b: 2 }; const ks: string[] = []; for (const k in o) ks.push(k); return ks.join(",");` },
  "no-prototype-assignment": { top: `class W { name(): string { return "a"; } }`, body: `(W.prototype as any).name = () => "b"; return new W().name();` },
  "no-extend-native": { body: `(Array.prototype as any).tccHelper = () => 7; return ("" + (([] as any).tccHelper()));` },
  "no-extend-native#replace": { body: `(Array.prototype as any).at = () => 42; return "" + [1].at(0);` },
  "no-extend-native#object-prototype": { body: `(Object.prototype as any).tccExtra = 7; return "" + ({} as any).tccExtra;` },
  "no-proto": { body: `const base = { greet: "hi" }; const o: { greet?: string; __proto__?: object } = {}; o.__proto__ = base; return ("" + (o.greet));` },
  "no-proto#untyped": { body: `const base = { greet: "hi" }; const o: any = {}; o.__proto__ = base; return "" + o.greet;` },
  "no-proto#literal-instanceof": { body: `const a: any = { __proto__: [] }; return "" + (a instanceof Array);` },
  "no-var": { body: `var v = 1; v += 1; return ("" + (v));` },
  "no-generators": { top: `function* gen(): Generator<number> { yield 1; yield 2; }`, body: `const out: number[] = []; for (const n of gen()) out.push(n); return out.join(",");` },
  "no-bigint": { body: `const b: bigint = 9007199254740993n * 3n; return ("" + (b));` },
  "no-bigint#constructor": { body: `return "" + BigInt(5);` },
  "no-private-fields": { top: `class S { #v = 41; inc(): number { return ++this.#v; } }`, body: `return ("" + (new S().inc()));` },
  "no-global-this": { body: `const g: object = globalThis; return g === undefined ? "missing" : "present";` },
  "no-dynamic-import": { body: `return typeof import("./probe-dep.ts");` },
  "no-es-modules": { top: `export const shared: number = 1;`, body: `return "" + shared;` },
  "no-namespaces": { top: `namespace Shapes { export interface Point { x: number } }`, body: `const p: Shapes.Point = { x: 3 }; return "" + p.x;` },
  "no-async-functions": { top: `async function one(): Promise<number> { return 1; }`, body: `const p: Promise<number> = one(); return p === undefined ? "missing" : "called";` },
  "no-promises": { body: `const p = Promise.resolve(1); return p === undefined ? "missing" : "made";` },
  "no-map-set": { body: `const m = new Map<string, number>(); m.set("a", 1); return "" + m.get("a");` },
  "no-map-set#set": { body: `const s = new Set<number>(); s.add(2); s.add(2); return "" + s.size;` },
  "no-date": { body: `const t: number = Date.now(); return t > 0 ? "ok" : "bad";` },
  "no-new-target": { top: `class B { kind: string; constructor() { this.kind = new.target === B ? "base" : "sub"; } }`, body: `return new B().kind;` },
  "no-arguments": { top: `function count(a: number, b: number): number { return arguments.length + a - b; }`, body: `return ("" + (count(2, 2)));` },
  "no-standalone-this": { top: `function who(): string { return this === undefined ? "unbound" : "bound"; }`, body: `return who();` },
  "no-angle-bracket-cast": { body: `const u: any = 5; return ("" + (<number>u + 1));` },
  "no-double-assertion": { body: `const n = ("x" as any) as number; return ("" + (n + 1));` },
  "no-function-type-members": { top: `interface H { f(): number }`, body: `const o: H = { f: () => 2 }; return ("" + (o.f()));` },
  "no-ts-suppressions": { body: `// @ts-ignore\nconst n: number = "x"; return ("" + (n));` },
  "no-in-operator": { body: `const o: { a: number } = { a: 1 }; return ("" + ("a" in o));` },
  "no-function-expressions": { body: `const f = function (): string { return "fe"; }; return f();` },
  "no-class-expressions": { body: `const C = class { v(): string { return "ce"; } }; return new C().v();` },
  "require-constructor-for-field-initializers": { top: `class F { x: number = 5; }`, body: `return "" + new F().x;` },
  "no-index-signatures": { top: `interface Bag { [key: string]: number }`, body: `const b: Bag = { x: 1 }; return ("" + (b["x"]));` },
  "no-intersection-types": { top: `type AB = { a: number } & { b: number };`, body: `const v: AB = { a: 1, b: 2 }; return ("" + (v.a + v.b));` },
  "no-conditional-types": { top: `type Str<T> = T extends string ? "s" : "n";`, body: `const v: Str<"x"> = "s"; return v;` },
  "no-mapped-types": { top: `type Flags<T> = { [K in keyof T]: boolean };`, body: `const f: Flags<{ a: number }> = { a: true }; return ("" + (f.a));` },
  "no-destructuring-assignment": { body: `let a = 1; let b = 2; [a, b] = [b, a]; return ("" + (a)) + ("" + (b));` },
  "no-comma-operator": { body: `let a = 0; const b = (a++, a + 1); return ("" + (b));` },
  "no-void-operator": { top: `function two(): number { return 2; }`, body: `const v = void two(); return v === undefined ? "undefined" : "value";` },
  "no-definite-assignment": { top: `class L { v!: number; init(): L { this.v = 3; return this; } }`, body: `return ("" + (new L().init().v));` },
  "no-unknown": { body: `const u: unknown = "uk"; return typeof u === "string" ? u : "";` },

  "no-proxy": { body: `const o: object = {}; const p = new Proxy(o, {}); return typeof p;` },
  "no-reflect": { body: `const o = { a: 1 }; return "" + Reflect.has(o, "a");` },
  "no-eval": { body: `return "" + eval("1 + 1");` },
  "no-eval#function-constructor": { body: `const f = new Function("return 3") as () => number; return "" + f();` },
  "no-property-descriptors": { body: `const o: { x?: number } = {}; Object.defineProperty(o, "x", { value: 4 }); return "" + o.x;` },
  "no-prototype-apis": { body: `const base = { greet: "hi" }; const o: any = {}; Object.setPrototypeOf(o, base); return "" + o.greet;` },
  "no-symbols": { body: `const s: symbol = Symbol("k"); return s.toString();` },
  "no-weak-collections": { body: `const w = new WeakMap<object, number>(); const k = {}; w.set(k, 1); return ("" + (w.get(k)));` },
  "no-weak-collections#weak-set": { body: `const s = new WeakSet<object>(); const k = {}; s.add(k); return "" + s.has(k);` },
  "no-weak-collections#weak-ref": { body: `const k = { v: 5 }; const r = new WeakRef(k); return "" + (r.deref() === k);` },
  "no-dynamic-regexp": { body: `const src = "a+"; const r = new RegExp(src); return ("" + (r.test("aaa")));` },
  "no-thenable-resolve": { top: `const nested: Promise<number> = new Promise<number>((res) => res(Promise.resolve(1)));`, body: `return "settled";` },
  "no-thenable-resolve#async-return": { top: `async function inner(): Promise<number> { return 1; } async function outer(): Promise<number> { return inner(); }`, body: `const p: Promise<number> = outer(); return p === undefined ? "missing" : "made";` },
  "no-thenable-resolve#then-return": { body: `const p: Promise<number> = Promise.resolve(1).then(() => Promise.resolve(2)); return p === undefined ? "missing" : "made";` },
  "no-promise-constructor": { body: `const p: Promise<number> = new Promise<number>((res) => res(1)); return p === undefined ? "missing" : "made";` },
  "no-json-reviver-or-indent": { body: `const v = JSON.parse('{"a":1}', (_k: string, x: any) => x) as { a: number }; return JSON.stringify(v, null, 2);` },
  "no-string-from-char-code": { body: `return String.fromCharCode(72) + String.fromCharCode(105);` },
  "no-for-of-iterables": { body: `const m = new Map<string, number>([["a", 1]]); const ks: string[] = []; for (const [k] of m) ks.push(k); return ks.join(",");` },
  "no-host-apis": { body: `console.log("host"); return "ok";` },

  "no-any": { body: `const a: any = { n: 4 }; return ("" + (a.n));` },
  "no-unsafe-access": { body: `const a: any = { f: () => "called" }; return a.f();` },
  "no-throw-non-error": { body: `try { throw "boom"; } catch (e) { return ("" + (e)); }` },
  "require-variant-object-unions": { top: `type U = { kind: "a"; a: number } | { kind: "b"; b: string };`, body: `const u: U = { kind: "a", a: 1 }; return u.kind === "a" ? "A" : "B";` },
  "no-delete-required-property": { body: `const o: { a: number; b: number } = { a: 1, b: 2 }; delete (o as { a?: number }).a; return ("" + (o.b));` },
  "no-bigint-tostring": { body: `const b: bigint = 5n * 3n; return b.toString();` },
  "no-computed-field-access": { top: `class K { a: number; b: number; constructor() { this.a = 1; this.b = 2; } }`, body: `const k = new K(); const key: keyof K = "b"; return ("" + (k[key]));` },

  "no-top-level-side-effects": { top: `let counter: number = 0; function bump(): number { counter++; return counter; } const started: number = bump(); bump();`, body: `return "" + counter + "," + started;` },
  "no-top-level-await": { top: `const ready: number = await Promise.resolve(5);`, body: `return ("" + (ready));` },
  "no-non-erasable-syntax": { top: `enum Color { Red, Green }`, body: `return ("" + (Color.Green));` },
  "require-explicit-export-types": { top: `export const inferred = [1, 2].map((n) => n * 2);`, body: `return inferred.join(",");` },
};

/**
 * Render a probe as a complete TypeScript program that prints its result.
 *
 * @param {{ top?: string, body: string }} probe - Probe definition.
 * @returns {string} Program source.
 */
export function render(probe) {
  return `${probe.top ?? ""}\nfunction probe(): string {\n  ${probe.body}\n}\nconsole.log(probe());\n`;
}
