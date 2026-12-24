import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type {
	JsqlDbGetTable,
	JsqlDbDropColumn,
	JsqlDbGetColumnType,
	JsqlDbDropConstraintName,
	JsqlDbDropReferencingConstraints,
	JsqlDbReferencingConstraints,
	JsqlTableConstraintsOn,
} from "../core/jsql-utils.ts"
import type { LastOf } from "../core/type-utils.ts"
import type { ErrorAt, ErrorAtName, PeekToken, SkipToken, ParserMonad } from "../lexer/parser-monad.ts"
import type { TokenEot, TokenIdent, AsIdent, TokenKey } from "../lexer/sql-lexer.ts"
import type { FormatError, Errors, DbtyperErrorShape } from "../dbtyper-error.ts"
import type { DbDialectOnlyError, DialectFact } from "../core/dialect.ts"
import type { SkipFailedExpression, SkipFailedStatement } from "./skip-statement.ts"
import type { ParseOneColumnAfterColName } from "./parse-create-table-columns.ts"
import type { ColumnNameToken, WithColumnSpelling } from "./parse-create-table-pending.ts"
import type { ParseAlterActions, ParseAlterAfterOptionalColumnKw, ParseAlterSkipAction } from "./parse-alter-table.ts"
import type { PartitionGuard } from "./parse-alter-table-partition.ts"
import type { MarkDropped } from "./inherits-links.ts"
import type { JsqlDbViewsDropColumn } from "../core/jsql-view-walk.ts"
import type { JsqlViewBlocking } from "../core/jsql-view-breaks.ts"
import type { ParseAlterAddConstraint } from "./parse-alter-table-add-constraint.ts"
import type { MaxTableColumns, TooManyColumns } from "../core/limits.ts"

export type ParseAlterAddColumn<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
> = PeekToken<Tokens> extends TokenKey<"add"> ? ParseAlterAfterAdd<SkipToken<Tokens>, Db, Sch, Tab> : never

/** After `ADD` (#227: one step per alias, see `VarcharLengthClose` in parse-sql-type-words.ts). */
type ParseAlterAfterAdd<R0 extends ParserMonad, Db extends JsqlDatabaseShape, Sch extends string, Tab extends string> =
	PeekToken<R0> extends
		TokenKey<"constraint"> | TokenKey<"primary"> | TokenKey<"unique"> | TokenKey<"foreign"> | TokenKey<"check">
		? ParseAlterAddConstraint<R0, Db, Sch, Tab>
		: ParseAlterAfterOptionalColumnKw<R0> extends [infer R1 extends ParserMonad, null]
			? PeekToken<R1> extends TokenKey<"if">
				? ParseAlterAddColumnIfNotExists<R1, Db, Sch, Tab>
				: ParseAlterAddColumnNamed<R1, Db, Sch, Tab, false>
			: never

/** At `IF` of `ADD COLUMN IF NOT EXISTS`. */
type ParseAlterAddColumnIfNotExists<
	R1 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
> =
	ParseColumnIfExists<R1, Db, true> extends [infer R2 extends ParserMonad, infer IfErr]
		? IfErr extends DbtyperErrorShape
			? SkipFailedStatement<R2, Db, IfErr>
			: ParseAlterAddColumnNamed<R2, Db, Sch, Tab, true>
		: never

/** The column name of `ADD [COLUMN] [IF NOT EXISTS] name …`; with IF NOT EXISTS an existing column skips the action. */
type ParseAlterAddColumnNamed<
	R1 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	IfNotExists extends boolean,
> =
	ColumnNameToken<PeekToken<R1>, Db> extends TokenIdent<infer Col extends string>
		? JsqlDbGetColumnType<Db, Sch, Tab, Col> extends null
			? PartitionGuard<Db, Sch, Tab, Col, "add"> extends infer PartErr extends DbtyperErrorShape
				? SkipFailedStatement<R1, Db, ErrorAt<PartErr, PeekToken<R1, "place">>>
				: JsqlDbGetTable<Db, Sch, Tab> extends { order: { length: MaxTableColumns } } // LIM-5
					? SkipFailedStatement<R1, Db, ErrorAt<TooManyColumns, PeekToken<R1, "place">>>
					: ParseAlterAddColumnDefinition<
							SkipToken<R1>,
							WithColumnSpelling<Db, Col, ColumnNameToken<PeekToken<R1>, Db>>,
							Db,
							Sch,
							Tab,
							Col
						>
			: IfNotExists extends true
				? ParseAlterSkipAction<R1, Db, Sch, Tab>
				: SkipFailedStatement<
						R1,
						Db,
						ErrorAt<FormatError<Errors["COLUMN_ALREADY_EXISTS"], [Col]>, PeekToken<R1, "place">>
					>
		: SkipFailedExpression<R1, FormatError<Errors["EXPECTED_COLUMN_NAME"], ["after ADD in ALTER TABLE"]>> extends [
					infer Rest extends ParserMonad,
					infer Err,
			  ]
			? [Rest, Db, Err]
			: never

