import type { DialectFact } from "../core/dialect.ts"
import type { FunctionCatalogFacts } from "../core/dialect-statement-facts.ts"
import type { Nullable, SqlTypeShape } from "../core/sql-type-shape.ts"
import type { CatalogRow } from "./function-catalog.ts"

/**
 * #320 (PGT-33, SQLT-51): `first_value` / `last_value` over a frame that may hold no row return NULL, also for a NOT
 * NULL argument. Their catalog rows have the nullability name `frame` (as `args` otherwise); a call with such a row
 * whose OVER clause {@link MayBeEmptyFrame} is nullable. One rule for every dialect: the window parser marks the frame
 * (`empty_frame`, parse-window-spec.ts), the catalog row says which functions it concerns.
 */
export type FrameNullable<
	R,
	Name extends string,
	ArgCount extends number,
	Over,
	Db,
	C extends FunctionCatalogFacts = DialectFact<Db, "functionCatalog">,
> = R extends SqlTypeShape
	? MayBeEmptyFrame<Over> extends true
		? CatalogRow<C, Lowercase<Name>, ArgCount> extends readonly [string, "frame", ...unknown[]]
			? Nullable<R>
			: R
		: R
	: R

/**
 * Whether the frame of an OVER clause may hold no row: its own frame says so (`empty_frame`: it may not reach the
 * current row, or excludes it), or it names a window and has no frame of its own, so the frame is that window's, which
 * the resolver does not see (sound: typed as if it may be empty). No frame at all is the default frame, which holds
 * the current row.
 */
type MayBeEmptyFrame<Over> = Over extends { empty_frame: true }
	? true
	: Over extends { ref: string; frame: null }
		? true
		: false
