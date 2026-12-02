/**
 * Run perry-wit for the probe harness. The compiler is a jco-transpiled Wasm component used through
 * its JS API; its output is a WASI 0.3 component, which jco transpiles again so Node can run it.
 *
 *   node perry-wit.mjs version
 *   node perry-wit.mjs compile <probe.ts> <out.wasm>   exits 1 with the diagnostic when rejected
 *   node perry-wit.mjs run <out.wasm>                  calls the component's probe() and prints it
 *
 * perry-wit compiles modules against a WIT world rather than scripts, so the probe is rewritten to
 * export `probe()` for a one-function world instead of logging its result.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { compile, CompileError } from "perry-wit";

// Import the common WASI capabilities so a missing import is never mistaken for a rejected
// construct. The export is async, so top-level await (module initialization) is allowed.
const WORLD = `package aotlint:probe@0.1.0;
world probe {
  import wasi:clocks/system-clock@0.3.0;
  import wasi:clocks/monotonic-clock@0.3.0;
  import wasi:random/random@0.3.0;
  import wasi:cli/stdout@0.3.0;
  import wasi:cli/stderr@0.3.0;
  export probe: async func() -> string;
}
`;

/**
 * Compile a probe into a WASI 0.3 component.
 *
 * @param {string} src - Probe source path.
 * @param {string} out - Component output path.
 */
async function compileProbe(src, out) {
  const program = readFileSync(src, "utf8")
    .replace("function probe(): string", "export async function probe(): Promise<string>")
    .replace("console.log(probe());\n", "");
  const { component } = await compile({
    source: { path: "src/probe.ts", contents: program },
    modules: { "src/probe-dep.ts": readFileSync(join(dirname(src), "probe-dep.ts"), "utf8") },
    wit: WORLD,
  });
  writeFileSync(out, component);
}

/**
 * Transpile a component with jco, import it, and print what probe() returns.
 *
 * @param {string} component - Component path.
 */
async function runProbe(component) {
  const outDir = join(dirname(component), "jco");
  const jco = new URL("../node_modules/.bin/jco", import.meta.url).pathname;
  execFileSync(jco, ["transpile", component, "-o", outDir, "--name", "probe", "--quiet"], { stdio: ["ignore", "ignore", "inherit"] });
  const { probe } = await import(pathToFileURL(join(outDir, "probe.js")).href);
  console.log(await probe());
}

const [command, path, out] = process.argv.slice(2);
try {
  if (command === "version") console.log(createRequire(import.meta.url)("perry-wit/package.json").version);
  else if (command === "compile") await compileProbe(path, out);
  else if (command === "run") await runProbe(path);
  else throw new Error(`unknown command ${command}`);
} catch (error) {
  console.error(error instanceof CompileError ? error.message : String(error));
  process.exit(1);
}
