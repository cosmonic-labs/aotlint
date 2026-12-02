/**
 * Compile every probe with real compilers and record what each one accepts, rejects or
 * miscompiles. Results are the evidence a target profile should be built from.
 *
 *   node generate/run.mjs --expected                 run probes under Node only (validates the probes)
 *   node generate/run.mjs [compiler...]               compile and run with the compilers in compilers.json
 *   node generate/run.mjs --only a,b [compiler...]    rerun only these probes, updating existing results
 *   node generate/run.mjs --profiles                  regenerate configs/ from existing results (no compilers)
 *
 * Writes generate/results/<compiler>.json, regenerates configs/<compiler>.json from it, and prints a
 * rule-by-compiler table.
 */
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { probes, render } from "./probes.mjs";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const ROOT = join(HERE, "..");
const WORK = join(HERE, ".work");
const args = process.argv.slice(2);

/**
 * Run a shell command with a timeout, capturing status and combined output.
 *
 * @param {string} command - Shell command.
 * @param {string} cwd - Working directory.
 * @returns {{ ok: boolean, output: string }} Exit success and output (truncated).
 */
function sh(command, cwd) {
  try {
    const output = execSync(command, { cwd, encoding: "utf8", timeout: 120_000, stdio: ["ignore", "pipe", "pipe"] });
    return { ok: true, output: output.trim() };
  } catch (error) {
    return { ok: false, output: `${error.stdout ?? ""}${error.stderr ?? ""}`.trim().slice(0, 600) };
  }
}

/**
 * Write a probe and its dependency module into a fresh directory.
 *
 * @param {string} dir - Target directory.
 * @param {{ top?: string, body: string }} probe - Probe definition.
 * @returns {string} Path to the probe source.
 */
function writeProbe(dir, probe) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "probe-dep.ts"), `export const dep: number = 1;\n`);
  writeFileSync(join(dir, "probe.ts"), render(probe));
  return join(dir, "probe.ts");
}

// ---- --profiles: regenerate configs/ from existing results, without compilers -------

if (args.includes("--profiles")) {
  for (const file of readdirSync(join(HERE, "results"))) {
    const name = file.replace(/\.json$/, "");
    updateProfile(name, JSON.parse(readFileSync(join(HERE, "results", file), "utf8")));
    console.log(`configs/${name}.json updated`);
  }
  process.exit(0);
}

// ---- Expected output: Node runs each probe as TypeScript --------------------------

const expected = {};
for (const [id, probe] of Object.entries(probes)) {
  const dir = join(WORK, "node", id.replace("#", "--"));
  writeProbe(dir, probe);
  // Transpile without type checking (enums and other non-erasable syntax included), then run.
  const tsc = `node ${join(HERE, "..", "node_modules", "typescript", "bin", "tsc")}`; // not .bin/tsc, see tests/run.mjs
  const built = sh(`${tsc} --ignoreConfig --noCheck --target es2022 --module nodenext --rewriteRelativeImportExtensions --outDir js probe.ts probe-dep.ts`, dir);
  const result = built.ok ? sh(`node js/probe.js`, dir) : built;
  expected[id] = result.ok ? result.output : `NODE ERROR: ${result.output.split("\n").find((l) => /Error/.test(l)) ?? result.output}`;
}

if (args.includes("--expected")) {
  for (const [id, out] of Object.entries(expected)) console.log(`${id.padEnd(8)} ${out}`);
  process.exit(Object.values(expected).some((o) => o.startsWith("NODE ERROR")) ? 1 : 0);
}

// ---- Profiles: configs/<compiler>.json is generated from its results ---------------------

/**
 * Rewrite a compiler's profile (configs/<name>.json) from its results. A rule is required when any of its probes
 * ("<rule>" or "<rule>#<variant>") is rejected, or compiles but prints something different from
 * Node. Compilers whose output is not run are marked "compiled": a semantic difference would go
 * unnoticed there.
 *
 * @param {string} name - Compiler name (configs/<name>.json).
 * @param {{ version: string, results: Record<string, any> }} result - Results of every probe.
 */
