import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { ErrorAt, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenEot } from "../lexer/sql-lexer.ts"
import type { TokenIdent } from "../lexer/sql-lexer.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { DbtyperErrorShape, FormatError, Errors, TokenPlace } from "../dbtyper-error.ts"
import type { DbDialectOnlyError } from "../core/dialect.ts"
import type { DialectConstruct } from "../core/dialect-constructs.ts"
import type { SqliteStrictTypeNames } from "../core/dialect-types.ts"
import type { SkipFailedStatement } from "./skip-statement.ts"
import type { JsqlCreateTable, JsqlCreateRowidTable, JsqlDbReplaceData } from "../core/jsql-utils.ts"
import type { JsqlDbViewsSourceCreated } from "../core/jsql-view-walk.ts"
import type { SqlTypeShape } from "../core/sql-type-shape.ts"
import type {
	ColumnDef,
	PkKind,
	StackOrder,
	PendingPkName,
	StackPrimaryKey,
	TableOptions,
} from "./parse-create-table.ts"
import type { PendingSpelled, WithoutPending } from "./parse-create-table-pending.ts"
import type { ColumnsFromStack } from "./parse-create-table-merge.ts"

export type TableConstraintStart =
	TokenKey<"constraint"> | TokenKey<"primary"> | TokenKey<"unique"> | TokenKey<"check"> | TokenKey<"foreign">

/**
 * A table of a dialect with rowid tables (`rowidTables`, SQLite), after the column list `)`: the table options (`STRICT`, `WITHOUT ROWID`, comma separated, SQLT-18), the
 * STRICT type check (SQLT-11), then NOT NULL of the primary key and the rowid alias per table kind (SQLT-13, SQLT-14).
 */
export type ParseRowidTableEnd<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Schema extends string,
	Table extends string,
	Stack extends readonly ColumnDef[],
> =
	SkipToken<Tokens> extends infer R1 extends ParserMonad
		? ParseTableOptions<R1, { strict: false; withoutRowid: false }, Db> extends [
				infer R2 extends ParserMonad,
				infer Opts,
			]
			? Opts extends DbtyperErrorShape
				? SkipFailedStatement<R2, Db, Opts>
				: Opts extends TableOptions
					? Opts["strict"] extends true
						? StrictViolation<Stack> extends false
							? RowidTableBuilt<R2, Db, Schema, Table, Stack, Opts>
							: SkipFailedStatement<R2, Db, FormatError<Errors["STRICT_TABLE_TYPE_NOT_ALLOWED"], []>>
						: RowidTableBuilt<R2, Db, Schema, Table, Stack, Opts>
					: never
			: never
		: never

/** `true` when a column of a STRICT table has a declared type name that STRICT does not allow (SQLT-11). */
type StrictViolation<Stack extends readonly ColumnDef[]> = true extends {
	// a column without a type is not allowed either (SQLite: "missing datatype")
	[I in keyof Stack]: Stack[I][6] extends SqliteStrictTypeNames ? false : true
}[number]
	? true
	: false

/**
 * `STRICT`, `WITHOUT ROWID`, in any order, comma separated; `[rest, options | error]`. PostgreSQL's `PARTITION BY`,
 * `WITH (…)`, `WITHOUT OIDS` and `TABLESPACE` are 1900 (SQLT-18, SQLT-53).
 */
type ParseTableOptions<Tokens extends ParserMonad, Acc extends TableOptions, Db extends JsqlDatabaseShape> =
	PeekToken<Tokens> extends TokenIdent<"strict">
		? AfterTableOption<SkipToken<Tokens>, { strict: true; withoutRowid: Acc["withoutRowid"] }, Db>
		: PeekToken<Tokens> extends TokenIdent<"without">
			? SkipToken<Tokens> extends infer R1 extends ParserMonad
				? PeekToken<R1> extends TokenIdent<"rowid">
					? AfterTableOption<SkipToken<R1>, { strict: Acc["strict"]; withoutRowid: true }, Db>
					: PeekToken<R1> extends TokenIdent<"oids">
						? [R1, PgOnly<Db, "pg-table-storage", PeekToken<Tokens, "place">, PeekToken<R1, "place">>]
						: [R1, FormatError<Errors["EXPECTED_TABLE_OPTION_IN_CREATE_TABLE"], []>]
				: never
			: PeekToken<Tokens> extends TokenKey<";"> | TokenEot
				? [Tokens, Acc]
				: PeekToken<Tokens> extends TokenKey<"partition">
					? SkipToken<Tokens> extends infer R0 extends ParserMonad
						? [R0, PgOnly<Db, "pg-partition", PeekToken<Tokens, "place">, PeekToken<R0, "place">>]
						: never
					: PeekToken<Tokens> extends TokenIdent<"with" | "tablespace">
						? [Tokens, PgOnly<Db, "pg-table-storage", PeekToken<Tokens, "place">>]
						: PeekToken<Tokens> extends TokenIdent<"inherits">
							? [Tokens, PgOnly<Db, "pg-inherits", PeekToken<Tokens, "place">>] // PGT-73
							: [Tokens, FormatError<Errors["EXPECTED_TABLE_OPTION_IN_CREATE_TABLE"], []>]