/** After the new column's name (`SpelledDb`: the state with its spelling); a type must follow. */
type ParseAlterAddColumnDefinition<
	R2 extends ParserMonad,
	SpelledDb extends JsqlDatabaseShape,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Col extends string,
> =
	PeekToken<R2> extends TokenKey<";" | ","> | TokenEot
		? SkipFailedStatement<R2, Db, FormatError<Errors["EXPECTED_COLUMN_TYPE_IN_ALTER_TABLE"], []>>
		: ParseOneColumnAfterColName<R2, SpelledDb, Sch, Tab, readonly [], Col, true>

/**
 * At `IF` of `ADD COLUMN IF NOT EXISTS` / `DROP COLUMN IF EXISTS` (PostgreSQL; SQLite has neither): `[rest after
 * EXISTS, null]` or `[rest, error]`.
 */
type ParseColumnIfExists<Tokens extends ParserMonad, Db extends JsqlDatabaseShape, Not extends boolean> =
	DbDialectOnlyError<Db, "pg-column-if-exists"> extends infer OnlyErr extends DbtyperErrorShape
		? SkipToken<Tokens> extends infer R1 extends ParserMonad // ERR-18 (#393): `▶if [not] exists◀`
			? PeekToken<R1> extends TokenKey<"not">
				? SkipToken<R1> extends infer R2 extends ParserMonad
					? [R2, ErrorAt<OnlyErr, PeekToken<Tokens, "place">, PeekToken<R2, "place">>]
					: never
				: [R1, ErrorAt<OnlyErr, PeekToken<Tokens, "place">, PeekToken<R1, "place">>]
			: never
		: SkipToken<Tokens> extends infer R1 extends ParserMonad
			? Not extends true
				? PeekToken<R1> extends TokenKey<"not">
					? SkipToken<R1> extends infer R2 extends ParserMonad
						? PeekToken<R2> extends TokenKey<"exists">
							? [SkipToken<R2>, null]
							: [R2, FormatError<Errors["EXPECTED_NOT_EXISTS_AFTER_IF_ON_COLUMN"], ["NOT EXISTS"]>]
						: never
					: [R1, FormatError<Errors["EXPECTED_NOT_EXISTS_AFTER_IF_ON_COLUMN"], ["NOT EXISTS"]>]
				: PeekToken<R1> extends TokenKey<"exists">
					? [SkipToken<R1>, null]
					: [R1, FormatError<Errors["EXPECTED_NOT_EXISTS_AFTER_IF_ON_COLUMN"], ["EXISTS"]>]
			: never

export type ParseAlterDropColumn<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
> = PeekToken<Tokens> extends TokenKey<"drop"> ? ParseAlterAfterDrop<SkipToken<Tokens>, Db, Sch, Tab> : never

/** After `DROP` of an ALTER TABLE action. */
type ParseAlterAfterDrop<R0 extends ParserMonad, Db extends JsqlDatabaseShape, Sch extends string, Tab extends string> =
	PeekToken<R0> extends TokenKey<"constraint">
		? // PGT-19: dropping a constraint changes no type (a dropped primary key keeps NOT NULL: not tracked)
			ParseAlterDropConstraintName<SkipToken<R0>, Db, Sch, Tab>
		: ParseAlterAfterOptionalColumnKw<R0> extends [infer R1 extends ParserMonad, null]
			? PeekToken<R1> extends TokenKey<"if">
				? ParseAlterDropColumnIfExists<R1, Db, Sch, Tab>
				: ParseAlterDropColumnNamed<R1, Db, Sch, Tab, false>
			: never

/** The name after `DROP CONSTRAINT`. */
type ParseAlterDropConstraintName<
	R1 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
> =
	AsIdent<PeekToken<R1>> extends TokenIdent<infer CName extends string>
		? ParseAlterSkipAction<R1, JsqlDbDropConstraintName<Db, Sch, Tab, CName>, Sch, Tab>
		: ParseAlterSkipAction<R1, Db, Sch, Tab>

/** At `IF` of `DROP COLUMN IF EXISTS`. */
type ParseAlterDropColumnIfExists<
	R1 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
> =
	ParseColumnIfExists<R1, Db, false> extends [infer R2 extends ParserMonad, infer IfErr]
		? IfErr extends DbtyperErrorShape
			? SkipFailedStatement<R2, Db, IfErr>
			: ParseAlterDropColumnNamed<R2, Db, Sch, Tab, true>
		: never

/** `DROP [COLUMN] [IF EXISTS] name [CASCADE | RESTRICT]`; with IF EXISTS a missing column changes nothing. */
type ParseAlterDropColumnNamed<
	R1 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	IfExists extends boolean,
