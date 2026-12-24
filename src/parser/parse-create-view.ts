import type {
	JsqlDatabaseShape,
	JsqlDataShape,
	JsqlSchemaShape,
	JsqlSelectStatementResult,
} from "../core/jsql-shapes.ts"
import type { JsqlCreateView, JsqlDbGetSchema, JsqlDbGetData, JsqlDbReplaceData } from "../core/jsql-utils.ts"
import type { ErrorAt, ErrorAtName, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenEot, TokenIdent, TokenKey } from "../lexer/sql-lexer.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { ErrorAtRepeatedName } from "./error-at-listed-name.ts"
import type { DbtyperErrorShape, FormatError, Errors } from "../dbtyper-error.ts"
import type { ParseNameParts } from "./parse-qualified-name.ts"
import type { SkipBracketedUntil, SkipFailedStatement } from "./skip-statement.ts"
import type { EmptyExpressionParams, ExpressionParamsShape } from "./parse-expression-ast.ts"
import type { ApplyCteColumnList, ParseCteColumnList } from "./parse-select-cte.ts"
import type { ParseSelectExpression } from "./parse-select.ts"
import type { DbDialectOnlyError, DialectFact } from "../core/dialect.ts"
import type { ParseParenQuery } from "./parse-select-set-op.ts"
import type { FirstDuplicateName } from "./set-operation-types.ts"
import type { FoldedNames, OutputOrder, OutputRelation } from "./parser-scope.ts"
import type { SqlTypeShape } from "../core/sql-type-shape.ts"
import type { UntrackedRead, ViewColumnOf } from "../core/jsql-view-lineage.ts"
import type { FromEntries } from "../core/type-utils.ts"
import type { JsqlViewSelectNamed, JsqlViewWithLeftOut } from "../core/jsql-view-new-names.ts"
import type { ViewQueryDb } from "./parse-select-follow.ts"
import type { PositionalFollow, PositionalReads, PositionalTypes } from "./parse-select-view-types.ts"
import type { FirstArm } from "./parse-select-set-op.ts"
import type { ArmsHead, JsqlViewBreaksOf } from "../core/jsql-view-reads.ts"
import type { JsqlDbViewsSourceCreated } from "../core/jsql-view-walk.ts"

type ViewNameRow = {
	name: FormatError<Errors["EXPECTED_VIEW_NAME_IN_CREATE_VIEW"], []>
	afterDot: FormatError<Errors["EXPECTED_VIEW_NAME_AFTER_DOT_IN_CREATE_VIEW"], []>
	ends: TokenKey<"as" | "(">
	plain: FormatError<Errors["EXPECTED_AS_OR_DOT_BEFORE_VIEW_NAME"], []>
	qualified: FormatError<Errors["EXPECTED_AS_AFTER_QUALIFIED_VIEW_NAME"], []>
	skip: true
	home: "default"
	changes: true
}

/**
 * `view_name AS` or `schema.view_name AS` (unlike {@link ParseQualifiedTableName}, not followed by `(`).
 * Success: `[rest before AS, null, schema, viewName]`.
 */
type ParseQualifiedViewName<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> = ParseNameParts<
	Tokens,
	Db,
	ViewNameRow
>

/**
 * `NameAt`: the text after the view name's first token, where 3910 points; `ListAt`: the text after the `(` of the
 * column list, where 3410 finds the repeated name (ERR-14, #391; both read on the error path only).
 */
type ParseCreateViewAfterSelect<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Schema extends string,
	Name extends string,
	Sel extends JsqlSelectStatementResult,
	Cols,
	NameAt extends string,
	ListAt extends string,
> = (
	Cols extends readonly string[]
		? FirstDuplicateName<DialectFact<Db, "lexer">["foldQuoted"] extends true ? FoldedNames<Cols> : Cols>
		: never
) extends infer Dup
	? [Dup] extends [never]
		? ParseCreateViewPadded<Tokens, Db, Schema, Name, Sel, PadColumnList<Db, Cols, OutputOrder<Sel>>, NameAt>
		: DialectFact<Db, "viewsFollowTables"> extends true
			? // SQLT-84, #441: SQLite names a repeat in the column list `<name>:1` (JsqlViewSelectNamed), with its type
				ParseCreateViewListed<Tokens, Db, Schema, Name, Sel & PositionalTypes<Sel>, Cols, NameAt>
			: // SCHEMA-17, #442: PostgreSQL rejects a name given twice in the view's column list (#441 made it 3410)
				SkipFailedStatement<
					Tokens,
					Db,
					ErrorAtRepeatedName<
						FormatError<
							Errors["DUPLICATE_VIEW_COLUMN"],
							[Name, Dup & string, "more than once in the column list"]
						>,
						ListAt,
						Dup & string
					>
				>
	: never

