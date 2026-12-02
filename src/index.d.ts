import type { ESLint, Linter } from "eslint";

/** A compiler target or preset, one per file in configs/. */
export type ConfigName = "arkts" | "perry" | "perry-wit" | "porffor" | "portable" | "scriptc" | "sts" | "typescriptcompiler";

/** Rule severity, as in ESLint. */
export type Severity = "error" | "warn" | "off";

/** One ESLint flat config per compiler target and preset. */
export declare const configs: Record<ConfigName, Linter.Config>;

/**
 * One config for several targets or presets, keeping the strictest severity of every rule.
 * Prefer it to listing configs, where a later one can weaken an earlier one.
 */
export declare function combine(...names: ConfigName[]): Linter.Config;

/** The plugin (`aotlint/*` rules), for building custom configs. */
export declare const plugin: ESLint.Plugin;

/** Build a flat config from registry rule names, with the TypeScript parser and type information. */
export declare function config(name: string, rules: Map<string, Severity>): Linter.Config;

/** Translate registry rule names into ESLint rule IDs. */
export declare function eslintRules(rules: Map<string, Severity>): Linter.RulesRecord;

declare const tcc: {
  plugin: ESLint.Plugin;
  configs: Record<ConfigName, Linter.Config>;
  combine: typeof combine;
};
export default tcc;
