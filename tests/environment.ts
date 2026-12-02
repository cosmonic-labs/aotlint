// rules: no-es-modules, no-async-functions, no-promises, no-map-set, no-date
// Opt-in rules for very small runtimes. They flag pervasive constructs, so this fixture is linted
// with only these rules. `expect:` lists every diagnostic a line must produce.

import { helper } from "./helper.js"; // expect: aotlint/no-es-modules
export const value: number = helper(); // expect: aotlint/no-es-modules
import legacy = require("./legacy"); // expect: aotlint/no-es-modules

async function load(): Promise<number> { // expect: aotlint/no-async-functions
  return 1;
}

function waitFor(task: () => number): number { // allowed: a callback is not async
  return task();
}

function collections(): number {
  const table = new Map<string, number>(); // expect: aotlint/no-map-set
  const seen = new Set<number>(); // expect: aotlint/no-map-set
  const pending = Promise.resolve(1); // expect: aotlint/no-promises
  const now = Date.now(); // expect: aotlint/no-date
  void [table, seen, pending, now];
  return 0;
}

function typesOnly(table: Map<string, number>, pending: Promise<number>, when: Date): number { // allowed: type references only
  void [table, pending, when];
  return waitFor(() => 0);
}

async function awaited(): Promise<number> { // expect: aotlint/no-async-functions
  const result = await load(); // expect: aotlint/no-async-functions
  return result + collections() + typesOnly(new Map(), Promise.resolve(1), new Date()); // expect: aotlint/no-map-set aotlint/no-promises aotlint/no-date
}

void awaited;