/** The names the rest of the select keeps after a shorter list's names (`Old`, those of the select, from `Cols`' length on). */
type KeptNames<Cols extends readonly unknown[], Old> = Cols extends readonly [
	unknown,
	...infer CRest extends readonly unknown[],
]
	? Old extends readonly [unknown, ...infer ORest]
		? KeptNames<CRest, ORest>
		: []
	: Old extends readonly string[]
		? Old
		: []

/**
 * SCHEMA-17, #442: PostgreSQL renames the first columns by a shorter list and the rest keep their names (the list
 * then has the select's length); a longer list stays as it is, 3910 (SQLite: every other length too).
 */
type PadColumnList<Db extends JsqlDatabaseShape, Cols, Old> = Cols extends readonly string[]
	? DialectFact<Db, "shortViewColumnList"> extends true
		? [...Cols, ...KeptNames<Cols, Old>]
		: Cols
	: Cols

/**
 * A padded list can repeat a kept name (`w (a) as select b, a`): SCHEMA-17's 3911 (#443; PostgreSQL 16 says
 * `column "a" specified more than once`, 42701, checked on a PG16 docker), at the view's name.
 */
type ParseCreateViewPadded<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Schema extends string,
	Name extends string,
	Sel extends JsqlSelectStatementResult,
	Cols,
	NameAt extends string,
> = (Cols extends readonly string[] ? FirstDuplicateName<Cols> : never) extends infer Dup
	? [Dup] extends [never]
		? ParseCreateViewListed<Tokens, Db, Schema, Name, Sel, Cols, NameAt>
		: SkipFailedStatement<
				Tokens,
				Db,
				ErrorAtName<
					FormatError<
						Errors["DUPLICATE_VIEW_COLUMN"],
						[Name, Dup & string, "in the column list and kept from the SELECT"]
					>,
					NameAt
				>
			>
	: never

/** The view's select `Sel` renamed by its column list `Cols` (SQLite: named), stored. */
type ParseCreateViewListed<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Schema extends string,
	Name extends string,
	Sel extends JsqlSelectStatementResult,
	Cols,
	NameAt extends string,
> =
	ApplyCteColumnList<Sel, Cols> extends infer Listed extends JsqlSelectStatementResult
		? ParseCreateViewStore<
				Tokens,
				Db,
				Schema,
				Name,
				JsqlViewSelectNamed<Db, Listed>,
				PositionalReads<Cols extends readonly string[] ? Sel : JsqlViewSelectNamed<Db, Listed>>, // #423: as named
				// SQLT-84: a column-list name is the view's own: SQLite neither renames it nor re-expands under it
				Cols extends readonly string[] ? [] : PositionalFollow<JsqlViewSelectNamed<Db, Listed>>,
				// SQLT-86: but a `*` under it still widens the select, and the list no longer matches
				| SetOpArms<Sel>
				| (Cols extends readonly string[] ? [`${ArmsHead}=`, { [I in keyof Cols]: "" }, FirstArm<Sel>] : never)
			>
		: SkipFailedStatement<Tokens, Db, ErrorAtName<FormatError<Errors["VIEW_COLUMN_LIST_MISMATCH"], [Name]>, NameAt>>

/** SQLT-86: the arm list of the view's set operation (`never`: none). */
type SetOpArms<Sel> = Sel extends { arms: infer A extends readonly unknown[] } ? A : never

/**
 * #419: the view's `view_columns` keyed by its column names (`Order`): per column, what it reads (a column without a
 * known read is untracked), what it follows (`Follow`, by position; `never` there: nothing) and its base name
 * (`Bases`, by name). Built with `FromEntries` (exported by the package), so a declaration file can name it (#312).
 */
type ViewColumns<
	Order extends readonly string[],
	Reads extends readonly unknown[],
	Follow extends readonly unknown[],
	Bases,
> = {
	[I in keyof Order & `${number}`]: [
		Order[I],
		ViewColumnOf<
			I extends keyof Reads ? Reads[I] : UntrackedRead,
			I extends keyof Follow ? ([Follow[I]] extends [never] ? null : Follow[I]) : null,
			Order[I] extends keyof Bases ? Bases[Order[I]] : null
		>,
	]
}[keyof Order & `${number}`] extends infer P extends readonly [PropertyKey, unknown]
	? FromEntries<P>
	: never

type ParseCreateViewStore<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Schema extends string,
	Name extends string,
	Sel extends JsqlSelectStatementResult,
	Reads extends readonly unknown[],
	Follow extends readonly unknown[] = [],
	Arms = never,
