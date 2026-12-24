import type { JsqlDbViewsSourceCreated } from "../core/jsql-view-walk.ts"
import type { JsqlDatabaseShape, JsqlSchemaShape, JsqlSelectStatementResult } from "../core/jsql-shapes.ts"
import type { ErrorAtName, ErrorUpTo, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenEot } from "../lexer/sql-lexer.ts"
import type { OutputRelation } from "./parser-scope.ts"
import type { TokenIdent } from "../lexer/sql-lexer.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { DbtyperErrorShape, FormatError, Errors, TokenPlace } from "../dbtyper-error.ts"
import type { ParseQualifiedTableName } from "./parse-qualified-table-name.ts"
import type { DialectFact } from "../core/dialect.ts"
import type { SkipFailedExpression, SkipFailedStatement } from "./skip-statement.ts"
import type {
	DefaultPrimaryKeyName,
	JsqlCreateTable,
	JsqlCreateRowidTable,
	JsqlDbGetSchema,
	JsqlDbGetData,
	JsqlDbReplaceData,
} from "../core/jsql-utils.ts"
import type { SqlTypeShape, NonNull } from "../core/sql-type-shape.ts"
import type { EmptyExpressionParams, ExpressionParamsShape } from "./parse-expression-ast.ts"
import type { ParseSelectExpression } from "./parse-select.ts"
import type { ParseCreateTableBody } from "./parse-create-table-columns.ts"
import type { SortedNames } from "./name-suggest.ts"
import type { WithoutPending } from "./parse-create-table-pending.ts"
import type { ParseTableTail } from "./parse-create-table-partition.ts"
import type { ParseCreatePartitionOf } from "./parse-create-table-partition-of.ts"

export type ParseCreateTable<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
	Temp extends boolean = false,
> = ParseCreateTableCounted<SkipToken<Tokens, "create table">, Db, Params, Temp> // LIM-16: past 400, 5505

type ParseCreateTableCounted<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	Temp extends boolean,
> =
	PeekToken<Tokens> extends TokenKey<"if">
		? SkipToken<Tokens> extends infer A0 extends ParserMonad
			? PeekToken<A0> extends TokenKey<"not">
				? SkipToken<A0> extends infer A1 extends ParserMonad
					? PeekToken<A1> extends TokenKey<"exists">
						? ParseCreateTableQualified<SkipToken<A1>, Db, true, Params, Temp>
						: SkipFailedExpression<
									A1,
									FormatError<Errors["EXPECTED_EXISTS_AFTER_IF_NOT_IN_CREATE_TABLE"], []>
							  > extends [infer Rest extends ParserMonad, infer Err]
							? [Rest, Db, Err]
							: never
					: never
				: SkipFailedStatement<A0, Db, FormatError<Errors["EXPECTED_NOT_AFTER_IF_IN_CREATE_TABLE"], []>>
			: never
		: ParseCreateTableQualified<Tokens, Db, false, Params, Temp>

/** A column of the stack is (part of) the PRIMARY KEY already: a second one is error 1519 in both engines. */
export type HasPrimaryKey<Stack extends readonly ColumnDef[], Pk extends PkKind = false> = [
	Exclude<Stack[number][5] | Pk, false>,
] extends [never]
	? false
	: true

/** The PRIMARY KEY columns of a finished column stack (CORE-15, SEL-27), `never` when it has none. */
export type StackPrimaryKey<Stack extends readonly ColumnDef[], Acc extends string = never> = Stack extends readonly [
	infer H extends ColumnDef,
	...infer R extends readonly ColumnDef[],
]
	? StackPrimaryKey<R, H[5] extends false ? Acc : Acc | H[0]>
	: Acc

/**
 * The PRIMARY KEY's constraint name: the one given with `CONSTRAINT n` (#207: inline too), else `<table>_pkey`, with
 * PostgreSQL's numeric suffix when that name is taken (PGT-40).
 */
export type PendingPkName<Db extends JsqlDatabaseShape, Schema extends string, Table extends string> = Db extends {
	pendingPkName: infer N extends string
}
	? N
	: DefaultPrimaryKeyName<Db, Schema, Table>

/** The error of a second PRIMARY KEY in one CREATE TABLE. */
export type MultiplePrimaryKeys<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Table extends string,
> = SkipFailedStatement<Tokens, Db, FormatError<Errors["MULTIPLE_PRIMARY_KEYS"], [Table]>>

/** The column names of a column stack in declaration order (#150). */
export type StackOrder<
	Stack extends readonly ColumnDef[],
	Acc extends readonly string[] = [],
