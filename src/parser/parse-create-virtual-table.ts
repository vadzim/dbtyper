import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { JsqlDbGetData, JsqlDbReplaceData } from "../core/jsql-utils.ts"
import type { DialectFact } from "../core/dialect.ts"
import type { ObjectOf } from "../core/type-utils.ts"
import type { ErrorAt, ErrorUpTo, PeekToken, SkipToken, ParserMonad } from "../lexer/parser-monad.ts"
import type { TokenEot, TokenIdent, TokenKey } from "../lexer/sql-lexer.ts"
import type { DbtyperErrorShape, FormatError, Errors } from "../dbtyper-error.ts"
import type { ParseNameParts } from "./parse-qualified-name.ts"
import type { SkipFailedStatement } from "./skip-statement.ts"
import type { ColumnNameToken } from "./parse-create-table-pending.ts"

/**
 * SQLT-57: `CREATE VIRTUAL TABLE [IF NOT EXISTS] [schema.]t USING fts5(…)`. `Tokens` is after `VIRTUAL`. A module the
 * dialect's `virtualTables` fact does not list (`rtree`, `fts4`, `fts5vocab`, a custom one) is SQLT-24's 1916
 * (SQLT-64); so is a CREATE VIRTUAL TABLE that is not followed by TABLE.
 */
export type ParseCreateVirtualTable<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> =
	PeekToken<Tokens> extends TokenKey<"table">
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? PeekToken<R1> extends TokenKey<"if">
				? SkipToken<R1> extends infer R2 extends ParserMonad
					? PeekToken<R2> extends TokenKey<"not">
						? SkipToken<R2> extends infer R3 extends ParserMonad
							? PeekToken<R3> extends TokenKey<"exists">
								? VirtualTableName<SkipToken<R3>, Db, true>
								: SkipFailedStatement<
										R3,
										Db,
										FormatError<Errors["EXPECTED_EXISTS_AFTER_IF_NOT_IN_CREATE_TABLE"], []>
									>
							: never
						: SkipFailedStatement<R2, Db, FormatError<Errors["EXPECTED_NOT_AFTER_IF_IN_CREATE_TABLE"], []>>
					: never
				: VirtualTableName<R1, Db, false>
			: never
		: Unsupported<Tokens, Db>

type Unsupported<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> = SkipFailedStatement<
	Tokens,
	Db,
	FormatError<Errors["SQLITE_UNSUPPORTED_STATEMENT"], ["CREATE VIRTUAL TABLE"]>
>

type VirtualTableNameRow = {
	name: FormatError<Errors["EXPECTED_TABLE_NAME"], ["in CREATE VIRTUAL TABLE"]>
	afterDot: FormatError<Errors["EXPECTED_NAME_AFTER_DOT_IN_QUALIFIED_NAME"], []>
	ends: never
	plain: null
	qualified: null
	skip: true
	home: "default"
	changes: true
}

type VirtualTableName<Tokens extends ParserMonad, Db extends JsqlDatabaseShape, IfNotExists extends boolean> =
	ParseNameParts<Tokens, Db, VirtualTableNameRow> extends [
		infer R extends ParserMonad,
		infer E,
		infer Sch extends string,
		infer Tab extends string,
	]
		? E extends DbtyperErrorShape
			? [R, Db, E]
			: Sch extends keyof Db["schemas"]
				? [IfNotExists, JsqlDbGetData<Db, Sch, Tab>] extends [false, {}]
					? SkipFailedStatement<
							R,
							Db,
							ErrorUpTo<
								FormatError<Errors["TABLE_ALREADY_EXISTS_USE_IF_NOT_EXISTS"], []>,
								PeekToken<Tokens, "place">,
								PeekToken<R, "place">
							>
						>
					: VirtualTableModule<R, Db, Sch, Tab>
				: SkipFailedStatement<
						R,
						Db,
						ErrorAt<
							FormatError<Errors["UNKNOWN_SCHEMA"], [Sch, "CREATE VIRTUAL TABLE"]>,
							PeekToken<Tokens, "place">
						>
					>
		: never

/** After the name: `USING <module>(`; only a module of the `virtualTables` fact is typed. */
type VirtualTableModule<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
> =
	PeekToken<Tokens> extends TokenKey<"using">
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? PeekToken<R1> extends TokenIdent<infer M extends string>
				? Lowercase<M> extends keyof DialectFact<Db, "virtualTables">
					? SkipToken<R1> extends infer R2 extends ParserMonad
						? PeekToken<R2> extends TokenKey<"(">
							? Fts5Arg<
									SkipToken<R2>,
									Db,
									{
										schema: Sch
										table: Tab
										options: DialectFact<Db, "virtualTables">[Lowercase<M> &
											keyof DialectFact<Db, "virtualTables">]
									},
									[],
									never
								>
							: Unsupported<R2, Db>
						: never
					: Unsupported<R1, Db>
				: Unsupported<R1, Db>
			: never
		: Unsupported<Tokens, Db>

/** What the argument loop carries besides the columns: the target and the module's option names. */
type Target = { schema: string; table: string; options: unknown }

