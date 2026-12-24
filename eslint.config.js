import tseslint from "@typescript-eslint/eslint-plugin"
import tsparser from "@typescript-eslint/parser"

/** A Node built-in in both spellings. */
const both = name => [name, `node:${name}`]

export default [
	{
		// No suppression comments at all (owner rule, #344): an inline directive is itself an error.
		linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: "error" },
	},
	{
		files: ["src/**/*.ts", "test/**/*.ts"],
		languageOptions: {
			parser: tsparser,
			// The type information comes from the type-aware block below (#347); this rule is syntactic.
			parserOptions: {
				ecmaVersion: 2024,
				sourceType: "module",
			},
		},
		plugins: {
			"@typescript-eslint": tseslint,
		},
		rules: {
			"@typescript-eslint/no-unused-vars": [
				"error",
				{
					argsIgnorePattern: "^_",
					varsIgnorePattern: "^_",
					caughtErrorsIgnorePattern: "^_",
				},
			],
		},
	},
	{
		// Owner rules (#344, #345): only `node:fs/promises`; no old Node APIs where a web standard, a promise module or
		// ESM has a better one. `util.promisify` and `http.createServer` stay allowed.
		files: ["**/*.ts"],
		languageOptions: {
			parser: tsparser,
			parserOptions: { ecmaVersion: 2024, sourceType: "module" },
		},
		rules: {
			"no-restricted-imports": [
				"error",
				{
					paths: [
						...["fs", "node:fs", "fs/promises"].map(name => ({
							name,
							message: "use node:fs/promises (owner rule)",
						})),
						...both("crypto").map(name => ({
							name,
							importNames: ["randomUUID", "getRandomValues", "webcrypto"],
							message: "use the global `crypto` (owner rule)",
						})),
						...both("url").map(name => ({
							name,
							importNames: ["parse", "format", "resolve"],
							message:
								"use `new URL()` (owner rule); fileURLToPath/pathToFileURL only to turn a path into a URL",
						})),
						...both("querystring").map(name => ({ name, message: "use URLSearchParams (owner rule)" })),
						...[...both("http"), ...both("https")].map(name => ({
							name,
							importNames: ["request", "get"],
							message: "use the global fetch (owner rule); createServer stays allowed",
						})),
						...["node-fetch", "axios"].map(name => ({
							name,
							message: "use the global fetch (owner rule)",
						})),
						...[
							["undici", "use the global fetch (#346)"],
							["abort-controller", "use the global AbortController (#346)"],
							["web-streams-polyfill", "use the global web streams (#346)"],
							["@ungap/structured-clone", "use the global structuredClone (#346)"],
							["uuid", "use crypto.randomUUID() (#346)"],
							["rimraf", "use rm from node:fs/promises (#346)"],
							["mkdirp", "use mkdir with { recursive: true } from node:fs/promises (#346)"],
							["glob", "use glob from node:fs/promises (#346)"],
							["fast-glob", "use glob from node:fs/promises (#346)"],
							["chalk", "use styleText from node:util (#346)"],
							["kleur", "use styleText from node:util (#346)"],
							["dotenv", "use process.loadEnvFile (#346)"],
							["minimist", "use parseArgs from node:util (#346)"],
							["yargs", "use parseArgs from node:util (#346)"],
							["ws", "use the global WebSocket (#346)"],
						].map(([name, message]) => ({ name, message })),
						...both("string_decoder").map(name => ({
							name,
							message: "use the global TextDecoder (owner rule)",
						})),
						...both("util").map(name => ({
							name,
							importNames: [
								"TextEncoder",
								"TextDecoder",
								"inherits",
								...[
									"Array",
									"Boolean",
									"Buffer",
									"Date",
									"Error",
									"Function",
									"Null",
									"NullOrUndefined",
								].map(n => `is${n}`),
								...["Number", "Object", "Primitive", "RegExp", "String", "Symbol", "Undefined"].map(
									n => `is${n}`,
								),
							],
							message:
								"use the global TextEncoder/TextDecoder, `class extends`, or typeof / Array.isArray (owner rule)",
						})),
						...both("timers").map(name => ({ name, message: "use node:timers/promises (owner rule)" })),
						...both("dns").map(name => ({ name, message: "use node:dns/promises (owner rule)" })),
						...both("readline").map(name => ({ name, message: "use node:readline/promises (owner rule)" })),
						...both("stream").map(name => ({
							name,
							importNames: ["pipeline", "finished"],
							message: "use node:stream/promises (owner rule)",
						})),
						...both("domain").map(name => ({ name, message: "deprecated module (owner rule)" })),
						...both("punycode").map(name => ({ name, message: "deprecated module (owner rule)" })),
						...both("module").map(name => ({
							name,
							importNames: ["createRequire"],
							message:
								"this is ESM: use import and import.meta.dirname / import.meta.filename (owner rule)",
						})),
					],
				},
			],
			"no-restricted-properties": [
				"error",
				...["parse", "format", "resolve"].map(property => ({
					object: "url",
					property,
					message: "use `new URL()` (owner rule)",
				})),
				...["http", "https"].flatMap(object =>
					["request", "get"].map(property => ({
						object,
						property,
						message: "use the global fetch (owner rule)",
					})),
				),
				...["TextEncoder", "TextDecoder"].map(property => ({
					object: "util",
					property,
					message: "use the global TextEncoder/TextDecoder (owner rule)",
				})),
				...["inherits", "isArray", "isBoolean", "isBuffer", "isDate", "isError", "isFunction", "isNull"]
					.concat(["isNullOrUndefined", "isNumber", "isObject", "isPrimitive", "isRegExp", "isString"])
					.concat(["isSymbol", "isUndefined"])
					.map(property => ({
						object: "util",
						property,
						message: "deprecated: use `class extends`, typeof or Array.isArray (owner rule)",
					})),
				...["pipeline", "finished"].map(property => ({
					object: "stream",
					property,
					message: "use node:stream/promises (owner rule)",
				})),
				{ object: "process", property: "binding", message: "deprecated (owner rule)" },
			],
			"no-restricted-globals": [
				"error",
				...["require", "__dirname", "__filename"].map(name => ({
					name,
					message: "this is ESM: use import and import.meta.dirname / import.meta.filename (owner rule)",
				})),
			],
			"no-restricted-syntax": [
				"error",
				{
					selector: "CallExpression[callee.name='require'][arguments.0.value=/^(node:fs|fs|fs\\/promises)$/]",
					message: "use node:fs/promises (owner rule)",
				},
				{
					selector: "ImportExpression[source.value=/^(node:fs|fs|fs\\/promises)$/]",
					message: "use node:fs/promises (owner rule)",
				},
				{
					selector:
						"ImportExpression[source.value=/^((node:)?(querystring|string_decoder|timers|dns|readline|domain|punycode)|node-fetch|axios)$/]",
					message: "old Node API (owner rule): see the fix of the static import ban",
				},
				{
					selector:
						"CallExpression[callee.object.name='JSON'][callee.property.name='parse'][arguments.0.callee.object.name='JSON'][arguments.0.callee.property.name='stringify']",
					message: "use structuredClone (owner rule)",
				},
				{
					selector: "CallExpression[callee.name='fileURLToPath'][arguments.0.object.type='MetaProperty']",
					message: "use import.meta.dirname / import.meta.filename (owner rule)",
				},
				{
					selector:
						"NewExpression[callee.name='URL'] > MemberExpression[object.type='MetaProperty'][property.name='url']",
					message:
						"no hand-rolled path from import.meta.url: use path.join(import.meta.dirname, …) / import.meta.filename (owner rule)",
				},
				{
					selector:
						"MemberExpression[computed=true][property.value=1][object.object.name='process'][object.property.name='argv']",
					message: "main-module check: use import.meta.main (owner rule)",
				},
				{
					// `import c from "node:crypto"; c.randomUUID()` would dodge the named-import ban; banning
					// `crypto.randomUUID` as a property would also hit the global. So: named imports only.
					selector:
						"ImportDeclaration[source.value=/^(node:)?crypto$/] > :matches(ImportDefaultSpecifier, ImportNamespaceSpecifier)",
					message:
						"import named helpers from node:crypto (createHash…); randomUUID etc. come from the global `crypto` (owner rule)",
				},
				{
					selector: "NewExpression[callee.name='Buffer']",
					message: "use Buffer.from / Buffer.alloc (owner rule)",
				},
				{
					selector: "AssignmentExpression[left.object.name='module'][left.property.name='exports']",
					message: "this is ESM: use export (owner rule)",
				},
			],
		},
	},
	{
		// No `any` (owner rule, #347): type-aware rules over every linted TS file. Each file is read by the program of
		// the tsconfig that owns it; the root files by tsconfig.eslint.json (src, test, scripts, .automation).
		files: ["**/*.ts"],
		languageOptions: {
			parser: tsparser,
			parserOptions: {
				project: [
					"./tsconfig.eslint.json",
					// Before the glob: a file in two programs is read by the first (#354, see that file).
					"./examples/typed-sqlite-node/tsconfig.lint.json",
					"./examples/*/tsconfig.json",
					"./packages/*/tsconfig.json",
				],
				tsconfigRootDir: import.meta.dirname,
			},
		},
		plugins: { "@typescript-eslint": tseslint },
		rules: {
			"@typescript-eslint/no-explicit-any": "error",
			"@typescript-eslint/no-unsafe-assignment": "error",
			"@typescript-eslint/no-unsafe-member-access": "error",
			"@typescript-eslint/no-unsafe-call": "error",
			"@typescript-eslint/no-unsafe-return": "error",
			"@typescript-eslint/no-unsafe-argument": "error",
			// No eval in our code (owner rule, #347): the core no-implied-eval is replaced by the type-aware one.
			"no-eval": "error",
			"no-new-func": "error",
			"no-implied-eval": "off",
			"@typescript-eslint/no-implied-eval": "error",
		},
	},
	{
		// Exception (#347, #353): type-assertion files hold no run-time values, so the type-aware rules have nothing to
		// find in them, yet a typed program over them makes eslint repeat the whole type-level test check, the most
		// expensive thing in the repo (`npm run lint` peaked near Node's 4 GB heap). test/stress adds thousands of
		// generated lines: a program over them aborted (heap out of memory after 119 s) and tsc itself checks them in
		// two halves (#215, tsconfig.test-stress-*.json). These files are out of tsconfig.eslint.json and linted
		// without type information: the syntactic rules (no-explicit-any, the fs/Node-API bans, no-eval,
		// no-new-func) stay on, the rules that need types are off.
		files: [
			"test/stress/**/*.ts",
			"**/*.test-d.ts",
			"**/*.test-d.skip.ts",
			"test/test-utils/query-param-types.ts",
			"test/test-utils/sql-type-helpers.ts",
			// #354: imports the declarations `npm run typecheck -w @dbtyper/example-sqlite-node` emits to .logs/, which a
			// fresh checkout does not have; linting must not depend on generated output.
			"examples/typed-sqlite-node/declaration/use/*.ts",
		],
		languageOptions: { parserOptions: { project: null, projectService: false } },
		rules: {
			"@typescript-eslint/no-unsafe-assignment": "off",
			"@typescript-eslint/no-unsafe-member-access": "off",
			"@typescript-eslint/no-unsafe-call": "off",
			"@typescript-eslint/no-unsafe-return": "off",
			"@typescript-eslint/no-unsafe-argument": "off",
			"@typescript-eslint/no-implied-eval": "off",
		},
	},
	{
		// Exception (#347): this file tests that expectType / toBe reject `any` at any depth, so it has to write one.
		files: ["test/framework/type-test-utils.test.ts"],
		rules: { "@typescript-eslint/no-explicit-any": "off" },
	},
	{
		// .logs/: generated output (the declaration files the typed-sqlite-node typecheck emits, #312).
		// *.skip.ts: Check tests written before the feature exists (METHOD 6.5); tsconfig.test.json excludes them too.
		ignores: ["dist/", "node_modules/", "**/.logs/", "**/*.js", "**/*.skip.ts"],
	},
]
