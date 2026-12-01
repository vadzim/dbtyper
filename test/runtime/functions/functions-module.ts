// RUN-50: a `functions` map kept in its own module.
import type { SqlFunctionDeclarations } from "../../../src/index.ts"

export const functions = {
	slugify: { args: ["text"], returns: "text" },
} as const satisfies SqlFunctionDeclarations
