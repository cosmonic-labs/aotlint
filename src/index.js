/**
 * AOTlint: ESLint configs for TypeScript that must compile on ahead-of-time TypeScript compilers.
 *
 *   // eslint.config.js
 *   import aotlint from "aotlint";
 *   export default [aotlint.combine("perry-wit", "scriptc")];
 *
 * One config per compiler and per preset (configs/*.json), in `configs`. For several, use
 * combine(), which keeps the strictest severity of every rule.
 */
import { readFileSync, readdirSync } from "node:fs";
import tseslint from "typescript-eslint";
import plugin from "./plugin.js";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const registry = new Map(read("./rules.json").rules.map((rule) => [rule.name, rule]));
const RANK = { off: 0, warn: 1, error: 2 };

// Every config by name (configs/*.json). Presets extend other configs by name.
const profiles = new Map(
  readdirSync(new URL("../configs/", import.meta.url)).map((file) => [file.replace(/\.json$/, ""), read(`../configs/${file}`)]),
);

/**
 * Collect a config's rules, including everything it extends; the strictest severity wins.
 *
 * @param {string} name - Config name.
 * @param {string[]} [stack] - Names being resolved, to detect cycles.
 * @returns {Map<string, string>} Rule name to severity.
 */
function collect(name, stack = []) {
  const profile = profiles.get(name);
  if (!profile) throw new Error(`aotlint: unknown config ${name}`);
  if (stack.includes(name)) throw new Error(`aotlint: extends cycle ${[...stack, name].join(" -> ")}`);
  const rules = new Map();
  const add = (rule, severity) => {
    if (!registry.has(rule)) throw new Error(`aotlint: ${name} uses unknown rule ${rule}`);
    if (RANK[severity] > RANK[rules.get(rule) ?? "off"]) rules.set(rule, severity);
  };
  for (const parent of profile.extends ?? []) for (const [rule, severity] of collect(parent, [...stack, name])) add(rule, severity);
  for (const [rule, severity] of Object.entries(profile.rules ?? {})) add(rule, severity);
  return rules;
}

/**
 * Turn rule names into the ESLint rules config: every rule is `aotlint/<name>`.
 *
 * @param {Map<string, string>} rules - Rule name to severity.
 * @returns {Record<string, string>} ESLint rules config.
 */
export function eslintRules(rules) {
  return Object.fromEntries([...rules].map(([name, severity]) => [`aotlint/${name}`, severity]));
}

/**
 * Build a flat config enabling the given rules, with the TypeScript parser and type information.
 *
 * @param {string} name - Config name shown by ESLint's config inspector.
 * @param {Map<string, string>} rules - Rule name to severity.
 * @returns {object} ESLint flat config object.
 */
export function config(name, rules) {
  return {
    name: `aotlint/${name}`,
    files: ["**/*.{ts,tsx,mts,cts}"],
    plugins: { aotlint: plugin },
    languageOptions: { parser: tseslint.parser, parserOptions: { projectService: true } },
    rules: eslintRules(rules),
  };
}

export const configs = Object.fromEntries([...profiles.keys()].map((name) => [name, config(name, collect(name))]));

/**
 * One config for several compilers or presets, keeping the strictest severity of every rule.
 *
 * Listing configs in eslint.config.js lets a later one override an earlier one rule by rule, so
 * a compiler that only warns would weaken another's error. combine() avoids that, and the result
 * does not depend on argument order.
 *
 * @param {...string} names - Config names, e.g. combine("perry-wit", "arkts").
 * @returns {object} ESLint flat config object.
 */
export function combine(...names) {
  const rules = new Map();
  for (const name of names) {
    for (const [rule, severity] of collect(name)) {
      if (RANK[severity] > RANK[rules.get(rule) ?? "off"]) rules.set(rule, severity);
    }
  }
  return config(names.join("+"), rules);
}

export { plugin };
export default { plugin, configs, combine };