/** The other-dialect error of `Construct`, or the generic table-option error when the dialect has the construct. */
type PgOnly<
	Db extends JsqlDatabaseShape,
	Construct extends DialectConstruct,
	At extends TokenPlace, // ERR-18 (#393): the option's first token, read on this error path only
	End extends TokenPlace = At,
> =
	DbDialectOnlyError<Db, Construct> extends infer E extends DbtyperErrorShape
		? ErrorAt<E, At, End>
		: FormatError<Errors["EXPECTED_TABLE_OPTION_IN_CREATE_TABLE"], []>

type AfterTableOption<Tokens extends ParserMonad, Acc extends TableOptions, Db extends JsqlDatabaseShape> =
	PeekToken<Tokens> extends TokenKey<",">
		? ParseTableOptions<SkipToken<Tokens>, Acc, Db>
		: PeekToken<Tokens> extends TokenKey<"partition"> // SQLT-18, SQLT-53: PostgreSQL's tail after an option is 1900 too
			? SkipToken<Tokens> extends infer R0 extends ParserMonad
				? [R0, PgOnly<Db, "pg-partition", PeekToken<Tokens, "place">, PeekToken<R0, "place">>]
				: never
			: PeekToken<Tokens> extends TokenIdent<"with" | "tablespace">
				? [Tokens, PgOnly<Db, "pg-table-storage", PeekToken<Tokens, "place">>]
				: [Tokens, Acc]

/** SQLT-18: a WITHOUT ROWID table needs a PRIMARY KEY (a column or a table constraint). */
type RowidTableBuilt<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Schema extends string,
	Table extends string,
	Stack extends readonly ColumnDef[],
	Opts extends TableOptions,
> = Opts["withoutRowid"] extends true
	? true extends { [I in keyof Stack]: Stack[I][5] extends false ? false : true }[number]
		? RowidTableBuiltOk<Tokens, Db, Schema, Table, Stack, Opts>
		: SkipFailedStatement<Tokens, Db, FormatError<Errors["WITHOUT_ROWID_NEEDS_PRIMARY_KEY"], []>>
	: RowidTableBuiltOk<Tokens, Db, Schema, Table, Stack, Opts>

type RowidTableBuiltOk<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Schema extends string,
	Table extends string,
	Stack extends readonly ColumnDef[],
	Opts extends TableOptions,
> =
	ColumnsFromStack<SqlitePrimaryKeys<Stack, Opts>> extends infer M extends {
		cols: Record<string, SqlTypeShape>
		facts: Record<string, unknown>
	}
		? JsqlDbReplaceData<
				WithoutPending<Db>,
				Schema,
				Table,
				Opts["withoutRowid"] extends true
					? JsqlCreateTable<
							M["cols"],
							M["facts"],
							null,
							StackOrder<Stack>,
							PendingSpelled<Db, Stack[number][0]>,
							StackPrimaryKey<Stack>,
							PendingPkName<Db, Schema, Table>
						>
					: JsqlCreateRowidTable<
							M["cols"],
							M["facts"],
							RowidAliasOf<Stack>,
							StackOrder<Stack>,
							PendingSpelled<Db, Stack[number][0]>
						>
			> extends infer NewDb extends JsqlDatabaseShape
			? PeekToken<Tokens> extends TokenKey<";"> | TokenEot
				? // SQLT-86, SCHEMA-Q6: views of a dropped table of this name read the new one
					[SkipToken<Tokens>, JsqlDbViewsSourceCreated<NewDb, Schema, Table>, null]
				: SkipFailedStatement<Tokens, Db, FormatError<Errors["EXPECTED_SEMICOLON"], ["CREATE TABLE"]>>
			: never
		: never

/**
 * SQLT-13, SQLT-14: a primary key column is NOT NULL in a STRICT or WITHOUT ROWID table, or when it is the rowid
 * (alone, declared exactly INTEGER; it is then also optional in INSERT, DML-4); else it stays as declared.
 */
type SqlitePrimaryKeys<Stack extends readonly ColumnDef[], Opts extends TableOptions> = {
	[I in keyof Stack]: Stack[I] extends readonly [
		infer N extends string,
		infer T extends SqlTypeShape,
		infer Nn extends boolean,
		infer D extends boolean,
		infer G extends boolean | "identity",
		infer Pk extends PkKind,
		infer Decl extends string,
	]
		? Pk extends false
			? Stack[I]
			: Opts["withoutRowid"] extends true
				? readonly [N, T, true, D, G, Pk, Decl]
				: Opts["strict"] extends true
					? readonly [N, T, true, D, G, Pk, Decl]
					: [Pk, Decl] extends ["single", "integer"]
						? readonly [N, T, true, true, G, Pk, Decl]
						: readonly [N, T, Nn, D, G, Pk, Decl]
		: never
}

/** SQLT-13, SQLT-15: the name of the column that is the rowid alias (declared exactly INTEGER PRIMARY KEY), else `never`. */
type RowidAliasOf<Stack extends readonly ColumnDef[]> = {
	[I in keyof Stack]: [Stack[I][5], Stack[I][6]] extends ["single", "integer"] ? Stack[I][0] : never
}[number]
