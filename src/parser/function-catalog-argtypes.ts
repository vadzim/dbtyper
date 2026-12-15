import type { FunctionCatalogFacts } from "../core/dialect-statement-facts.ts"
import type { SqlTypeShape } from "../core/sql-type-shape.ts"
import type { Errors, FormatError } from "../dbtyper-error.ts"

/**
 * #334 (PGT-45): the first argument of a function the dialect's `argTypes` fact lists must have that type (`jsonb_` functions jsonb, `json_` json, PGT-Q23; no implicit cast between them) (PostgreSQL:
 * `function jsonb_array_elements(text) does not exist`). A string literal, a NULL and a parameter (unknown type, still being probed)
 * take the needed type (PostgreSQL resolves an `unknown` literal to it). `true`, or the error.
 */
export type ArgTypeCheck<
	C extends FunctionCatalogFacts,
	L extends string,
	ArgTypes extends readonly SqlTypeShape[],
	Args extends readonly unknown[],
> = L extends keyof C["argTypes"]
	? C["argTypes"][L] extends infer Needed extends string
		? ArgTypes extends readonly [infer First extends SqlTypeShape, ...unknown[]]
			? First["type"] extends Needed | "unknown" | "null" | "param-probe"
				? true
				: Args extends readonly [{ kind: "string" }, ...unknown[]]
					? true
					: FormatError<Errors["FUNCTION_NEEDS_JSON_ARGUMENT"], [L, Needed, First["type"]]>
			: true
		: true
	: true
