# AOTlint

Lint rules for TypeScript that is compiled ahead of time.

Ahead-of-time (AOT) TypeScript compilers turn TypeScript into native code or WebAssembly without
shipping a JavaScript engine. To do that, each one accepts a subset of the language. Code that runs
fine on Node can be rejected, or worse, compile and silently behave differently.

This hits libraries hardest. A library's author usually never runs an AOT compiler; the people who
depend on it do, and they find out when their build breaks, then file an issue or patch around it.
AOTlint is a set of ESLint rules, one per construct that AOT compilers struggle with, so a library
catches most of these problems before anyone runs an AOT compiler on it.

**[RULES.md](RULES.md) lists every rule**, what it restricts, a workaround, and which compilers
need it.

## Quickstart

```sh
npm install --save-dev aotlint eslint typescript-eslint typescript@6
```

Pick a ready-made set for the compilers you target:

```js
// eslint.config.js
import aotlint from "aotlint";

export default [aotlint.combine("perry-wit", "scriptc")];
```

Or `aotlint.configs.portable` for code that should compile almost anywhere. Then:

```sh
npx eslint .
```

The rules use type information, so the project needs a `tsconfig.json`.

## The rules

Every rule is `aotlint/<name>` and covers one construct: `eval`, prototype mutation, `arguments`,
index signatures, non-erasable syntax such as `enum`, and so on. They fall into five groups:
syntax, APIs, types, modules and TypeScript configuration. See [RULES.md](RULES.md) for the full
list; each rule's documentation link in your editor points to its row there.

Rules that reuse an existing ESLint or typescript-eslint rule are re-exported under the `aotlint/`
name, so your own settings for the originals are left alone.

You can enable rules individually, without any set:

```js
// eslint.config.js
import tseslint from "typescript-eslint";
import { plugin } from "aotlint";

export default [
  {
    files: ["**/*.{ts,tsx,mts,cts}"],
    plugins: { aotlint: plugin },
    languageOptions: { parser: tseslint.parser, parserOptions: { projectService: true } },
    rules: {
      "aotlint/no-eval": "error",
      "aotlint/no-prototype-assignment": "error",
    },
  },
];
```

Or start from a set and adjust it:

```js
export default [
  aotlint.configs.portable,
  { files: ["**/*.{ts,tsx,mts,cts}"], rules: { "aotlint/no-es-modules": "error" } },
];
```

## Compiler sets

For convenience, AOTlint ships ready-made sets of rules for some common compilers. Other compilers
can be targeted by picking rules directly. Most sets are generated from evidence:
small probe programs are compiled with that compiler and run, and their output is compared with
Node. A rule is in the set when the compiler rejects one of its probes or prints something
different. Each `configs/<compiler>.json` records the compiler version and the evidence for every
rule.

| Set | Compiler | Basis |
|---|---|---|
| `perry` | [Perry](https://github.com/PerryTS/perry) | probes, 0.5.1665 |
| `perry-wit` | [perry-wit](https://github.com/ahirner/perry-wit) | probes, 0.2.4 |
| `porffor` | [Porffor](https://github.com/CanadaHonk/porffor) | probes, alpha 27 |
| `scriptc` | [scriptc](https://scriptc.dev) | probes, 0.4.17 |
| `typescriptcompiler` | [TypeScriptCompiler](https://github.com/ASDAlexander77/TypeScriptCompiler) | probes, v0.0-pre-alpha141 |
| `sts` | [Static TypeScript](https://makecode.com/language) (Microsoft MakeCode) | probes, pxt-core 13.3.2 |
| `arkts` | [ArkTS](https://github.com/openharmony/docs/blob/master/en/application-dev/quick-start/typescript-to-arkts-migration-guide.md) | documentation only |
| `portable` | all of the above except Static TypeScript | union |

To target several compilers, use `combine()`. It keeps the strictest severity of every rule. Listing
sets one after another instead lets a later one weaken an earlier one.

**Not in `portable`:** Static TypeScript compiles a teaching-oriented subset for microcontrollers
(no ES modules, `Promise`, `Map` or `Date`), which most general code cannot meet. Use
`combine("portable", "sts")` to include it.

**ArkTS** is in `portable`, but its compiler isn't distributed as a standalone tool, so its rules
come from the migration guide and have not been tested.

**[Static Hermes](https://github.com/facebook/hermes)** is planned, to be added after its next
release.

**Opt-in rules:** `no-es-modules`, `no-async-functions`, `no-promises`, `no-map-set` and `no-date`
are in no general set because almost every project uses those constructs. Static TypeScript needs
them, and any project can enable them.

Compiler authors are welcome to maintain the set for their compiler.

## Requirements

- ESLint 9 or 10
- typescript-eslint 8
- TypeScript 6.x or older. typescript-eslint 8 does not support TypeScript 7 yet, which is npm's
  `latest`, so install `typescript@6`. TypeScript 7.1 and later will work once typescript-eslint
  supports them.

## Development

```sh
npm install
npm test                           # prove every rule against tests/*.ts; checks RULES.md is current
npm run docs                       # regenerate RULES.md
node generate/run.mjs              # compile and run the probes with every compiler, update configs/
node generate/run.mjs --only a,b   # rerun selected probes
node generate/run.mjs --expected   # check the probes under Node
node generate/run.mjs --profiles   # regenerate configs/ from saved results, without compilers
```

```
src/rules.json    every rule: name, category, why, example, and how it is enforced
src/plugin.js     the rules ESLint and typescript-eslint lack
src/index.js      turns configs/*.json into ESLint flat configs; combine()
configs/*.json    one set per compiler (generated) plus portable
generate/         probes and compiler runners (run.mjs), RULES.md generator (docs.mjs)
tests/            fixtures whose `// expect:` markers prove every rule
```

A rule's `enforce.kind` says where its logic lives: `pattern` (banned globals or a selector in
`rules.json`), `custom` or `typed` (`plugin.js`, the latter using the type checker), or `eslint` /
`typescript-eslint` (an existing rule re-exported).

Most compilers are devDependencies. Two need extra setup:

- **TypeScriptCompiler** ships Linux x64 and Windows builds only. `generate/tslang.mjs` runs it in
  an x86_64 Ubuntu container through Docker. Unpack the release into `generate/.tools/tslang`:
  `gh release download <tag> --repo ASDAlexander77/TypeScriptCompiler --pattern '*ubuntu-24.04-x64.tar.gz'`
- **Static TypeScript** runs through `pxt-core` and `pxt-microbit`; install with
  `PUPPETEER_SKIP_DOWNLOAD=1`. Each probe is built as a micro:bit project and run in pxt's headless
  simulator.

A probe tests one form of a construct, so an accepted probe shows that the common case works, not
every variant. A rule can have several probes (`<rule>#<variant>` in `generate/probes.mjs`).

## License

[Apache 2.0](LICENSE)