/**
 * One argument of `fts5(…)`: an option `name = value` (the value, one token, is not checked), or a column: a bare name,
 * optionally followed by `UNINDEXED` (1921 for anything else after it, or the name `rank` or `rowid`; 1922 for an
 * option name FTS5 does not have). `Order`: the column names so far; `Spelled`: `[key, written]` pairs (SQLT-67).
 */
type Fts5Arg<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	T extends Target,
	Order extends readonly string[],
	Spelled extends readonly [string, string],
> =
	ColumnNameToken<PeekToken<Tokens>, Db> extends infer NameTok
		? NameTok extends TokenIdent<infer Name extends string>
			? SkipToken<Tokens> extends infer R1 extends ParserMonad
				? PeekToken<R1> extends TokenKey<"=">
					? Name extends T["options"]
						? Fts5ArgEnd<SkipToken<SkipToken<R1>>, Db, T, Order, Spelled>
						: SkipFailedStatement<R1, Db, FormatError<Errors["FTS5_UNKNOWN_OPTION"], [Name]>>
					: Name extends "rank" | "rowid"
						? SkipFailedStatement<R1, Db, FormatError<Errors["FTS5_BAD_COLUMN"], [Name]>>
						: Name extends Order[number]
							? SkipFailedStatement<
									R1,
									Db,
									ErrorAt<
										FormatError<Errors["COLUMN_ALREADY_EXISTS"], [Name]>,
										PeekToken<Tokens, "place">
									>
								>
							: Fts5ColumnEnd<
									R1,
									Db,
									T,
									[...Order, Name],
									NameTok extends { written: infer W extends string } ? Spelled | [Name, W] : Spelled,
									Name
								>
				: never
			: SkipFailedStatement<Tokens, Db, FormatError<Errors["EXPECTED_COLUMN_NAME"], ["in CREATE VIRTUAL TABLE"]>>
		: never

/** After a column name, and after `UNINDEXED` (`Unindexed`): only `,` or `)` may follow (a type or a constraint is 1921). */
type Fts5ColumnEnd<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	T extends Target,
	Order extends readonly string[],
	Spelled extends readonly [string, string],
	Name extends string,
	Unindexed extends boolean = false,
> =
	PeekToken<Tokens> extends TokenKey<"," | ")">
		? Fts5ArgEnd<Tokens, Db, T, Order, Spelled>
		: [Unindexed, PeekToken<Tokens>] extends [false, TokenIdent<"unindexed">]
			? Fts5ColumnEnd<SkipToken<Tokens>, Db, T, Order, Spelled, Name, true>
			: SkipFailedStatement<Tokens, Db, FormatError<Errors["FTS5_BAD_COLUMN"], [Name]>>

type Fts5ArgEnd<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	T extends Target,
	Order extends readonly string[],
	Spelled extends readonly [string, string],
> =
	PeekToken<Tokens> extends TokenKey<",">
		? Fts5Arg<SkipToken<Tokens>, Db, T, Order, Spelled>
		: PeekToken<Tokens> extends TokenKey<")">
			? SkipToken<Tokens> extends infer R extends ParserMonad
				? PeekToken<R> extends TokenKey<";"> | TokenEot
					? [SkipToken<R>, Fts5Created<Db, T, Order, Spelled>, null]
					: SkipFailedStatement<R, Db, FormatError<Errors["EXPECTED_SEMICOLON"], ["CREATE VIRTUAL TABLE"]>>
				: never
			: SkipFailedStatement<
					Tokens,
					Db,
					FormatError<Errors["EXPECTED_CLOSE_PAREN_BEFORE_END_OF_CREATE_TABLE"], []>
				>

/** The schema after the CREATE: a new table, or the old one kept (IF NOT EXISTS, SQLT-57). */
type Fts5Created<
	Db extends JsqlDatabaseShape,
	T extends Target,
	Order extends readonly string[],
	Spelled extends readonly [string, string],
> =
	JsqlDbGetData<Db, T["schema"], T["table"]> extends null
		? JsqlDbReplaceData<Db, T["schema"], T["table"], Fts5Table<Order, ObjectOf<Spelled>, T["table"]>>
		: Db

/**
 * SQLT-58: an FTS5 column: TEXT, nullable (SQLT-Q24 A), marked `fts5` so that MATCH accepts it on its left
 * (SQLT-59).
 */
type Fts5Column = { type: "text"; arg: null; nullable: true; fts5: true }

/**
 * An FTS5 table: a rowid table (SQLT-15) whose columns are all {@link Fts5Column}; `fts5` is the name of its
 * table-name column, which with `rank` the scope adds as hidden columns (`TableScopeColumns`, src/parser/parser-scope.ts).
 */
type Fts5Table<Order extends readonly string[], Spelled, Name extends string> = {
	kind: "table"
	columns: { [C in Order[number]]: Fts5Column }
	column_facts: null
	constraints: null
	rowid_table: true
	order: Order
	fts5: Name
} & ({} extends Spelled ? {} : { spelled: Spelled })
