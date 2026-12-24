// Lint only (see OldTypeScript in src/core/sql-query-types.ts): typescript-eslint reads our programs with the
// TypeScript 6 package, whose PKG-1 guard would turn every query of the tests into an error type.
declare module "../src/core/sql-query-types.ts" {
	interface TypeScript6Tool {
		readonly typescript6Tool: true
	}
}