function updateProfile(name, result) {
  if (!result.results.control?.compiled) throw new Error(`${name}: control probe failed, setup is broken`);
  const targetPath = join(ROOT, "configs", `${name}.json`);
  const target = JSON.parse(readFileSync(targetPath, "utf8"));

  const rules = {};
  const evidence = {};
  let ran = false;
  for (const [id, entry] of Object.entries(result.results)) {
    if (id === "control") continue;
    if (entry.matches !== undefined) ran = true;
    const [rule, variant] = id.split("#");
    const label = variant ? `${variant}: ` : "";
    let finding = null;
    if (!entry.compiled) finding = `${label}rejected: ${entry.message.replace(/\s+/g, " ").slice(0, 160)}`;
    else if (entry.matches === false) finding = `${label}compiles but prints ${JSON.stringify(entry.output)} where Node prints ${JSON.stringify(entry.expected)}`;
    if (finding) {
      rules[rule] = "error";
      evidence[rule] = evidence[rule] ? `${evidence[rule]} | ${finding}` : finding;
    }
  }

  const updated = {
    generated: true, // written by generate/run.mjs; do not edit by hand
    name: target.name,
    source: target.source,
    status: ran ? "verified" : "compiled",
    verifiedWith: result.version,
    rules,
    evidence, // raw results: generate/results/<name>.json
  };
  // Notes only for rules the profile still requires; others went stale when the evidence changed.
  const notes = Object.fromEntries(Object.entries(target.notes ?? {}).filter(([rule]) => rule in rules));
  if (Object.keys(notes).length > 0) updated.notes = notes;
  writeFileSync(targetPath, JSON.stringify(updated, null, 2) + "\n");
}

// ---- Compile and run with each compiler --------------------------------------------

const config = JSON.parse(readFileSync(join(HERE, "compilers.json"), "utf8"));
const onlyIndex = args.indexOf("--only");
const only = onlyIndex >= 0 ? new Set(args[onlyIndex + 1].split(",")) : null;
const wanted = args.filter((a, i) => !a.startsWith("--") && (onlyIndex < 0 || i !== onlyIndex + 1));
const compilers = Object.keys(config).filter((name) => !name.startsWith("_") && (wanted.length === 0 || wanted.includes(name)));
mkdirSync(join(HERE, "results"), { recursive: true });

const table = {};
for (const name of compilers) {
  const fill = (template, vars) => template.replace(/\{(\w+)\}/g, (_, key) => vars[key] ?? `{${key}}`);
  const base = { root: ROOT, here: HERE };
  const version = sh(fill(config[name].version, base), HERE).output.split("\n")[0];
  // With --only, start from the previous results and replace just the selected probes.
  const resultFile = join(HERE, "results", `${name}.json`);
  const results = only && existsSync(resultFile) ? JSON.parse(readFileSync(resultFile, "utf8")).results : {};

  for (const [id, probe] of Object.entries(probes)) {
    if (only && !only.has(id)) continue;
    const dir = join(WORK, name, id.replace("#", "--")); // "#" would start a URL fragment in file:// paths
    const src = writeProbe(dir, probe);
    const vars = { ...base, src, out: join(dir, "probe-out"), dir };
    const compiled = sh(fill(config[name].compile, vars), dir);
    const entry = { compiled: compiled.ok, expected: expected[id] };
    // Keep results machine-independent: drop this checkout's work-directory paths from messages.
    const clean = (text) => text.replaceAll(`${dir}/`, "").replaceAll(`${ROOT}/`, "");
    if (!compiled.ok) {
      entry.message = clean(compiled.output);
    } else if (config[name].run !== null) {
      const ran = sh(fill(config[name].run, vars), dir);
      entry.output = ran.ok ? ran.output : `RUN ERROR: ${clean(ran.output)}`;
      entry.matches = ran.ok && ran.output === expected[id];
    }
    results[id] = entry;
  }

  const result = { compiler: name, version, date: new Date().toISOString(), results };
  writeFileSync(resultFile, JSON.stringify(result, null, 2) + "\n");
  updateProfile(name, result);
  table[name] = results;
}

// ---- Summary: R = rejected, D = compiled but differs from Node, ok = same as Node ----

const width = Math.max(...Object.keys(probes).map((id) => id.length)) + 2;
console.log(`${"rule".padEnd(width)}${compilers.map((c) => c.padEnd(12)).join("")}`);
for (const id of Object.keys(probes)) {
  if (only && !only.has(id)) continue;
  const cells = compilers.map((c) => {
    const r = table[c][id];
    return (!r.compiled ? "R" : r.matches === undefined ? "C" : r.matches ? "ok" : "D").padEnd(12);
  });
  console.log(`${id.padEnd(width)}${cells.join("")}`);
}
console.log("\nR = rejected at compile time, D = compiled but output differs from Node, ok = same as Node,\nC = compiled (not run). A broken 'control' row means the compiler setup is wrong.");