> =
	AsIdent<PeekToken<R1>> extends TokenIdent<infer Col extends string>
		? JsqlDbGetColumnType<Db, Sch, Tab, Col> extends null
			? IfExists extends true
				? ParseAlterDropColumnTail<SkipToken<R1>, Db, Sch, Tab>
				: [R1, Db, ErrorAt<FormatError<Errors["COLUMN_DOES_NOT_EXIST"], [Col]>, PeekToken<R1, "place">>]
			: PartitionGuard<Db, Sch, Tab, Col, "drop"> extends infer PartErr extends DbtyperErrorShape
				? SkipFailedStatement<R1, Db, ErrorAt<PartErr, PeekToken<R1, "place">>>
				: JsqlViewBlocking<Db, "drop", `${Sch}.${Tab}`, Col> extends infer Block extends readonly string[]
					? SkipFailedStatement<R1, Db, ErrorAt<DropBlocked<Block, Tab, Col>, PeekToken<R1, "place">>>
					: ParseAlterDropColumnTail<
							SkipToken<R1>,
							// SPEC-Q SQLT-84 (A): SQLite's `*` views lose the column; SQLT-86: a column-list or set-operation
							// view whose `*` narrows no longer reads
							MarkDropped<
								JsqlDbViewsDropColumn<JsqlDbDropColumn<Db, Sch, Tab, Col>, `${Sch}.${Tab}`, Col>,
								Sch,
								Tab,
								Col
							>,
							Sch,
							Tab,
							Db,
							Col,
							PeekToken<R1, "after">
						>
		: SkipFailedStatement<R1, Db, FormatError<Errors["EXPECTED_COLUMN_NAME"], ["after DROP COLUMN"]>>

/**
 * SQLT-86: the error of a view that blocks DROP COLUMN `Col` of `Tab` (`Block`, `JsqlViewBlocking`): 3915 for one
 * that cannot be read (#422), else 3913 (it uses the column).
 */
type DropBlocked<Block extends readonly string[], Tab extends string, Col extends string> = Block extends readonly [
	infer V extends string,
	"alter",
	infer Why extends string,
]
	? FormatError<Errors["VIEW_BLOCKS_ALTER"], [Tab, V, Why]>
	: FormatError<Errors["VIEW_BLOCKS_DROP_COLUMN"], [Tab, Col, Block[0], Col]>

/**
 * SCHEMA-29: `CASCADE | RESTRICT` after a dropped column (PostgreSQL). #207: a FOREIGN KEY of any table that
 * references the column (`constraints.refs`) makes the drop an error without CASCADE (3213); CASCADE drops those
 * constraints (the dialect fact `dropReferencedColumn`). `Dropped` is the state with the column gone, `Before` the one
 * before; `Col` is never when nothing was dropped (IF EXISTS). `ColAt`: the text after the column's name, where 3213
 * points (ERR-14, #391).
 */
type ParseAlterDropColumnTail<
	Tokens extends ParserMonad,
	Dropped extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Before extends JsqlDatabaseShape = Dropped,
	Col extends string = never,
	ColAt extends string = "",
> =
	PeekToken<Tokens> extends TokenIdent<"cascade" | "restrict">
		? DbDialectOnlyError<Dropped, "pg-drop-cascade"> extends infer OnlyErr extends DbtyperErrorShape
			? SkipFailedStatement<Tokens, Dropped, ErrorAt<OnlyErr, PeekToken<Tokens, "place">>> // ERR-18 (#393)
			: DropColumnDependents<Before, Sch, Tab, Col> extends infer Deps extends string
				? [Deps] extends [never]
					? ParseAlterActions<SkipToken<Tokens>, Dropped, Sch, Tab>
					: PeekToken<Tokens> extends TokenIdent<"cascade">
						? ParseAlterActions<
								SkipToken<Tokens>,
								JsqlDbDropReferencingConstraints<Dropped, `${Sch}.${Tab}.${Col}`>,
								Sch,
								Tab
							>
						: ReferencedColumnError<Tokens, Before, Col, Deps, ColAt>
				: never
		: DropColumnDependents<Before, Sch, Tab, Col> extends infer Deps extends string
			? [Deps] extends [never]
				? ParseAlterActions<Tokens, Dropped, Sch, Tab>
				: ReferencedColumnError<Tokens, Before, Col, Deps, ColAt>
			: never

/** #207: the FOREIGN KEYs (`table.constraint`) that keep column `Col` from being dropped without CASCADE. */
type DropColumnDependents<Db extends JsqlDatabaseShape, Sch extends string, Tab extends string, Col extends string> = [
	Col,
] extends [never]
	? never
	: DialectFact<Db, "dropReferencedColumn"> extends "cascade"
		? JsqlDbReferencingConstraints<
				Db,
				`${Sch}.${Tab}.${Col}`,
				// a constraint of the table that involves the column goes with it anyway
				JsqlTableConstraintsOn<JsqlDbGetTable<Db, Sch, Tab>, Tab, Col>
			>
		: never

type ReferencedColumnError<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Col extends string,
	Deps extends string,
	ColAt extends string,
> = SkipFailedStatement<
	Tokens,
	Db,
	ErrorAtName<
		FormatError<
			Errors["COLUMN_IS_REFERENCED_BY_A_FOREIGN_KEY"],
			[Col, LastOf<Deps> extends `${infer T}.${infer N}` ? `${N} of table ${T}` : never]
		>,
		ColAt
	>
>
