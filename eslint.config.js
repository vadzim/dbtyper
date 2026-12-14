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
			// No `project`: the only rule below is syntactic (scope analysis), it needs no type information, and
			// type-aware parsing would build the whole TypeScript program (very slow on the type-level code).
			// Add `project` back when a rule that needs types is enabled.
			parserOptions: {
				ecmaVersion: 2022,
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
			parserOptions: { ecmaVersion: 2022, sourceType: "module" },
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
		ignores: ["dist/", "node_modules/", "**/*.js"],
	},
]
