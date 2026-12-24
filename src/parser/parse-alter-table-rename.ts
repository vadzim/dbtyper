import type { JsqlDatabaseShape, JsqlDataShape } from "../core/jsql-shapes.ts"
import type {
	JsqlDbGetData,
	JsqlDbRenameColumn,
	JsqlDbGetColumnType,
	JsqlDbRenameRefs,
	JsqlDbReplaceData,
} from "../core/jsql-utils.ts"
import type { ErrorAt, ErrorAtName, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenIdent, AsIdent } from "../lexer/sql-lexer.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { SkipSpaces } from "../lexer/sql-lexer-chars.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { FormatError, Errors, DbtyperErrorShape } from "../dbtyper-error.ts"
import type { DbDialectOnlyError } from "../core/dialect.ts"
import type { JsqlDbViewsRenameColumn, JsqlDbViewsRenameTable } from "../core/jsql-view-walk.ts"
import type { JsqlViewBlocking } from "../core/jsql-view-breaks.ts"
import type { JsqlDbRenameConstraintName } from "../core/jsql-constraints.ts"
import type { UndeclareRenamedColumn, UndeclareRenamedTable } from "../core/json-types.ts"
import type { SkipFailedExpression, SkipFailedStatement } from "./skip-statement.ts"
import type { PartitionGuard, RenamePartitionKeyColumn } from "./parse-alter-table-partition.ts"
import type { RenameInChildren } from "./parse-alter-table-inherits.ts"
import type { NoOnlyMark, RelinkRenamed } from "./inherits-links.ts"
import type { FinishAlterStatement, ParseAlterActions, ParseAlterAfterOptionalColumnKw } from "./parse-alter-table.ts"

type ParseAlterRenameAfterToKw<
	R2 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Old extends string,
	OldAt extends string,
> =
	PeekToken<R2> extends TokenKey<"to">
		? SkipToken<R2> extends infer R3 extends ParserMonad
			? AsIdent<PeekToken<R3>> extends TokenIdent<infer New extends string>
				? JsqlDbGetColumnType<Db, Sch, Tab, Old> extends null
					? [R3, Db, ErrorAtName<FormatError<Errors["COLUMN_DOES_NOT_EXIST"], [Old]>, OldAt>]
					: JsqlDbGetColumnType<Db, Sch, Tab, New> extends null
						? PartitionGuard<Db, Sch, Tab, Old, "rename"> extends infer PartErr extends DbtyperErrorShape
							? SkipFailedStatement<R3, Db, ErrorAtName<PartErr, OldAt>>
							: JsqlViewBlocking<Db, "rename", `${Sch}.${Tab}`, Old> extends infer Block extends
										readonly string[]
								? SkipFailedStatement<R3, Db, ErrorAtName<RenameBlocked<Block, Tab, Old>, OldAt>>
								: // #150: the column keeps its place in the declaration order; JSON-10: it loses a declaration
									UndeclareRenamedColumn<
											JsqlDbRenameColumn<
												Db,
												Sch,
												Tab,
												Old,
												New,
												PeekToken<R3> extends { written: infer W extends string } ? W : never
											>,
											Sch,
											Tab,
											New
									  > extends infer NewDb extends JsqlDatabaseShape
									? ParseAlterActions<
											SkipToken<R3>,
											// #207: the FOREIGN KEYs that reference the column follow it
											// SCHEMA-17, #315: and so do the views that read it; SQLT-84: SQLite's views show the new name
											// (#424: lineage and follow in one walk)
											JsqlDbViewsRenameColumn<
												JsqlDbRenameRefs<
													// PGT-73: and the INHERITS children's columns
													RenameInChildren<
														RenamePartitionKeyColumn<NewDb, Sch, Tab, Old, New>,
														Sch,
														Tab,
														Old,
														New
													>,
													`${Sch}.${Tab}.${Old}`,
													`${Sch}.${Tab}.${New}`
												>,
												`${Sch}.${Tab}`,
												Old,
												New,
												PeekToken<R3> extends { written: infer W extends string } ? W : never,
												QuotedName<PeekToken<R3>>
											>,
											Sch,
											Tab
										>
									: SkipFailedStatement<
											R3,
											Db,
											ErrorAt<
												FormatError<Errors["COLUMN_RENAME_FAILED"], []>,
												PeekToken<R3, "place">
											>
										>
						: SkipFailedStatement<
								R3,
								Db,
								ErrorAt<FormatError<Errors["COLUMN_ALREADY_EXISTS"], [New]>, PeekToken<R3, "place">>
							>
				: SkipFailedExpression<
							R3,
							FormatError<Errors["EXPECTED_NEW_COLUMN_NAME_AFTER_TO_IN_RENAME_COLUMN"], []>
					  > extends [infer Rest extends ParserMonad, infer Err]
					? [Rest, Db, Err]
					: never
			: never
		: SkipFailedStatement<R2, Db, FormatError<Errors["EXPECTED_TO_IN_RENAME_COLUMN"], []>>

/**
 * SQLT-86: the error of a view that blocks RENAME COLUMN `Old` of `Tab` (`Block`, `JsqlViewBlocking`): 3915 for one
 * that cannot be read (#422), 3916 for one that joins on it with USING (#433), else 3912 (it reads it through a view,
 * CTE or subquery).
 */
type RenameBlocked<Block extends readonly string[], Tab extends string, Old extends string> = Block extends readonly [
	infer V extends string,
	"alter",
	infer Why extends string,
]
	? FormatError<Errors["VIEW_BLOCKS_ALTER"], [Tab, V, Why]>
	: Block extends readonly [infer View extends string, "using"]
		? FormatError<Errors["VIEW_BLOCKS_RENAME_USING_COLUMN"], [Tab, Old, View, Old, Old]>
		: FormatError<Errors["VIEW_BLOCKS_RENAME_COLUMN"], [Tab, Old, Block[0], Old]>

