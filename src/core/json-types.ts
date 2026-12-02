/**
 * User-declared JSON types of json/jsonb columns (JSON-9…JSON-11): the `jsonTypes` map of `sqlMigrations`, the
 * `jsonType<T>()` marker, and `JsonText<S>` / `parseJsonText` (RUN-20; SQLite JSON text, JSON-13).
 *
 * The map is normalized once at `sqlMigrations` into the chain's `json_types` (one {@link JsonDecl} per key). After
 * every DDL statement ({@link DeclareJsonColumns}, called from `AsDdlResult`) each declared column that is json/jsonb
 * (SQLite: declared JSON) and not declared yet gets `arg: { json: T; declared: true }`, so the declaration follows the
 * column by name from the statement that creates it (or changes its type) on, and views, subqueries and JSON built
 * from it see `T`. A chain without `jsonTypes` has no `json_types`: one conditional per DDL statement, nothing per query
 * (JSON-16). The stale-key check (2408) runs at `.database()`, against the final schema ({@link JsonTypesThis}).
 */
import type { Errors, FormatError, FormatErrorOf } from "../dbtyper-error.ts"
import type { DialectFact } from "./dialect.ts"
import type { JsqlDatabaseShape } from "./jsql-shapes.ts"
import type { JsqlDbReplaceColumnType } from "./jsql-columns-db.ts"
import type { SqlTypeOf, SqlTypeShape } from "./sql-type-shape.ts"
import type { JsqlDbSetProp } from "./jsql-utils.ts"
import type { LastOf } from "./type-utils.ts"

declare const jsonTypeOf: unique symbol
declare const jsonTextShape: unique symbol

/** JSON-9: the marker `jsonType<T>()` returns: an empty object that carries `T` in its type only. */
type JsonType<T> = { readonly [jsonTypeOf]?: () => T }

/**
 * JSON-13: JSON text (what SQLite's JSON functions return) whose parsed value has the shape `S`. It is a `string`;
 * {@link parseJsonText} returns `S`.
 */
export type JsonText<S> = string & { readonly [jsonTextShape]?: () => S }

/** JSON-9: declares the TS type of a json/jsonb column in `sqlMigrations({ jsonTypes })`; types only (never validated). */
export function jsonType<T>(): JsonType<T> {
	return {}
}

/** JSON-13: `JSON.parse` of JSON text, typed by the shape the text carries. */
export function parseJsonText<S>(text: JsonText<S>): S {
	return JSON.parse(text) as S
}

/** What `jsonTypes` takes: `"table.column"` (default schema) or `"schema.table.column"` keys, `jsonType<T>()` values. */
export type JsonTypesConfig = { readonly [key: string]: JsonType<unknown> }

/** One declaration: the column it names and its TS type. */
type JsonDecl<S extends string, T extends string, C extends string, X, Name extends string = string> = {
	name: Name
	schema: S
	table: T
	column: C
	type: X
}

type DeclOf<Key extends string, DS extends string, X> = Key extends `${infer S}.${infer T}.${infer C}`
	? JsonDecl<S, T, C, X, Key>
	: Key extends `${infer T}.${infer C}`
		? JsonDecl<DS, T, C, X, Key>
		: JsonDecl<"", "", Key, X, Key> // names no column: 2408

type DeclaredTypeOf<M> = M extends { readonly [jsonTypeOf]?: () => infer X } ? X : unknown

type NormalizeJsonTypes<J, DS extends string> = {
	[K in keyof J & string]: DeclOf<K, DS, DeclaredTypeOf<J[K]>>
}

/** The chain's start with its declarations; a chain without `jsonTypes` (`J` = `{}`) is left as it is (JSON-9). */
export type WithJsonTypes<Db extends JsqlDatabaseShape, J, DS extends string> = [keyof J] extends [never]
	? Db
	: JsqlDbSetProp<Db, "json_types", NormalizeJsonTypes<J, DS>>

/** The `arg` of a declared column: its TS type, marked so that it is declared once and found again (2408). */
/** `column` is the key as written (`users.settings`): JSON-12 names it in 2309. */
type DeclaredArg<X, Name extends string> = { json: X; declared: true; column: Name }

/** The column a declaration names: its shape, or `null` when no table of the chain has it. */
type ColumnOf<
	Db extends JsqlDatabaseShape,
	S extends string,
	T extends string,
	C extends string,
> = S extends keyof Db["schemas"]
	? Db["schemas"][S] extends { sets: infer Sets }
		? T extends keyof Sets
			? Sets[T] extends { kind: "table"; columns: infer Cols }
				? C extends keyof Cols
					? Cols[C]
					: null
				: null
			: null
		: null
	: null

/**
 * A column a key may name (JSON-10): json/jsonb on PostgreSQL; on SQLite a column declared `JSON` (SQLT-8), which
 * is TEXT with the `arg` mark `"json"` (src/parser/parse-create-table-columns.ts) or already declared.
 */
type IsJsonColumn<Col> = Col extends SqlTypeShape
	? Col["type"] extends "json" | "jsonb"
		? true
		: Col["arg"] extends "json" | { declared: true }
			? true
			: false
	: false

type PendingDecls<Db extends JsqlDatabaseShape, N> = {
	[K in keyof N]: N[K] extends JsonDecl<infer S, infer T, infer C, unknown>
		? ColumnOf<Db, S, T, C> extends infer Col
			? IsJsonColumn<Col> extends true
				? Col extends { arg: { declared: true } }
					? never
					: N[K]
				: never
			: never
		: never
}[keyof N]