> =
	PeekToken<Tokens> extends TokenIdent<"with">
		? // PGT-20: `CREATE MATERIALIZED VIEW … WITH [NO] DATA`
			SkipToken<Tokens> extends infer R1 extends ParserMonad
			? PeekToken<R1> extends TokenIdent<"no"> | TokenKey<"no">
				? SkipToken<R1> extends infer R2 extends ParserMonad
					? ParseCreateViewStore<SkipToken<R2>, Db, Schema, Name, Sel, Reads, Follow, Arms>
					: never
				: ParseCreateViewStore<SkipToken<R1>, Db, Schema, Name, Sel, Reads, Follow, Arms>
			: never
		: PeekToken<Tokens> extends TokenKey<";"> | TokenEot
			? JsqlDbReplaceData<
					Db,
					Schema,
					Name,
					OutputRelation<Db, Sel["returning"], OutputOrder<Sel>> extends infer Rel extends {
						columns: Record<string, SqlTypeShape>
					}
						? JsqlCreateView<
								Rel["columns"],
								Rel extends { order: infer O extends readonly string[] } ? O : readonly string[],
								Rel extends { spelled: infer Sp } ? Sp : {},
								Sel extends { user_types: infer U } ? { [K in keyof U]: U[K] } : {},
								Rel extends { order: infer O extends readonly string[] }
									? ViewColumns<O, Reads, Follow, Sel extends { view_bases: infer B } ? B : {}>
									: { [K in keyof Rel["columns"]]: ViewColumnOf<UntrackedRead> },
								JsqlViewBreaksOf<Sel extends { view_marks: infer M } ? M : never, Arms>
							> extends infer View extends JsqlDataShape
							? JsqlViewWithLeftOut<View, Sel> // #425: with the columns SQLite numbers at random
							: never
						: never
				> extends infer NewDb
				? NewDb extends JsqlDatabaseShape
					? [SkipToken<Tokens>, ViewsReadIt<NewDb, Schema, Name>, null]
					: never
				: never
			: SkipFailedStatement<Tokens, Db, FormatError<Errors["EXPECTED_SEMICOLON"], ["CREATE VIEW"]>>

/** SCHEMA-17, #315: views over an earlier view of this name read this one (SQLT-86, #423: a DROP VIEW broke them). */
type ViewsReadIt<Db extends JsqlDatabaseShape, S extends string, N extends string> = JsqlDbViewsSourceCreated<
	Db,
	S,
	N,
	`${S}.${N}.${string}`
>

/** The view's query: after `SELECT`, or after `(` of a parenthesized query (#247). */
type ParseViewQuery<
	R2 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	Paren extends boolean,
> = Paren extends true ? ParseParenQuery<R2, Db, Params> : ParseSelectExpression<R2, Db, Params>

type ParseCreateViewSelectAndSemi<
	R2 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends keyof Db["schemas"] & string,
	Vname extends string,
	Params extends ExpressionParamsShape,
	Cols,
	IfNotExists extends boolean | "replace",
	NameAt extends string,
	ListAt extends string,
	Paren extends boolean = false,
> = (
	JsqlDbGetData<Db, Sch, Vname> extends null
		? true
		: IfNotExists extends "replace"
			? JsqlDbGetData<Db, Sch, Vname> extends JsqlDataShape<"view">
				? true
				: false
			: false
) extends true
	? // #207: the select names the domain and composite types it reads (`pendingView`, see `WithViewUserTypes`)
		ParseViewQuery<R2, ViewQueryDb<Db, PeekToken<R2>, Cols>, Params, Paren> extends [
			infer R3 extends ParserMonad,
			infer _Db2,
			infer Res,
		]
		? Res extends DbtyperErrorShape
			? [R3, Db, Res]
			: Res extends JsqlSelectStatementResult
				? ParseCreateViewAfterSelect<R3, Db, Sch, Vname, Res, Cols, NameAt, ListAt>
				: never
		: never
	: IfNotExists extends true
		? SkipBracketedUntil<R2> extends [infer Rest extends ParserMonad, unknown]
			? [SkipToken<Rest>, Db, null]
			: never
		: SkipFailedStatement<
				R2,
				Db,
				ErrorAtName<FormatError<Errors["VIEW_OR_TABLE_ALREADY_EXISTS_IN_SCHEMA"], []>, NameAt>
			>

type ParseCreateViewAfterAs<
	R1 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends keyof Db["schemas"] & string,
	Vname extends string,
	Params extends ExpressionParamsShape,
	Cols,
	IfNotExists extends boolean | "replace",
	NameAt extends string,
	ListAt extends string,
