/**
 * The AOTlint ESLint plugin: every rule in rules.json, under the `aotlint/` namespace.
 *
 *   pattern            generated: banned global names (resolved through scope analysis, so a local
 *                      variable with the same name is fine) and/or an esquery selector
 *   custom             hand-written syntax rules
 *   typed              hand-written rules that use the TypeScript type checker
 *                      (requires typescript-eslint's parserOptions.projectService)
 *   eslint,            existing rules re-exported under the AOTlint name, so every rule has one
 *   typescript-eslint  namespace and a project's own settings for the originals are left alone
 */
import { readFileSync } from "node:fs";
import { builtinRules } from "eslint/use-at-your-own-risk";
import ts from "typescript";
import tseslint from "typescript-eslint";

const registry = JSON.parse(readFileSync(new URL("./rules.json", import.meta.url), "utf8")).rules;
const byName = new Map(registry.map((rule) => [rule.name, rule]));

/**
 * Wrap a create function as an ESLint rule using the registry's metadata.
 *
 * @param {string} name - Rule name.
 * @param {(context: any, report: (node: any) => void) => object} create - Visitor factory.
 * @returns {object} ESLint rule.
 */
function rule(name, create) {
  const entry = byName.get(name);
  return {
    meta: {
      type: "problem",
      docs: { description: entry.title },
      schema: [],
      messages: { violation: `${entry.title}. ${entry.why}` },
    },
    create: (context) => create(context, (node) => context.report({ node, messageId: "violation" })),
  };
}

/**
 * Combine several existing rules into one: their visitors all run, and their messages are kept.
 *
 * @param {string} name - Rule name.
 * @param {object[]} parts - ESLint rules to merge.
 * @returns {object} ESLint rule.
 */
