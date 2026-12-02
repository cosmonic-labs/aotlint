/**
 * Run Static TypeScript (Microsoft MakeCode, pxt) for the probe harness, targeting micro:bit.
 *
 *   node sts.mjs version
 *   node sts.mjs compile <probe.ts>   build the probe as a pxt project (compiles to an ARM .hex)
 *   node sts.mjs run <probe.ts>       run it in pxt's headless simulator, printing console output
 *
 * pxt's CLI finds its target by walking up from the working directory, so this calls mainCli()
 * with the pxt-microbit package directly while the probe's project is the working directory.
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const TARGET = dirname(require.resolve("pxt-microbit/package.json"));
const PXT = require.resolve("pxt-core/built/pxt.js");
const [command, src] = process.argv.slice(2);

/**
 * Run a pxt CLI command in a project directory, in a child process (pxt calls process.exit).
 *
 * @param {string} cwd - pxt project directory.
 * @param {string[]} args - CLI arguments.
 * @returns {string} Combined output.
 */
function pxt(cwd, args) {
  const script = `require(${JSON.stringify(PXT)}).mainCli(${JSON.stringify(TARGET)}, ${JSON.stringify(args)})`;
  return execFileSync(process.execPath, ["-e", script], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 120_000 });
}

/**
 * Create the probe's pxt project next to the probe and install the target's core package.
 *
 * @param {string} probe - Probe source path.
 * @returns {string} Project directory.
 */
function project(probe) {
  const dir = join(dirname(probe), "sts");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "pxt.json"), JSON.stringify({ name: "probe", version: "0.0.0", dependencies: { core: "*" }, files: ["main.ts"] }));
  copyFileSync(probe, join(dir, "main.ts"));
  pxt(dir, ["install"]);
  return dir;
}

try {
  if (command === "version") {
    const version = (pkg) => JSON.parse(readFileSync(require.resolve(`${pkg}/package.json`), "utf8")).version;
    console.log(`pxt-core ${version("pxt-core")} / pxt-microbit ${version("pxt-microbit")}`);
  } else if (command === "compile") {
    pxt(project(src), ["build"]);
  } else if (command === "run") {
    // The simulator prints each console.log line as "LOG: <text>".
    const output = pxt(project(src), ["run"]);
    const logs = output.split("\n").filter((line) => line.startsWith("LOG: ")).map((line) => line.slice(5));
    console.log(logs.join("\n"));
  } else {
    throw new Error(`unknown command ${command}`);
  }
} catch (error) {
  process.stderr.write(`${error.stdout ?? ""}${error.stderr ?? error.message}`);
  process.exit(1);
}