> =
	PeekToken<R1> extends TokenIdent<"with">
		? ParseCreateViewSelectAndSemi<R1, Db, Sch, Vname, Params, Cols, IfNotExists, NameAt, ListAt>
		: PeekToken<R1> extends TokenKey<"select">
			? ParseCreateViewSelectAndSemi<SkipToken<R1>, Db, Sch, Vname, Params, Cols, IfNotExists, NameAt, ListAt>
			: PeekToken<R1> extends TokenKey<"(">
				? // #247: `AS (SELECT …)`, PostgreSQL only (SQLite: "near "(": syntax error")
					DbDialectOnlyError<Db, "pg-paren-view-query"> extends infer OnlyErr extends DbtyperErrorShape
					? SkipFailedStatement<R1, Db, ErrorAt<OnlyErr, PeekToken<R1, "place">>> // ERR-18 (#393)
					: ParseCreateViewSelectAndSemi<
							SkipToken<R1>,
							Db,
							Sch,
							Vname,
							Params,
							Cols,
							IfNotExists,
							NameAt,
							ListAt,
							true
						>
				: SkipFailedStatement<
						R1,
						Db,
						FormatError<Errors["EXPECTED_SELECT_OR_WITH_AFTER_AS_IN_CREATE_VIEW"], []>
					>

/**
 * `CREATE [TEMP] VIEW [IF NOT EXISTS] name [(cols)] AS …`. `Temp` (SQLite, SQLT-22, SQLT-25) puts an unqualified view
 * into `temp`; the column list exists in both dialects, IF NOT EXISTS in SQLite only (`viewIfNotExists`).
 */
export type ParseCreateView<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
	Temp extends boolean = false,
	Replace extends boolean = false,
> =
	PeekToken<Tokens> extends TokenKey<"if">
		? // SCHEMA-18: the `IF NOT EXISTS` words are checked in both dialects; only SQLite accepts the whole clause
			SkipToken<Tokens> extends infer A0 extends ParserMonad
			? PeekToken<A0> extends TokenKey<"not">
				? SkipToken<A0> extends infer A1 extends ParserMonad
					? PeekToken<A1> extends TokenKey<"exists">
						? DialectFact<Db, "viewIfNotExists"> extends true
							? ParseCreateViewNamed<SkipToken<A1>, Db, Params, Temp, true>
							: SkipFailedStatement<
									A1,
									Db,
									// PGT-38: SQLite's clause in another chain
									DbDialectOnlyError<Db, "sqlite-view-if-not-exists"> extends infer E extends
										DbtyperErrorShape
										? ErrorAt<E, PeekToken<Tokens, "place">, PeekToken<A1, "place">> // ERR-18 (#393)
										: FormatError<Errors["EXPECTED_VIEW_NAME_IN_CREATE_VIEW"], []>
								>
						: SkipFailedStatement<
								A1,
								Db,
								FormatError<Errors["EXPECTED_EXISTS_AFTER_IF_NOT_IN_CREATE_VIEW"], []>
							>
					: never
				: SkipFailedStatement<A0, Db, FormatError<Errors["EXPECTED_NOT_AFTER_IF_IN_CREATE_VIEW"], []>>
			: never
		: ParseCreateViewNamed<Tokens, Db, Params, Temp, Replace extends true ? "replace" : false>

type ParseCreateViewNamed<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	Temp extends boolean,
	IfNotExists extends boolean | "replace",
> =
	ParseQualifiedViewName<Tokens, Db> extends [
		infer R0 extends ParserMonad,
		infer E,
		infer Sch0 extends string,
		infer Vname extends string,
	]
		? E extends null
			? ParseCreateViewColumns<
					R0,
					Db,
					Params,
					Temp extends true ? "temp" : Sch0,
					Vname,
					IfNotExists,
					PeekToken<Tokens, "after">
				>
			: [R0, Db, E]
		: never

type ParseCreateViewColumns<
	R0 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	Sch extends string,
	Vname extends string,
	IfNotExists extends boolean | "replace",
	NameAt extends string,
> =
	JsqlDbGetSchema<Db, Sch> extends JsqlSchemaShape
		? ParseCteColumnList<R0> extends [infer R0b extends ParserMonad, infer Cols]
			? Cols extends DbtyperErrorShape
				? [R0b, Db, Cols]
				: PeekToken<R0b> extends TokenKey<"as">
					? SkipToken<R0b> extends infer R1 extends ParserMonad
						? Sch extends keyof Db["schemas"]
							? ParseCreateViewAfterAs<
									R1,
									Db,
									Sch & keyof Db["schemas"] & string,
									Vname,
									Params,
									Cols,
									IfNotExists,
									NameAt,
									PeekToken<R0, "after">
								>
							: never
						: never
					: SkipFailedStatement<R0b, Db, FormatError<Errors["EXPECTED_AS_IN_CREATE_VIEW"], []>>
			: never
		: SkipFailedStatement<R0, Db, ErrorAtName<FormatError<Errors["UNKNOWN_SCHEMA"], [Sch, "CREATE VIEW"]>, NameAt>>