function mergeRules(name, parts) {
  return {
    meta: {
      type: "problem",
      docs: { description: byName.get(name).title },
      schema: [],
      messages: Object.assign({}, ...parts.map((part) => part.meta.messages)),
    },
    create(context) {
      const merged = {};
      for (const visitors of parts.map((part) => part.create(context))) {
        for (const [key, visit] of Object.entries(visitors)) {
          const previous = merged[key];
          merged[key] = previous ? (...args) => (previous(...args), visit(...args)) : visit;
        }
      }
      return merged;
    },
  };
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/**
 * Strip wrappers that do not change which value is meant: TypeScript casts (`as`, `<T>`,
 * `satisfies`, `!`) and optional chains (`a?.b`).
 *
 * @param {any} node - ESTree expression.
 * @returns {any} Innermost expression.
 */
function unwrap(node) {
  while (["TSAsExpression", "TSTypeAssertion", "TSSatisfiesExpression", "TSNonNullExpression", "ChainExpression"].includes(node?.type)) {
    node = node.expression;
  }
  return node;
}

/**
 * A key known without running code: `a.b`, `a["b"]`, ``a[`b`]``.
 *
 * @param {any} key - Property key node.
 * @param {boolean} computed - Whether the key is written in brackets.
 * @returns {string | null} The key, or null when it depends on a value.
 */
function staticKey(key, computed) {
  if (!computed && key.type === "Identifier") return key.name;
  if (key.type === "Literal" && (typeof key.value === "string" || typeof key.value === "number")) return String(key.value);
  if (key.type === "TemplateLiteral" && key.expressions.length === 0) return key.quasis[0].value.cooked;
  return null;
}

/**
 * The static property name of a member expression.
 *
 * @param {any} member - MemberExpression.
 * @returns {string | null} Its property name, or null when computed from a value.
 */
const propertyName = (member) => staticKey(member.property, member.computed);

/**
 * Is a node a function boundary?
 *
 * @param {any} node - ESTree node.
 * @returns {boolean} True for function nodes.
 */
const isFunction = (node) => /Function(Declaration|Expression)$|^ArrowFunctionExpression$/.test(node.type);

/**
 * Find the variable an identifier refers to.
 *
 * @param {any} context - ESLint rule context.
 * @param {any} identifier - Identifier node.
 * @returns {any} The scope variable, or undefined for an unresolved name.
 */
function variableOf(context, identifier) {
  for (let scope = context.sourceCode.getScope(identifier); scope; scope = scope.upper) {
    const variable = scope.set.get(identifier.name);
    if (variable) return variable;
  }
  return undefined;
}

/**
 * Does an identifier refer to a global (no declaration in the file), not a local of the same name?
 *
 * @param {any} context - ESLint rule context.
 * @param {any} identifier - Identifier node.
 * @returns {boolean} True when the name resolves to nothing declared in the source.
 */
function isGlobal(context, identifier) {
  const variable = variableOf(context, identifier);
  return !variable || variable.defs.length === 0;
}

const GLOBAL_OBJECTS = new Set(["globalThis", "window", "self", "global"]);

/**
 * The global an expression names: `X`, `globalThis.X`, `window.X`, or a local alias `const P = X`.
 *
 * @param {any} context - ESLint rule context.
 * @param {any} expression - Expression to resolve.
 * @returns {string | null} The global's name, or null.
 */
function globalName(context, expression) {
  const node = unwrap(expression);
  if (node?.type === "Identifier") {
    const variable = variableOf(context, node);
    if (!variable || variable.defs.length === 0) return node.name;
    // One level of aliasing: `const R = RegExp`.
    const def = variable.defs[0];
    if (variable.defs.length === 1 && def.node.type === "VariableDeclarator" && def.node.id.type === "Identifier" && def.parent?.kind === "const" && def.node.init) {
      const init = unwrap(def.node.init);
      if (init.type === "Identifier" && init.name !== node.name) return globalName(context, init);
    }
    return null;
  }
  if (node?.type === "MemberExpression" && node.object.type === "Identifier" && GLOBAL_OBJECTS.has(node.object.name) && isGlobal(context, node.object)) {
    return propertyName(node);
  }
  return null;
}

/**
 * Is a node inside an ambient context (`declare` namespace or module, or a .d.ts file), where
 * nothing is emitted?
 *
 * @param {any} context - ESLint rule context.
 * @param {any} node - ESTree node.
 * @returns {boolean} True in ambient code.
 */
function isAmbient(context, node) {
  if (/\.d\.[cm]?ts$/.test(context.filename)) return true;
  return context.sourceCode.getAncestors(node).some((ancestor) => ancestor.type === "TSModuleDeclaration" && ancestor.declare);
}

/**
 * Every assignment target inside a target or pattern (`a`, `[a, b]`, `{ k: a }`, `...a`, `a = 1`).
 *
 * @param {any} target - Assignment target or pattern.
 * @returns {any[]} Leaf targets.
 */
function leafTargets(target) {
  if (!target) return [];
  switch (target.type) {
    case "ArrayPattern":
      return target.elements.flatMap(leafTargets);
    case "ObjectPattern":
      return target.properties.flatMap((p) => leafTargets(p.type === "RestElement" ? p.argument : p.value));
    case "RestElement":
      return leafTargets(target.argument);
    case "AssignmentPattern":
      return leafTargets(target.left);
    default:
      return [target];
  }
}

// ---------------------------------------------------------------------------
// pattern: banned globals and selectors
// ---------------------------------------------------------------------------

/**
 * Is an identifier only used inside a type (`typeof X` in a type annotation)?
 *
 * @param {any} identifier - Identifier node.
 * @returns {boolean} True when the use is type-only.
 */
function inTypeQuery(identifier) {
  for (let node = identifier.parent; node; node = node.parent) {
    if (node.type === "TSTypeQuery") return true;
    if (!node.type.startsWith("TS") && node.type !== "MemberExpression") return false;
  }
  return false;
}

/**
 * Build a rule from a pattern: uses of banned globals (also as `globalThis.X`), and nodes
 * matching a selector.
 *
 * @param {string} name - Rule name.
 * @param {{ globals?: string[], selector?: string }} pattern - What to report.
 * @returns {object} ESLint rule.
 */
function patternRule(name, pattern) {
  return rule(name, (context, report) => {
    const visitors = {};
    if (pattern.selector) visitors[pattern.selector] = report;
    if (pattern.globals) {
      const banned = new Set(pattern.globals);
      visitors["Program:exit"] = (program) => {
        // A global is either unresolved, or a lib-provided variable with no declaration in source
        // (typescript-eslint declares the configured lib's globals). Type-only uses are fine.
        const globalScope = context.sourceCode.getScope(program);
        const references = [...globalScope.through];
        for (const variable of globalScope.variables) {
          if (banned.has(variable.name) && variable.defs.length === 0) references.push(...variable.references);
        }
        for (const reference of references) {
          const id = reference.identifier;
          if (banned.has(id.name) && reference.isValueReference !== false && !inTypeQuery(id)) report(id);
        }
      };
      visitors.MemberExpression = (node) => {
        if (node.object.type === "Identifier" && GLOBAL_OBJECTS.has(node.object.name) && banned.has(propertyName(node)) && isGlobal(context, node.object)) report(node);
      };
    }
    return visitors;
  });
}

// ---------------------------------------------------------------------------
// custom: syntax rules that need more than a selector
// ---------------------------------------------------------------------------

// Built-in constructors whose prototypes compiled code relies on.
const BUILTINS = new Set([
  "Object", "Function", "Array", "String", "Number", "Boolean", "Symbol", "BigInt", "Date", "RegExp",
  "Error", "TypeError", "RangeError", "SyntaxError", "ReferenceError", "EvalError", "URIError", "AggregateError",
  "Map", "Set", "WeakMap", "WeakSet", "WeakRef", "Promise", "Proxy", "ArrayBuffer", "SharedArrayBuffer", "DataView",
  "Int8Array", "Uint8Array", "Uint8ClampedArray", "Int16Array", "Uint16Array", "Int32Array", "Uint32Array",
  "Float32Array", "Float64Array", "BigInt64Array", "BigUint64Array", "Iterator",
]);

/**
 * Find writes to a prototype, looking through casts: assignment, `++`/`--`, destructuring and
 * for-of/for-in targets (`X.prototype.m`, or the whole `X.prototype`), `delete X.prototype.m`, and
 * `Object.assign`/`defineProperty`/`defineProperties`/`setPrototypeOf` on `X.prototype`. Calls
 * `found` with the node to report and the expression `X`.
 *
 * @param {any} context - ESLint rule context.
 * @param {(node: any, owner: any) => void} found - Callback per prototype write.
 * @returns {object} Visitors.
 */
function prototypeWrites(context, found) {
  // For `X.prototype` (possibly cast), return X; otherwise null.
  const prototypeOf = (expression) => {
    const node = unwrap(expression);
    return node?.type === "MemberExpression" && propertyName(node) === "prototype" ? unwrap(node.object) : null;
  };
  // For a written target `X.prototype.m` or `X.prototype`, return X.
  const owner = (target) => {
    const node = unwrap(target);
    if (node?.type !== "MemberExpression") return null;
    return prototypeOf(node.object) ?? prototypeOf(node);
  };
  const check = (report, targets) => {
    for (const target of targets) {
      const x = owner(target);
      if (x) found(report, x);
    }
  };
  const OBJECT_WRITERS = new Set(["assign", "defineProperty", "defineProperties", "setPrototypeOf"]);
  return {
    AssignmentExpression: (node) => check(node, leafTargets(node.left)),
    UpdateExpression: (node) => check(node, [node.argument]),
    "ForOfStatement, ForInStatement": (node) => {
      if (node.left.type !== "VariableDeclaration") check(node.left, leafTargets(node.left));
    },
    "UnaryExpression[operator='delete']"(node) {
      const argument = unwrap(node.argument);
      const x = argument.type === "MemberExpression" ? prototypeOf(argument.object) : null;
      if (x) found(node, x);
    },
    CallExpression(node) {
      const callee = unwrap(node.callee);
      if (callee.type !== "MemberExpression" || globalName(context, callee.object) !== "Object" || !OBJECT_WRITERS.has(propertyName(callee))) return;
      const x = node.arguments[0] ? prototypeOf(node.arguments[0]) : null;
      if (x) found(node, x);
    },
  };
}

/**
 * Is `owner` a variable initialized with an object literal? Its `prototype` is then an ordinary
 * field, not a prototype.
 *
 * @param {any} context - ESLint rule context.
 * @param {any} owner - Expression whose `prototype` is written.
 * @returns {boolean} True for a plain object's field named prototype.
 */
function isPlainObject(context, owner) {
  if (owner.type !== "Identifier") return false;
  const variable = variableOf(context, owner);
  return Boolean(variable?.defs.some((def) => def.node.type === "VariableDeclarator" && def.node.init?.type === "ObjectExpression"));
}

const noPrototypeAssignment = rule("no-prototype-assignment", (context, report) =>
  prototypeWrites(context, (node, owner) => {
    if (!isPlainObject(context, owner)) report(node);
  }),
);

const noExtendNative = rule("no-extend-native", (context, report) =>
  prototypeWrites(context, (node, owner) => {
    if (BUILTINS.has(globalName(context, owner))) report(node);
  }),
);

const noProto = rule("no-proto", (context, report) => ({
  MemberExpression(node) {
    if (propertyName(node) === "__proto__") report(node);
  },
  // `{ __proto__: base }` sets the prototype; `const { __proto__: p } = o` reads it.
  ":matches(ObjectExpression, ObjectPattern) > Property[shorthand=false][computed=false]"(node) {
    if (staticKey(node.key, false) === "__proto__") report(node);
  },
}));

const OBJECT_DESCRIPTOR_APIS = new Set(["defineProperty", "defineProperties", "getOwnPropertyDescriptor", "getOwnPropertyDescriptors"]);
const OBJECT_PROTOTYPE_APIS = new Set(["setPrototypeOf", "getPrototypeOf"]);

/**
 * A rule reporting uses of methods of the global `Object`, however the member is written.
 *
 * @param {string} name - Rule name.
 * @param {(method: string, call: any) => boolean} matches - Whether a method (and its call) is banned.
 * @returns {object} ESLint rule.
 */
function objectMethodRule(name, matches) {
  return rule(name, (context, report) => ({
    MemberExpression(node) {
      if (globalName(context, node.object) !== "Object") return;
      const method = propertyName(node);
      const call = node.parent.type === "CallExpression" && node.parent.callee === node ? node.parent : null;
      if (method !== null && matches(method, call)) report(node);
    },
  }));
}

// Object.create(proto, descriptors) defines properties through descriptors too.
const noPropertyDescriptors = objectMethodRule(
  "no-property-descriptors",
  (method, call) => OBJECT_DESCRIPTOR_APIS.has(method) || (method === "create" && (call?.arguments.length ?? 0) >= 2),
);
const noPrototypeApis = objectMethodRule("no-prototype-apis", (method) => OBJECT_PROTOTYPE_APIS.has(method));

/**
 * Does a string contain an unpaired UTF-16 surrogate?
 *
 * @param {string} text - String value.
 * @returns {boolean} True when a surrogate has no partner.
 */
function hasLoneSurrogate(text) {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) i++;
      else return true;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

const noStringFromCharCode = rule("no-string-from-char-code", (context, report) => ({
  MemberExpression(node) {
    if (globalName(context, node.object) !== "String") return;
    const method = propertyName(node);
    if (method === "fromCharCode") report(node);
    // String.fromCodePoint with a constant surrogate code point produces a lone surrogate.
    if (method === "fromCodePoint" && node.parent.type === "CallExpression") {
      const codes = node.parent.arguments.map((arg) => (arg.type === "Literal" && typeof arg.value === "number" ? arg.value : null));
      if (codes.some((code) => code !== null && code >= 0xd800 && code <= 0xdfff)) report(node.parent);
    }
  },
  Literal(node) {
    if (typeof node.value === "string" && hasLoneSurrogate(node.value)) report(node);
  },
  TemplateElement(node) {
    if (node.value.cooked !== null && hasLoneSurrogate(node.value.cooked)) report(node);
  },
}));

const noDoubleAssertion = rule("no-double-assertion", (context, report) => ({
  "TSAsExpression, TSTypeAssertion"(node) {
    // Look through `!` and `satisfies` between the two assertions: `(x as unknown)! as T`.
    let inner = node.expression;
    while (inner.type === "TSNonNullExpression" || inner.type === "TSSatisfiesExpression") inner = inner.expression;
    if (inner.type === "TSAsExpression" || inner.type === "TSTypeAssertion") report(node);
  },
}));

const noJsonReviverOrIndent = rule("no-json-reviver-or-indent", (context, report) => ({
  CallExpression(node) {
    const callee = unwrap(node.callee);
    if (callee.type !== "MemberExpression" || globalName(context, callee.object) !== "JSON") return;
    const limit = { parse: 1, stringify: 2 }[propertyName(callee)];
    if (limit === undefined) return;
    // A spread argument may supply any number of arguments.
    if (node.arguments.length > limit || node.arguments.some((arg) => arg.type === "SpreadElement")) report(node);
  },
}));

const noPromiseConstructor = rule("no-promise-constructor", (context, report) => ({
  NewExpression(node) {
    if (globalName(context, node.callee) === "Promise") report(node);
  },
}));

const noStandaloneThis = rule("no-standalone-this", (context, report) => ({
  ThisExpression(node) {
    // Walk outwards: arrow functions inherit `this`; the first other function decides. A class
    // field's computed key is evaluated outside the class, so it does not count as the field.
    let child = node;
    for (const ancestor of context.sourceCode.getAncestors(node).reverse()) {
      const inKey = ancestor.key === child;
      child = ancestor;
      if (ancestor.type === "ArrowFunctionExpression") continue;
      if (["PropertyDefinition", "AccessorProperty", "StaticBlock"].includes(ancestor.type) && !inKey) return; // class field or static block
      if (isFunction(ancestor)) {
        if (ancestor.parent?.type !== "MethodDefinition") report(node); // only class methods, constructors, accessors
        return;
      }
    }
    report(node); // module scope
  },
}));

const noArguments = rule("no-arguments", (context, report) => ({
  "Program:exit"() {
    // Every non-arrow function scope has an implicit `arguments` variable with no declaration.
    for (const scope of context.sourceCode.scopeManager.scopes) {
      const variable = scope.type === "function" ? scope.set.get("arguments") : undefined;
      if (variable && variable.defs.length === 0) for (const reference of variable.references) report(reference.identifier);
    }
  },
}));

/**
 * Does a namespace body contain runtime code (TypeScript's "instantiated" namespace)? Types,
 * ambient declarations and type-only nested namespaces do not count.
 *
 * @param {any} body - TSModuleBlock (or a nested TSModuleDeclaration for `namespace A.B`).
 * @returns {boolean} True when the namespace emits JavaScript.
 */
function isInstantiated(body) {
  if (!body) return false;
  if (body.type === "TSModuleDeclaration") return isInstantiated(body.body);
  return body.body.some((statement) => {
    const node = statement.type === "ExportNamedDeclaration" ? statement.declaration : statement;
    if (!node || node.declare) return false;
    if (node.type === "TSInterfaceDeclaration" || node.type === "TSTypeAliasDeclaration" || node.type === "TSDeclareFunction") return false;
    if (node.type === "TSModuleDeclaration") return isInstantiated(node.body);
    return true;
  });
}

const noNonErasableSyntax = rule("no-non-erasable-syntax", (context, report) => {
  const emitted = (node) => !isAmbient(context, node);
  return {
    "TSEnumDeclaration[declare!=true]"(node) {
      if (emitted(node)) report(node);
    },
    "TSModuleDeclaration[declare!=true][kind!='global']"(node) {
      if (emitted(node) && isInstantiated(node.body)) report(node);
    },
    TSParameterProperty: report,
    "TSImportEqualsDeclaration[importKind!='type']"(node) {
      if (emitted(node)) report(node);
    },
    TSExportAssignment(node) {
      if (emitted(node)) report(node);
    },
  };
});

const noNamespaces = rule("no-namespaces", (context, report) => ({
  "TSModuleDeclaration[declare!=true][kind!='global']"(node) {
    // Ambient namespaces describe existing code and emit nothing.
    if (!isAmbient(context, node)) report(node);
  },
}));

const noTopLevelAwait = rule("no-top-level-await", (context, report) => {
  const check = (node) => {
    if (!context.sourceCode.getAncestors(node).some(isFunction)) report(node);
  };
  return { AwaitExpression: check, "ForOfStatement[await=true]": check, "VariableDeclaration[kind='await using']": check };
});

// Constructors that allocate without observable side effects, allowed at module scope.
const PURE_CONSTRUCTORS = new Set(["Map", "Set", "Uint8Array", "ArrayBuffer", "DataView", "Error", "TypeError", "RangeError"]);

// Expression node types that never run code when evaluated.
const ALWAYS_PURE = new Set(["Literal", "Identifier", "ArrowFunctionExpression", "FunctionExpression", "ClassExpression"]);

/**
 * Decide whether a module-scope expression is free of side effects. Conservative: unknown node
 * types count as impure, so the rule can only produce false positives.
 *
 * @param {any} node - ESTree expression node (or null for `let x;`).
 * @returns {boolean} True when evaluating the expression cannot run user code.
 */
function isPure(node) {
  if (node === null || node === undefined) return true;
  if (ALWAYS_PURE.has(node.type)) return true;

  switch (node.type) {
    case "TSAsExpression":
    case "TSSatisfiesExpression":
    case "TSNonNullExpression":
      return isPure(node.expression);
    case "TemplateLiteral":
      return node.expressions.every(isPure);
    case "UnaryExpression":
      return node.operator !== "delete" && isPure(node.argument);
    case "BinaryExpression":
    case "LogicalExpression":
      return isPure(node.left) && isPure(node.right);
    case "ConditionalExpression":
      return isPure(node.test) && isPure(node.consequent) && isPure(node.alternate);
    case "ArrayExpression":
      return node.elements.every((element) => element === null || isPure(element));
    case "ObjectExpression":
      return node.properties.every((p) => p.type === "Property" && !p.computed && isPure(p.value));
    case "MemberExpression":
      // Reading a property can run a getter; allow only non-computed reads of pure objects.
      return !node.computed && isPure(node.object);
    case "NewExpression":
      return node.callee.type === "Identifier" && PURE_CONSTRUCTORS.has(node.callee.name) && node.arguments.every(isPure);
    case "CallExpression":
      // Object.freeze(pure) is the one call allowed at module scope.
      return (
        node.callee.type === "MemberExpression" &&
        node.callee.object.name === "Object" &&
        node.callee.property.name === "freeze" &&
        node.arguments.every(isPure)
      );
    default:
      return false;
  }
}

// Statement types that only declare things.
const DECLARATIONS = new Set([
  "ImportDeclaration",
  "ExportAllDeclaration",
  "FunctionDeclaration",
  "ClassDeclaration",
  "TSInterfaceDeclaration",
  "TSTypeAliasDeclaration",
  "TSDeclareFunction",
  "TSEnumDeclaration",
  "TSModuleDeclaration",
  "EmptyStatement",
]);

const noTopLevelSideEffects = rule("no-top-level-side-effects", (context, report) => ({
  Program(program) {
    for (const statement of program.body) {
      // Unwrap `export ...` and `export default ...` to the inner declaration or expression.
      let inner = statement;
      if (statement.type === "ExportNamedDeclaration") {
        if (statement.declaration === null) continue; // `export { a }`, re-exports
        inner = statement.declaration;
      } else if (statement.type === "ExportDefaultDeclaration") {
        inner = statement.declaration;
        if (inner.type === "FunctionDeclaration" || inner.type === "ClassDeclaration") continue;
        if (!isPure(inner)) report(inner);
        continue;
      }

      if (DECLARATIONS.has(inner.type)) continue;
      if (inner.type === "VariableDeclaration") {
        for (const declarator of inner.declarations) if (!isPure(declarator.init)) report(declarator);
        continue;
      }
      report(inner);
    }
  },
}));

// ---------------------------------------------------------------------------
// typed: rules that need the type checker
// ---------------------------------------------------------------------------

/**
 * Get the type checker and node helpers, or fail with setup instructions.
 *
 * @param {any} context - ESLint rule context.
 * @param {string} name - Rule name, for the error message.
 * @returns {{ checker: ts.TypeChecker, typeOf: (node: any) => ts.Type, tsNode: (node: any) => ts.Node }} Helpers.
 */
function types(context, name) {
  const services = context.sourceCode.parserServices;
  if (!services?.program) {
    throw new Error(`aotlint/${name} needs type information: use typescript-eslint's parser with parserOptions.projectService: true`);
  }
  const checker = services.program.getTypeChecker();
  const tsNode = (node) => services.esTreeNodeToTSNodeMap.get(node);
  return { checker, tsNode, typeOf: (node) => checker.getTypeAtLocation(tsNode(node)) };
}

/**
 * The members of a union, or the type itself.
 *
 * @param {ts.Type} type - Type.
 * @returns {ts.Type[]} Union members.
 */
const membersOf = (type) => (type.isUnion() ? type.types : [type]);

/**
 * Does every member of a (possibly union) type satisfy a predicate?
 *
 * @param {ts.Type} type - Type to test.
 * @param {(t: ts.Type) => boolean} test - Predicate for one non-union member.
 * @returns {boolean} True when all members pass.
 */
const everyMember = (type, test) => membersOf(type).every(test);

/**
 * Is the type an array or tuple (ReadonlyArray included)? isArrayType and isTupleType are not
 * public in every supported TypeScript version, so fall back to the symbol name.
 *
 * @param {ts.TypeChecker} checker - Type checker.
 * @param {ts.Type} type - Type.
 * @returns {boolean} True for arrays and tuples.
 */
const isArrayLike = (checker, type) =>
  Boolean(checker.isArrayType?.(type) || checker.isTupleType?.(type)) || /^(Readonly)?Array$/.test(type.getSymbol()?.getName() ?? "");

/**
 * A type parameter's constraint (`T extends number[]` → `number[]`), or the type itself.
 *
 * @param {ts.TypeChecker} checker - Type checker.
 * @param {ts.Type} type - Type.
 * @returns {ts.Type} The type to test.
 */
const constrained = (checker, type) => ((type.flags & ts.TypeFlags.TypeParameter) !== 0 ? (checker.getBaseConstraintOfType(type) ?? type) : type);

const noThenableResolve = rule("no-thenable-resolve", (context, report) => {
  const { checker, typeOf } = types(context, "no-thenable-resolve");
  const isThenable = (type) =>
    membersOf(type).some((t) => {
      const then = t.getProperty("then");
      return then !== undefined && checker.getTypeOfSymbol(then).getCallSignatures().length > 0;
    });
  // A Promise executor's resolve has the signature `(value: T | PromiseLike<T>) => void`. Matching
  // the callee's type also catches aliases (`const r = resolve`) and named executors.
  const isResolve = (callee) =>
    typeOf(callee).getCallSignatures().some((signature) => {
      const parameters = signature.getParameters();
      if (parameters.length !== 1) return false;
      const parameterType = checker.getTypeOfSymbol(parameters[0]);
      return membersOf(parameterType).some((t) => t.getSymbol()?.getName() === "PromiseLike");
    });

  return {
    CallExpression(node) {
      if (node.arguments.length !== 1 || node.arguments[0].type === "SpreadElement") return;
      if (isResolve(node.callee) && isThenable(typeOf(unwrap(node.arguments[0])))) report(node);
    },
  };
});

const noForOfIterables = rule("no-for-of-iterables", (context, report) => {
  const { checker, typeOf } = types(context, "no-for-of-iterables");
  const ok = (type) => {
    const t = constrained(checker, type);
    // An intersection such as `string & { brand: 1 }` is still a string.
    if (t.isIntersection()) return t.types.some(ok);
    return isArrayLike(checker, t) || (t.flags & ts.TypeFlags.StringLike) !== 0;
  };
  return {
    ForOfStatement(node) {
      if (!everyMember(constrained(checker, typeOf(node.right)), ok)) report(node.right);
    },
  };
});

const noDeleteRequiredProperty = rule("no-delete-required-property", (context, report) => {
  const { checker, typeOf } = types(context, "no-delete-required-property");
  // The key as a string: from the source (`a.b`, `a["b"]`) or from a literal type (`a[k]`).
  const keyOf = (member) => {
    const written = propertyName(member);
    if (written !== null) return written;
    const type = typeOf(member.property);
    return type.isStringLiteral() || type.isNumberLiteral() ? String(type.value) : null;
  };
  return {
    "UnaryExpression[operator='delete']"(node) {
      const target = unwrap(node.argument);
      if (target.type !== "MemberExpression") return report(node);
      // Look through casts: `delete (o as { a?: number }).a` still removes a required field of o.
      const key = keyOf(target);
      const ok = everyMember(typeOf(unwrap(target.object)), (t) => {
        if (isArrayLike(checker, t)) return true;
        if (t.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null)) return true; // `o?.a` on a nullish o
        const property = key === null ? undefined : t.getProperty(key);
        if (property !== undefined) return (property.flags & ts.SymbolFlags.Optional) !== 0; // a declared field decides
        return checker.getIndexInfosOfType(t).length > 0; // otherwise a dictionary entry
      });
      if (!ok) report(node);
    },
  };
});

