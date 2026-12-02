/**
 * Prove every rule in the registry against the fixtures in tests/*.ts.
 *
 * Fixtures use one marker style: `// expect: <rule ids>` lists exactly the diagnostics a line must
 * produce (e.g. `expect: aotlint/no-delete no-var`); unmarked lines must be clean.
 *
 * Fixtures are linted with every rule enabled, so each line must trip only the rules it is about.
 * A fixture whose first line is `// rules: a, b` is linted with only those rules instead. Its rules
 * are left out everywhere else: they are pervasive (e.g. no-es-modules flags every `export`).
 */
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { combine, config, configs } from "../src/index.js";
import { render } from "../generate/docs.mjs";

// Paths below are relative to the project root.
process.chdir(fileURLToPath(new URL("..", import.meta.url)));

const registry = JSON.parse(readFileSync("src/rules.json", "utf8")).rules;
const failures = [];

// ---- Fixtures and the rules each one is linted with -----------------------------------

const fixtures = readdirSync("tests")
  .filter((name) => name.endsWith(".ts"))
  .map((name) => {
    const file = `tests/${name}`;
    const header = readFileSync(file, "utf8").match(/^\/\/ rules: (.*)$/m);
    return { file, scoped: header ? header[1].split(",").map((rule) => rule.trim()) : null };
  });
const scoped = new Set(fixtures.flatMap((f) => f.scoped ?? []));
for (const name of scoped) if (!registry.some((rule) => rule.name === name)) failures.push(`fixtures: unknown rule ${name} in a rules: header`);

const all = config("all", new Map(registry.map((rule) => [rule.name, "error"])));
const ruleSet = (names) => config("fixture", new Map(names.map((name) => [name, "error"])));
const unscoped = registry.map((rule) => rule.name).filter((name) => !scoped.has(name));

// ---- Lint each fixture ----------------------------------------------------------------

const proven = new Set();
for (const fixture of fixtures) {
  const eslint = new ESLint({ overrideConfigFile: true, overrideConfig: [ruleSet(fixture.scoped ?? unscoped)] });
  const [result] = await eslint.lintFiles([fixture.file]);
  const file = fixture.file;

  // Actual diagnostics by line; a message without a rule ID is a parse or rule crash.
  const actual = new Map();
  for (const m of result.messages) {
    if (m.ruleId === null) failures.push(`${file}:${m.line}: ${m.message}`);
    if (!actual.has(m.line)) actual.set(m.line, new Set());
    actual.get(m.line).add(m.ruleId);
  }

  // Expected diagnostics from `expect:` markers.
  const expected = new Map();
  readFileSync(file, "utf8").split("\n").forEach((text, index) => {
    const match = text.match(/expect: (.*)$/);
    if (!match) return;
    const ids = match[1].trim().split(/\s+/);
    expected.set(index + 1, new Set(ids));
    for (const id of ids) proven.add(id);
  });

  // Compare both directions, so missing and unexpected diagnostics both fail.
  for (const line of new Set([...actual.keys(), ...expected.keys()])) {
    const got = [...(actual.get(line) ?? [])].sort().join(" ");
    const want = [...(expected.get(line) ?? [])].sort().join(" ");
    if (got !== want) failures.push(`${file}:${line}\n    expected: ${want || "(none)"}\n    actual:   ${got || "(none)"}`);
  }
}

// ---- Coverage: every rule ID used by the registry is proven by some fixture line -------

for (const id of Object.keys(all.rules)) {
  if (!proven.has(id)) failures.push(`coverage: ${id} has no fixture line`);
}

// ---- combine(): strictest severity wins, independent of order --------------------------

const RANK = { off: 0, warn: 1, error: 2 };
const targets = Object.keys(configs).filter((name) => name !== "portable");
const combined = combine(...targets).rules;
const reversed = combine(...[...targets].reverse()).rules;
if (JSON.stringify(Object.entries(combined).sort()) !== JSON.stringify(Object.entries(reversed).sort())) {
  failures.push("combine: result depends on argument order");
}
for (const name of targets) {
  for (const [id, severity] of Object.entries(configs[name].rules)) {
    if (RANK[combined[id] ?? "off"] < RANK[severity]) failures.push(`combine: ${name}'s ${id} (${severity}) weakened to ${combined[id] ?? "off"}`);
  }
}
// The case that motivated combine(): perry-wit errors on globalThis, ArkTS only warns.
if (combine("perry-wit", "arkts").rules["aotlint/no-global-this"] !== "error") failures.push("combine: arkts's warn weakened perry-wit's error");

// ---- src/index.d.ts lists every config by name --------------------------------------

const declared = readFileSync("src/index.d.ts", "utf8").match(/type ConfigName = ([^;]+);/)[1].match(/"[^"]+"/g).map((n) => n.slice(1, -1)).sort();
const shipped = readdirSync("configs").map((f) => f.replace(/\.json$/, "")).sort();
if (declared.join() !== shipped.join()) failures.push(`src/index.d.ts ConfigName (${declared}) does not match configs/ (${shipped})`);

// ---- RULES.md is generated: fail when it no longer matches the data ------------------

if (readFileSync("RULES.md", "utf8") !== render()) failures.push("RULES.md is out of date: run npm run docs");

if (failures.length > 0) {
  console.log(`${failures.join("\n")}\n\nFAIL: ${failures.length} problem(s)`);
  process.exit(1);
}
console.log(`OK: ${registry.length} rules proven (${Object.keys(all.rules).length} ESLint rule IDs) across ${fixtures.length} fixtures`);
