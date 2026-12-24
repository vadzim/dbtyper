// Lint only (see OldTypeScript in src/core/sql-query-types.ts): typescript-eslint reads our programs with the
// TypeScript 6 package, whose PKG-1 guard would turn every query of the tests into an error type.
import type { TypeScript6Tool } from "../src/core/sql-query-types.ts"

declare module "../src/core/sql-query-types.ts" {
	interface TypeScript6Tool {
		readonly typescript6Tool: true
	}
}

/** Reads the interface back, so that the augmentation is checked to take effect and the import is used. */
const marker: TypeScript6Tool["typescript6Tool"] = true
void marker