const requireVariantObjectUnions = rule("require-variant-object-unions", (context, report) => {
  const { checker, tsNode, typeOf } = types(context, "require-variant-object-unions");
  // A variant member is exactly { tag: <literal>, val: T }.
  const isVariant = (t) => {
    const names = t.getProperties().map((p) => p.getName()).sort();
    const tag = t.getProperty("tag");
    return names.join(",") === "tag,val" && tag !== undefined && checker.getTypeOfSymbol(tag).isLiteral();
  };
  // Records only: arrays and functions are objects to TypeScript but are not record layouts.
  const isRecord = (t) => (t.flags & ts.TypeFlags.Object) !== 0 && t.getCallSignatures().length === 0 && !isArrayLike(checker, t);
  const invalid = (type) => {
    if (!type.isUnion()) return false;
    const records = type.types.filter(isRecord);
    return records.length > 1 && !records.every(isVariant);
  };
  return {
    TSUnionType(node) {
      if (invalid(checker.getTypeFromTypeNode(tsNode(node)))) report(node);
    },
    // Unions that are only inferred: unannotated variables and function results.
    "VariableDeclarator[id.type='Identifier']"(node) {
      if (!node.id.typeAnnotation && node.init && invalid(typeOf(node.id))) report(node.id);
    },
    ":function"(node) {
      if (node.returnType) return;
      const signature = checker.getSignatureFromDeclaration(tsNode(node));
      if (signature && invalid(checker.getReturnTypeOfSignature(signature))) report(node);
    },
  };
});

