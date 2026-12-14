import tseslint from "@typescript-eslint/eslint-plugin"
import tsparser from "@typescript-eslint/parser"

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
		// Owner rule (#344): in TypeScript code only `node:fs/promises` is allowed.
		files: ["**/*.ts"],
		languageOptions: {
			parser: tsparser,
			parserOptions: { ecmaVersion: 2022, sourceType: "module" },
		},
		rules: {
			"no-restricted-imports": [
				"error",
				{
					paths: ["fs", "node:fs", "fs/promises"].map(name => ({
						name,
						message: "use node:fs/promises (owner rule)",
					})),
				},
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
			],
		},
	},
	{
		ignores: ["dist/", "node_modules/", "**/*.js"],
	},
]
