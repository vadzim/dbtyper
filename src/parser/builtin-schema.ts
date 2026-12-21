import type { DialectFact } from "../core/dialect.ts"
import type { FormatError, Errors } from "../dbtyper-error.ts"

/**
 * #364 (PGT-65…PGT-68): the dialect's built-in schemas (`systemSchemas` fact, src/core/dialect-system-tables.ts).
 * Their views are static types read schema-qualified only, and no statement may change them. The name is matched as
 * written: PostgreSQL folds an unquoted name, and `"INFORMATION_SCHEMA"` is another (unknown) schema there.
 */

/** The names of the built-in schemas of `Db`'s dialect (`never`: none). */
export type BuiltinSchemaName<Db> = keyof DialectFact<Db, "systemSchemas"> & string

/** The typed view `Sch.Tab` as a table shape; `null` when `Sch` is no built-in schema or has no such typed view. */
export type BuiltinSchemaView<Db, Sch extends string, Tab extends string> =
	Sch extends BuiltinSchemaName<Db>
		? Tab extends keyof DialectFact<Db, "systemSchemas">[Sch]
			? { kind: "view"; columns: DialectFact<Db, "systemSchemas">[Sch][Tab] }
			: null
		: null

/** PGT-68: a statement that would change the built-in schema `Sch` (3649). */
export type BuiltinSchemaReadOnly<Sch extends string> = FormatError<Errors["BUILTIN_SCHEMA_READ_ONLY"], [Sch]>
