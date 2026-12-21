import type { JsqlDatabaseShape, JsqlSchemaShape } from "../core/jsql-shapes.ts"
import type { JsqlDbGetSchema } from "../core/jsql-utils.ts"
import type { LastOf } from "../core/type-utils.ts"
import type { FormatError, Errors } from "../dbtyper-error.ts"
import type { BuiltinSchemaName } from "./builtin-schema.ts"

/**
 * Name hints of the error messages: a word one edit away from a known name (STMT-19's statement keywords, #311's
 * table names).
 */

/** One substitution, insertion, deletion or swap of two neighbours turns `A` into `B` (`A` itself does not count). */
export type IsOneEdit<A extends string, B extends string> = A extends `${infer a}${infer ar}`
	? B extends `${infer b}${infer br}`
		? a extends b
			? IsOneEdit<ar, br>
			: ar extends br
				? true // substitution
				: ar extends B
					? true // A has an extra letter
					: A extends br
						? true // B has an extra letter
						: ar extends `${b}${infer ar2}`
							? br extends `${a}${infer br2}`
								? ar2 extends br2
									? true // swapped neighbours
									: false
								: false
							: false
		: A extends `${string}${infer Rest}`
			? Rest extends ""
				? true
				: false
			: false
	: B extends `${string}${infer Rest}`
		? Rest extends ""
			? true
			: false
		: false

/** #311: the table and view names of schema `Sch` one edit away from `Tab` (words of 4+ letters, as STMT-19). */
type NearTableNames<
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
> = Tab extends `${infer _1}${infer _2}${infer _3}${infer _4}${string}`
	? JsqlDbGetSchema<Db, Sch> extends infer S extends JsqlSchemaShape
		? { [K in keyof S["sets"] & string]: IsOneEdit<Tab, K> extends true ? K : never }[keyof S["sets"] & string]
		: never
	: never

/**
 * #311: `Sch.Tab` names no relation. An unknown schema is 2207 (`Written`, the name as the message shows it); a known
 * one is an unknown table of that schema (2200), with a name one edit away suggested when there is one (2222).
 */
export type MissingQualifiedTableError<
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Ctx extends string,
	Written extends string = Sch,
> = [JsqlDbGetSchema<Db, Sch>] extends [null]
	? Sch extends BuiltinSchemaName<Db>
		? FormatError<Errors["UNKNOWN_TABLE"], [`${Sch}.${Tab}`, Ctx]> // PGT-68: an untyped view of a built-in schema
		: FormatError<Errors["UNKNOWN_SCHEMA_OR_TABLE"], [Written, Ctx]>
	: NearTableNames<Db, Sch, Tab> extends infer N extends string
		? [N] extends [never]
			? FormatError<Errors["UNKNOWN_TABLE"], [`${Sch}.${Tab}`, Ctx]>
			: FormatError<
					Errors["UNKNOWN_TABLE_IN_SCHEMA_DID_YOU_MEAN"],
					[`${Sch}.${Tab}`, Ctx, `${Sch}.${LastOf<N> & string}`]
				>
		: never