const noComputedFieldAccess = rule("no-computed-field-access", (context, report) => {
  const { checker, typeOf } = types(context, "no-computed-field-access");
  const isCollection = (type) =>
    everyMember(type, (t) => isArrayLike(checker, t) || (t.flags & ts.TypeFlags.StringLike) !== 0 || checker.getIndexInfosOfType(t).length > 0);
  return {
    "MemberExpression[computed=true]"(node) {
      // A constant key, or a key whose type is one literal, is a fixed field access.
      if (staticKey(node.property, true) !== null) return;
      const keyType = typeOf(node.property);
      if (keyType.isStringLiteral() || keyType.isNumberLiteral()) return;
      if (!isCollection(typeOf(unwrap(node.object)))) report(node);
    },
    // `const { [key]: v } = object` reads a field by a runtime key too.
    "VariableDeclarator > ObjectPattern.id > Property[computed=true]"(node) {
      const declarator = node.parent.parent;
      if (staticKey(node.key, true) === null && declarator.init && !isCollection(typeOf(unwrap(declarator.init)))) report(node);
    },
  };
});

const noBigintTostring = rule("no-bigint-tostring", (context, report) => {
  const { typeOf } = types(context, "no-bigint-tostring");
  const METHODS = new Set(["toString", "toLocaleString", "valueOf"]);
  return {
    "CallExpression > MemberExpression.callee"(node) {
      if (!METHODS.has(propertyName(node))) return;
      // Any bigint member is enough: `(x: bigint | number).toString()` can still call it on a bigint.
      if (membersOf(typeOf(unwrap(node.object))).some((t) => (t.flags & ts.TypeFlags.BigIntLike) !== 0)) report(node);
    },
  };
});