type DeclareAll<Db extends JsqlDatabaseShape, P> = [P] extends [never]
	? Db
	: LastOf<P> extends infer D
		? D extends JsonDecl<infer S, infer T, infer C, infer X, infer Name>
			? ColumnOf<Db, S, T, C> extends infer Col extends SqlTypeShape
				? DeclareAll<
						JsqlDbReplaceColumnType<
							Db,
							S,
							T,
							C,
							SqlTypeOf<Col["type"], DeclaredArg<X, Name>, Col["nullable"]>
						>,
						Exclude<P, D>
					>
				: Db
			: Db
		: Db

/** JSON-10: after a DDL statement, the declared columns that are JSON columns now and not declared yet get their type. */
export type DeclareJsonColumns<Db extends JsqlDatabaseShape> = Db extends { json_types: infer N }
	? DeclareAll<Db, PendingDecls<Db, N>>
	: Db

/** A declared column's shape without its declaration: `arg` back to what the column had (SQLite: the `JSON` mark). */
type Undeclared<Col extends SqlTypeShape> = Col["arg"] extends { declared: true }
	? SqlTypeOf<Col["type"], Col["type"] extends "json" | "jsonb" ? null : "json", Col["nullable"]>
	: Col

/**
 * JSON-10: the declaration follows the column by name, so a renamed column (RENAME COLUMN, its table's RENAME TO)
 * loses it; {@link DeclareJsonColumns} after the statement declares what a key names under the new names. A chain
 * without `jsonTypes` pays one conditional per rename.
 */
export type UndeclareRenamedColumn<
	Db extends JsqlDatabaseShape,
	S extends string,
	T extends string,
	C extends string,
> = Db extends { json_types: unknown }
	? ColumnOf<Db, S, T, C> extends infer Col extends SqlTypeShape
		? Col["arg"] extends { declared: true }
			? JsqlDbReplaceColumnType<Db, S, T, C, Undeclared<Col>>
			: Db
		: Db
	: Db

/** {@link UndeclareRenamedColumn} for every column of a renamed table's `Data`. */
export type UndeclareRenamedTable<Db extends JsqlDatabaseShape, Data> = Db extends { json_types: unknown }
	? {
			[K in keyof Data]: K extends "columns"
				? { [C in keyof Data[K]]: Undeclared<Data[K][C] & SqlTypeShape> }
				: Data[K]
		}
	: Data

/** The keys of `json_types` that name no JSON column of `Db`. */
type StaleKeys<Db extends JsqlDatabaseShape, N> = {
	[K in keyof N]: N[K] extends JsonDecl<infer S, infer T, infer C, unknown>
		? IsJsonColumn<ColumnOf<Db, S, T, C>> extends true
			? never
			: K
		: never
}[keyof N]

type StaleKeyMessage<Db extends JsqlDatabaseShape, K> =
	FormatError<
		Errors["JSON_TYPES_KEY_NAMES_NO_JSON_COLUMN"],
		[K & string, DialectFact<Db, "jsonColumnKind">]
	> extends { __sql_parser_error_code__: infer Code extends number; __sql_parser_error__: infer Msg extends string }
		? `error [dbtyper:${Code}]: ${Msg}`
		: never

/**
 * JSON-10: the `this` type `.database()` requires. Every key must name a JSON column of the final schema; a stale key
 * (a typo, a rename, a column of another type) makes the `.database()` call a compile error whose text is the 2408
 * message (the schema is known only after the last `apply`, so the error cannot sit on the `jsonTypes` key itself).
 */
export type JsonTypesThis<Db extends JsqlDatabaseShape> = Db extends { json_types: infer N }
	? StaleKeys<Db, N> extends infer K
		? [K] extends [never]
			? unknown
			: { [M in StaleKeyMessage<Db, K>]: true }
		: unknown
	: unknown

/**
 * JSON-11: a value written to a declared column. A value with a structural JSON type must fit `T` (arrays built by
 * the query are readonly, so `T` is compared read-only); a literal, a parameter or a `JsonValue` is not checked
 * (JSON-Q6). The error is the site's usual mismatch error, naming the column and the first key that does not fit.
 */
export type JsonAssignmentCheck<Col extends SqlTypeShape, Val, Name extends string, Select extends boolean> = [
	Val,
] extends [never]
	? true
	: Col["arg"] extends { declared: true; json: infer T }
		? Val extends { arg: { json: infer V } }
			? [V] extends [DeepReadonly<T>]
				? true
				: FormatErrorOf<
						Select extends true
							? Errors["INSERT_SELECT_TYPE_MISMATCH_FOR_COLUMN"]
							: Errors["INCOMPATIBLE_VALUE_TYPE_FOR_COLUMN"],
						[`${Name}${KeyNote<V, T>}`]
					>
			: true
		: true

type DeepReadonly<T> = T extends readonly unknown[]
	? { readonly [I in keyof T]: DeepReadonly<T[I]> }
	: T extends object
		? { readonly [K in keyof T]: DeepReadonly<T[K]> }
		: T

type RequiredKeys<T> = { [K in keyof T]-?: {} extends Pick<T, K> ? never : K }[keyof T]

/** `: key k does not fit the declared JSON type`, for the first key of the object `V` that does not fit `T`. */
type KeyNote<V, T> = V extends readonly unknown[]
	? ""
	: [V, T] extends [object, object]
		? (
				{
					[K in keyof V]: K extends keyof T ? ([V[K]] extends [DeepReadonly<T[K]>] ? never : K) : never
				}[keyof V] extends infer Bad
					? [Bad] extends [never]
						? Exclude<RequiredKeys<T>, keyof V>
						: Bad
					: never
			) extends infer Key
			? [Key] extends [never]
				? ""
				: `: key ${LastOf<Key> & string} does not fit the declared JSON type`
			: ""
		: ""