/** #408: the token was written quoted (its text, after the spaces before it, starts with a quote). */
type QuotedName<T> = T extends { from: infer F extends string }
	? SkipSpaces<F> extends `${'"' | "`" | "["}${string}`
		? true
		: false
	: false

type ParseAlterRenameAfterOldName<
	R2 extends ParserMonad,
	Told,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	OldAt extends string,
> =
	AsIdent<Told> extends TokenIdent<infer Old extends string>
		? PeekToken<R2> extends TokenKey<"to">
			? ParseAlterRenameAfterToKw<R2, Db, Sch, Tab, Old, OldAt>
			: SkipFailedStatement<R2, Db, FormatError<Errors["EXPECTED_TO_IN_RENAME_COLUMN"], []>>
		: SkipFailedStatement<R2, Db, FormatError<Errors["EXPECTED_OLD_COLUMN_NAME_IN_RENAME_COLUMN"], []>>

/** `RENAME TO new_name` after TO: the table keeps its schema (SQLT-20). */
type ParseAlterRenameTable<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
> =
	AsIdent<PeekToken<Tokens>> extends TokenIdent<infer New extends string>
		? JsqlDbGetData<Db, Sch, New> extends null
			? JsqlViewBlocking<Db, "table", `${Sch}.${Tab}`, ""> extends [
					infer V extends string,
					"alter",
					infer Why extends string,
				]
				? SkipFailedStatement<
						Tokens,
						Db,
						ErrorAt<FormatError<Errors["VIEW_BLOCKS_ALTER"], [Tab, V, Why]>, PeekToken<Tokens, "place">>
					>
				: UndeclareRenamedTable<Db, NoOnlyMark<JsqlDbGetData<Db, Sch, Tab>>> extends infer Data extends
							JsqlDataShape // JSON-10; PGT-73: no ONLY mark
					? FinishAlterStatement<
							SkipToken<Tokens>,
							JsqlDbViewsRenameTable<
								JsqlDbRenameRefs<
									// PGT-73: the INHERITS parents and children name the new table
									RelinkRenamed<
										JsqlDbReplaceData<JsqlDbReplaceData<Db, Sch, Tab, null>, Sch, New, Data>,
										Data,
										Sch,
										Tab,
										New
									>,
									`${Sch}.${Tab}`,
									`${Sch}.${New}`,
									true
								>,
								`${Sch}.${Tab}`,
								`${Sch}.${New}`,
								PeekToken<Tokens> extends { written: infer W extends string } ? W : New
							>
						>
					: never
			: SkipFailedStatement<
					Tokens,
					Db,
					ErrorAt<
						FormatError<Errors["VIEW_OR_TABLE_ALREADY_EXISTS_IN_SCHEMA"], []>,
						PeekToken<Tokens, "place">
					>
				>
		: SkipFailedStatement<Tokens, Db, FormatError<Errors["EXPECTED_TABLE_NAME"], ["after RENAME TO"]>>

export type ParseAlterRenameColumn<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
> =
	PeekToken<Tokens> extends TokenKey<"rename">
		? SkipToken<Tokens> extends infer R0 extends ParserMonad
			? PeekToken<R0> extends TokenKey<"to">
				? ParseAlterRenameTable<SkipToken<R0>, Db, Sch, Tab>
				: PeekToken<R0> extends TokenKey<"constraint">
					? ParseAlterRenameConstraint<R0, Db, Sch, Tab>
					: ParseAlterAfterOptionalColumnKw<R0> extends [infer R1 extends ParserMonad, null]
						? PeekToken<R1> extends infer Told
							? ParseAlterRenameAfterOldName<SkipToken<R1>, Told, Db, Sch, Tab, PeekToken<R1, "after">>
							: never
						: never
			: never
		: never

/** #245: `RENAME CONSTRAINT old TO new` (at `CONSTRAINT`); PostgreSQL only (DSEL-5). */
type ParseAlterRenameConstraint<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
> =
	DbDialectOnlyError<Db, "pg-constraint-action"> extends infer OnlyErr extends DbtyperErrorShape
		? SkipFailedStatement<Tokens, Db, ErrorAt<OnlyErr, PeekToken<Tokens, "place">>> // ERR-18 (#393)
		: SkipToken<Tokens> extends infer R1 extends ParserMonad
			? AsIdent<PeekToken<R1>> extends TokenIdent<infer Old extends string>
				? SkipToken<R1> extends infer R2 extends ParserMonad
					? PeekToken<R2> extends TokenKey<"to">
						? SkipToken<R2> extends infer R3 extends ParserMonad
							? AsIdent<PeekToken<R3>> extends TokenIdent<infer New extends string>
								? ParseAlterActions<
										SkipToken<R3>,
										JsqlDbRenameConstraintName<Db, Sch, Tab, Old, New>,
										Sch,
										Tab
									>
								: SkipFailedStatement<
										R3,
										Db,
										FormatError<
											Errors["EXPECTED_CONSTRAINT_NAME_IN_RENAME_CONSTRAINT"],
											["after TO"]
										>
									>
							: never
						: SkipFailedStatement<R2, Db, FormatError<Errors["EXPECTED_TO_IN_RENAME_CONSTRAINT"], []>>
					: never
				: SkipFailedStatement<
						R1,
						Db,
						FormatError<Errors["EXPECTED_CONSTRAINT_NAME_IN_RENAME_CONSTRAINT"], ["after CONSTRAINT"]>
					>
			: never