const noFunctionTypeMembers = rule("no-function-type-members", (context, report) => {
  const { typeOf } = types(context, "no-function-type-members");
  const callable = (type) => membersOf(type).some((t) => t.getCallSignatures().length > 0 || t.getConstructSignatures().length > 0);
  return {
    // Methods declared in interfaces and type literals, and properties whose type can be called
    // (including through aliases and unions).
    TSMethodSignature: report,
    "TSPropertySignature[typeAnnotation]"(node) {
      if (callable(typeOf(node))) report(node);
    },
  };
});

// ---------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------

const handWritten = {
  "no-prototype-assignment": noPrototypeAssignment,
  "no-extend-native": noExtendNative,
  "no-proto": noProto,
  "no-property-descriptors": noPropertyDescriptors,
  "no-prototype-apis": noPrototypeApis,
  "no-string-from-char-code": noStringFromCharCode,
  "no-double-assertion": noDoubleAssertion,
  "no-json-reviver-or-indent": noJsonReviverOrIndent,
  "no-promise-constructor": noPromiseConstructor,
  "no-standalone-this": noStandaloneThis,
  "no-arguments": noArguments,
  "no-non-erasable-syntax": noNonErasableSyntax,
  "no-namespaces": noNamespaces,
  "no-top-level-await": noTopLevelAwait,
  "no-top-level-side-effects": noTopLevelSideEffects,
  "no-thenable-resolve": noThenableResolve,
  "no-for-of-iterables": noForOfIterables,
  "no-delete-required-property": noDeleteRequiredProperty,
  "require-variant-object-unions": requireVariantObjectUnions,
  "no-computed-field-access": noComputedFieldAccess,
  "no-bigint-tostring": noBigintTostring,
  "no-function-type-members": noFunctionTypeMembers,
};

// Where each rule is documented; a rule links to its row with `#<name>`.
const DOCS = "https://github.com/cosmonic-labs/aotlint/blob/main/RULES.md";

const rules = {};
for (const entry of registry) {
  const { kind, rule: original, also = [] } = entry.enforce;
  if (kind === "pattern") rules[entry.name] = patternRule(entry.name, entry.enforce);
  else if (kind === "custom" || kind === "typed") rules[entry.name] = handWritten[entry.name];
  else if (kind === "eslint") rules[entry.name] = builtinRules.get(original);
  else if (kind === "typescript-eslint") {
    const parts = [original, ...also].map((id) => tseslint.plugin.rules[id]);
    rules[entry.name] = parts.length === 1 ? parts[0] : mergeRules(entry.name, parts);
  }
  const implementation = rules[entry.name];
  if (!implementation) throw new Error(`aotlint: no implementation for rule ${entry.name}`);

  // Every rule, reused or not, describes itself with its registry title and links to its RULES.md row.
  const docs = { ...implementation.meta?.docs, description: entry.title, url: `${DOCS}#${entry.name}` };
  rules[entry.name] = { ...implementation, meta: { ...implementation.meta, docs } };
}

export default { meta: { name: "aotlint" }, rules };
