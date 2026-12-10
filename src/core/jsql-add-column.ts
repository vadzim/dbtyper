import type { JsqlDatabaseShape, JsqlDataShape } from "./jsql-shapes.ts"
import type { FromEntries, PlainCopy, ReplaceProp } from "./type-utils.ts"
import type { SqlTypeShape } from "./sql-type-shape.ts"
import type { JsqlDbGetTable, JsqlDbOmitProps, JsqlDbReplaceData } from "./jsql-utils.ts"

type Pair = readonly [PropertyKey, unknown]

/** The fields of a table that a new column changes. */
type AddColumnFields = "columns" | "column_facts" | "order" | "spelled"

/**
 * `ALTER TABLE … ADD COLUMN` (#227): the table `Tab` gets the new column `Col` (its type `Type`, its facts `Facts`:
 * `{}` for none) last in the declaration order, with its SQLite spelling from `pendingSpelled` (which is cleared).
 * The same table as `JsqlDbReplaceColumn` gives, built in one pass: that one rewrote the table once per field
 * (order, columns, column_facts), each a walk over all of its fields; here the table's fields are walked once.
 */
export type JsqlDbAddColumn<
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Col extends string,
	Type extends SqlTypeShape,
	Facts,
> =
	JsqlDbGetTable<Db, Sch, Tab> extends infer Old extends JsqlDataShape<"table">
		? PlainCopy<TableWithColumn<Old, Col, Type, Facts, PendingSpelling<Db, Col>>> extends infer T extends JsqlDataShape
			? JsqlDbReplaceData<
					Db extends { pendingSpelled: unknown } ? JsqlDbOmitProps<Db, "pendingSpelled"> : Db,
					Sch,
					Tab,
					T
				>
			: Db
		: Db

type PendingSpelling<Db, Col extends string> = Db extends { pendingSpelled: infer P }
	? Col extends keyof P
		? P[Col] & string
		: never
	: never

/**
 * The table with the new column. A table without `order` (built by hand in low-level tests) gets no order and no
 * spelling, as `WithColumnOrder` (src/core/jsql-columns.ts) does.
 */
type TableWithColumn<Old extends JsqlDataShape<"table">, Col extends string, Type, Facts, Spelling extends string> = {
	[P in keyof Old]-?: [P, Old[P]]
}[keyof Old] extends infer Own extends Pair
	? FromEntries<
			| (Own extends readonly [AddColumnFields, unknown] ? never : Own)
			| ["columns", WithEntry<Old["columns"], Col, Type>]
			| [
					"column_facts",
					WithEntry<
						Old["column_facts"] extends Record<string, unknown> ? Old["column_facts"] : {},
						Col,
						Facts
					>,
			  ]
			| (Old extends { order: infer O extends readonly string[] }
					? ["order", [...O, Col]] | SpelledField<Old, Col, Spelling>
					: Old extends { spelled: infer S }
						? ["spelled", S]
						: never)
		>
	: never

/** `spelled` after the new column: with its spelling, else as it was (absent stays absent). */
type SpelledField<Old, Col extends string, Spelling extends string> = [Spelling] extends [never]
	? Old extends { spelled: infer S }
		? ["spelled", S]
		: never
	: ["spelled", ReplaceProp<Old extends { spelled: infer S } ? S : {}, Col, Spelling>]

/** `T` with the new key `K` (not in `T`): its pairs and one more, no filtering (see `ReplaceProp`, #192). */
type WithEntry<T, K extends string, V> = { [P in keyof T]-?: [P, T[P]] }[keyof T] extends infer E extends Pair
	? PlainCopy<FromEntries<E | [K, V]>>
	: never

/**
 * The facts of a column (CORE-1, CORE-18, PGT-6; `{}` for none), as `OneCol` (src/parser/parse-create-table-merge.ts)
 * gives them. #192: built from `[key, value]` pairs, so the stored object keeps nothing of the parser state the
 * flags were read in (an object type written in a conditional type keeps it).
 */
export type JsqlColumnFactsOf<
	NotNull extends boolean,
	HasDefault extends boolean,
	Generated extends boolean | "identity",
> = FromEntries<
	Generated extends "identity"
		? ["nullability", "not_null"] | ["generated", true] | ["identity", true]
		: Generated extends true
			? (NotNull extends true ? ["nullability", "not_null"] : never) | ["generated", true]
			: | (NotNull extends true ? ["nullability", "not_null"] : never)
				| (HasDefault extends true ? ["default", true] : never)
>