> = Stack extends readonly [infer H extends ColumnDef, ...infer R extends readonly ColumnDef[]]
	? StackOrder<R, [...Acc, H[0]]>
	: Acc

/**
 * One column while it is being parsed (CORE-15): name, type (its `nullable` is the declared NULL / NOT NULL),
 * NOT NULL by any constraint (NOT NULL, PRIMARY KEY; CORE-1), has a DEFAULT, is a generated column (CORE-18).
 */
export type ColumnDef = readonly [string, SqlTypeShape, boolean, boolean, boolean | "identity", PkKind, string]

/**
 * How a column is part of the PRIMARY KEY: alone (`single`: inline, or a one-column table constraint) or with others.
 * SQLite decides NOT NULL and the rowid alias from it at the end of the table (SQLT-13, SQLT-14).
 */
export type PkKind = false | "single" | "composite"

/** The table options of a SQLite CREATE TABLE after `)` (SQLT-11, SQLT-14, SQLT-18). */
export type TableOptions = { strict: boolean; withoutRowid: boolean }

type ParseCreateTableQualifiedWhenSchKnown<
	R extends ParserMonad,
	Db extends JsqlDatabaseShape,
	IfNotExists extends boolean,
	Sch extends keyof Db["schemas"] & string,
	Tab extends string,
	Params extends ExpressionParamsShape,
	NameAt extends string,
> =
	JsqlDbGetData<Db, Sch, Tab> extends infer Entry
		? Entry extends null
			? ParseCreateTableOpenParenOrAs<R, Db, Sch, Tab, Params>
			: IfNotExists extends true
				? // #172: the statement is still read and checked (as if the table were new), and the schema is kept
					ParseCreateTableOpenParenOrAs<R, JsqlDbReplaceData<Db, Sch, Tab, null>, Sch, Tab, Params> extends [
						infer R2 extends ParserMonad,
						unknown,
						infer Err,
					]
					? [R2, Db, Err]
					: never
				: SkipFailedStatement<
						R,
						Db,
						ErrorUpTo<
							FormatError<Errors["TABLE_ALREADY_EXISTS_USE_IF_NOT_EXISTS"], []>,
							TokenPlace<NameAt, "token">,
							PeekToken<R, "place">
						>
					>
		: never

/** `NameAt`: the text after the name's first token, where an unknown schema points (#384). */
type ParseCreateTableQualifiedWhenNameOk<
	R extends ParserMonad,
	Db extends JsqlDatabaseShape,
	IfNotExists extends boolean,
	Sch extends string,
	Tab extends string,
	Params extends ExpressionParamsShape,
	NameAt extends string,
> =
	JsqlDbGetSchema<Db, Sch> extends JsqlSchemaShape
		? Sch extends keyof Db["schemas"]
			? ParseCreateTableQualifiedWhenSchKnown<
					R,
					Db,
					IfNotExists,
					Sch & keyof Db["schemas"] & string,
					Tab,
					Params,
					NameAt
				>
			: never
		: SkipFailedStatement<R, Db, ErrorAtName<FormatError<Errors["UNKNOWN_SCHEMA"], [Sch, "CREATE TABLE"]>, NameAt>>

type ParseCreateTableQualified<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	IfNotExists extends boolean,
	Params extends ExpressionParamsShape,
	Temp extends boolean,
> =
	ParseQualifiedTableName<Tokens, Db> extends [
		infer R extends ParserMonad,
		infer E,
		infer Sch extends string,
		infer Tab extends string,
	]
		? E extends null
			? ParseCreateTableQualifiedWhenNameOk<
					R,
					Db,
					IfNotExists,
					Temp extends true ? "temp" : Sch,
					Tab,
					Params,
					PeekToken<Tokens, "after">
				>
			: [R, Db, E extends DbtyperErrorShape ? E : FormatError<Errors["INVALID_CREATE_TABLE_NAME_PARSE"], []>]
		: never

type ParseCreateTableOpenParenOrAs<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Schema extends string,
	Table extends string,
	Params extends ExpressionParamsShape,
> =
	PeekToken<Tokens> extends TokenKey<"as">
		? ParseCreateTableAsSelect<SkipToken<Tokens>, Db, Schema, Table, Params>
		: PeekToken<Tokens> extends TokenKey<"partition">
			? ParseCreatePartitionOf<Tokens, Db, Schema, Table>
			: ParseCreateTableOpenParen<Tokens, Db, Schema, Table>

