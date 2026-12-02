/**
 * Run TypeScriptCompiler (tslang) for the probe harness. It ships Linux x64 and Windows builds only,
 * so on other hosts it runs in an x86_64 Ubuntu container with the project mounted at the same path.
 *
 *   node tslang.mjs version
 *   node tslang.mjs compile <probe.ts> <out.o>   compile check (object file, no linking)
 *   node tslang.mjs run <probe.ts>               compile and run with --emit=jit, printing stdout
 *
 * Expects the release unpacked in generate/.tools/tslang (see README).
 */
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
const TSLANG = `${ROOT}/generate/.tools/tslang/tslang`;
const CONTAINER = "aotlint-tslang";

/**
 * Run docker with the given arguments.
 *
 * @param {string[]} args - docker arguments.
 * @param {{ inherit?: boolean }} [options] - Pass output through instead of capturing it.
 * @returns {string} stdout.
 */
const docker = (args, options = {}) =>
  execFileSync("docker", args, { encoding: "utf8", stdio: options.inherit ? "inherit" : ["ignore", "pipe", "pipe"] });

/** Start the container on first use; tslang's JIT runtime needs libcurl. */
function ensureContainer() {
  try {
    if (docker(["inspect", "-f", "{{.State.Running}}", CONTAINER]).trim() === "true") return;
    docker(["start", CONTAINER]);
    return;
  } catch {
    // Not created yet.
  }
  docker(["run", "-d", "--name", CONTAINER, "--platform", "linux/amd64", "-v", `${ROOT}:${ROOT}`, "-w", ROOT, "ubuntu:24.04", "sleep", "infinity"]);
  docker(["exec", CONTAINER, "sh", "-c", "apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq libcurl4t64"]);
}

const [command, src, out] = process.argv.slice(2);
ensureContainer();
const exec = (...args) => docker(["exec", CONTAINER, TSLANG, ...args]);

try {
  if (command === "version") console.log(exec("--version").match(/tslang version (\S+)/)?.[1] ?? "unknown");
  else if (command === "compile") exec("--emit=obj", src, "-o", out);
  else if (command === "run") process.stdout.write(exec("--emit=jit", src));
  else throw new Error(`unknown command ${command}`);
} catch (error) {
  process.stderr.write(`${error.stdout ?? ""}${error.stderr ?? error.message}`);
  process.exit(1);
}