/** `CREATE TABLE name AS SELECT …` (CORE-19): the columns are the SELECT's output columns, all nullable. */
type ParseCreateTableAsSelect<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Schema extends string,
	Table extends string,
	Params extends ExpressionParamsShape,
> =
	PeekToken<Tokens> extends TokenIdent<"with">
		? ParseCreateTableAsSelectRun<Tokens, Db, Schema, Table, Params>
		: PeekToken<Tokens> extends TokenKey<"select">
			? ParseCreateTableAsSelectRun<SkipToken<Tokens>, Db, Schema, Table, Params>
			: SkipFailedStatement<
					Tokens,
					Db,
					FormatError<Errors["EXPECTED_SELECT_OR_WITH_AFTER_AS_IN_CREATE_TABLE"], []>
				>

type ParseCreateTableAsSelectRun<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Schema extends string,
	Table extends string,
	Params extends ExpressionParamsShape,
> =
	ParseSelectExpression<Tokens, Db, Params> extends [infer R extends ParserMonad, infer _Db2, infer Res]
		? Res extends DbtyperErrorShape
			? [R, Db, Res]
			: Res extends JsqlSelectStatementResult
				? JsqlDbReplaceData<Db, Schema, Table, CreateTableAsShape<Db, Res>> extends infer NewDb extends
						JsqlDatabaseShape
					? PeekToken<R> extends TokenKey<";"> | TokenEot
						? [SkipToken<R>, JsqlDbViewsSourceCreated<NewDb, Schema, Table>, null] // SQLT-86, SCHEMA-Q6
						: SkipFailedStatement<R, Db, FormatError<Errors["EXPECTED_SEMICOLON"], ["CREATE TABLE"]>>
					: never
				: never
		: never

/**
 * CORE-19: the table of `CREATE TABLE … AS SELECT`: the output columns (all nullable) in output order (#150). Where names
 * match case-insensitively (SQLite, fact `foldQuoted`), the keys are folded and the output names kept as the declared
 * spellings (SQLT-67), as for a view (`OutputRelation`).
 */
type CreateTableAsShape<Db extends JsqlDatabaseShape, Res extends JsqlSelectStatementResult> =
	OutputRelation<
		Db,
		{ [K in keyof Res["returning"]]: NullableType<Res["returning"][K]> },
		Res extends { order: infer O extends readonly string[] } ? O : SortedNames<keyof Res["returning"] & string>
	> extends infer Rel extends { columns: Record<string, SqlTypeShape>; order: readonly string[] }
		? DialectFact<Db, "lexer">["foldQuoted"] extends true
			? JsqlCreateRowidTable<
					Rel["columns"],
					null,
					never,
					Rel["order"],
					Rel extends { spelled: infer Sp } ? Sp : {}
				>
			: JsqlCreateTable<Rel["columns"], null, null, Rel["order"]>
		: never

type NullableType<T> = T extends SqlTypeShape ? { type: T["type"]; arg: T["arg"]; nullable: true } : never

export type NotNullType<T extends SqlTypeShape> = NonNull<T>

type ParseCreateTableOpenParen<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Schema extends string,
	Table extends string,
> =
	PeekToken<Tokens> extends infer OpenTok
		? SkipToken<Tokens> extends infer AfterOpen extends ParserMonad
			? OpenTok extends TokenKey<"(">
				? ParseCreateTableBody<AfterOpen, WithoutPending<Db>, Schema, Table, []>
				: SkipFailedExpression<
							AfterOpen,
							FormatError<Errors["EXPECTED_OPEN_PAREN_BEFORE_COLUMN_LIST_IN_CREATE_TABLE"], []>
					  > extends [infer Rest extends ParserMonad, infer Err]
					? [Rest, Db, Err]
					: never
			: never
		: never

/** After `)`: the table tail (PGT-49, PGT-50: `PARTITION BY`, `WITH`, `TABLESPACE`), then `;` or the end. */
export type ParseCreateTableCloseParenAndSemi<
	Tokens extends ParserMonad,
	NewDb extends JsqlDatabaseShape,
	Schema extends string,
	Table extends string,
> =
	PeekToken<Tokens> extends TokenKey<")">
		? ParseTableTail<SkipToken<Tokens>, NewDb, Schema, Table>
		: SkipFailedStatement<
				SkipToken<Tokens>,
				NewDb,
				FormatError<Errors["EXPECTED_CLOSE_PAREN_BEFORE_END_OF_CREATE_TABLE"], []>
			>
